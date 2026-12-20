# Access Control & Session Architecture (`Task 4.1`)

> **Classification:** Task `4.1` deliverable (`READY FOR REVIEW`)  
> **Related specs:** [ARCHITECTURE.md](ARCHITECTURE.md) §§4.4–4.5 · [WORKFLOWS.md](WORKFLOWS.md) §§1–2 · [DATABASE.md](DATABASE.md) §4  
> **Open policies preserved:** `Q01–Q19` remain `PENDING CONFIRMATION` (notably `Q02` delegation, `Q09` SSO/hosting/relay, `Q10` support channel, `Q13` broader drive-management COI rule, `Q19` season rollover).

## 1. Security Model (Deny-by-Default)

1. **Global `AccessGuard` (`APP_GUARD`):** Every NestJS route in `apps/api` is **denied by default** ([access.guard.ts](../apps/api/src/auth/access.guard.ts)).
   - Routes must explicitly declare `@Public()` (`health/live`, `health/ready`, `auth/oidc/status`, guarded `auth/dev/login`) OR an auth policy (`@Authenticated()`, `@RequireRoles(...)`, `@RequirePermission(...)`).
   - Undecorated routes fail closed with `403 MISSING_ACCESS_POLICY`.
2. **Zero Client Trust:** `AccessGuard` and `AuthorizationService` never trust client-supplied `X-User-Id`, `X-Role`, `X-Drive-Id`, roll numbers, request body actor fields, or frontend visibility.
3. **Explicit Dual-Role Context Separation:** Canonical identities (e.g., `USR-S11` holding both `STUDENT` and `COORDINATOR`) hold **one `active_role_context`** per session. Sign-in defaults conservatively to `STUDENT`. Privileges never merge across contexts.
4. **Live Role Grant Re-verification:** Every protected request re-queries active non-revoked rows in `app.user_role_assignments` (`revoked_at IS NULL`). Revoking a role grant via `POST /api/admin/role-assignments/:id/revoke` immediately invalidates matching active sessions, and even a direct DB revocation blocks the next request (`403 ROLE_GRANT_REVOKED`).
5. **Confirmed Anti-Self-Action Hard Ban:** `assertNotSelfAction` and `assertBulkNoSelfImpact` block any actor (including dual-role coordinators and administrators) from approving/modifying/revoking their own record (`403 SELF_ACTION_FORBIDDEN`), recording `SELF_ACTION_DENIED` in `app.audit_events`.
6. **Drive & Conflict-of-Interest Scoping (`Q13` demo default):** Coordinators require an active `drive_assignments` row in the matching season. Unassigned drives and unknown UUIDs return the **same `403 UNASSIGNED_DRIVE_FORBIDDEN`** (preventing drive-ID enumeration). Coordinators listed on a drive's `roster_entries` or `applications` are blocked with `403 CONFLICT_OF_INTEREST_DRIVE_LOCK`.

## 2. Session Lifecycle, Cookies, CSRF & Dev-Auth Isolation

| Control | Implementation |
|---|---|
| **Opaque Token Storage** | 32-byte CSPRNG `base64url` cookie token; PostgreSQL `app.sessions` stores **only its SHA-256 hex digest** (`token_sha256`). |
| **Authoritative Clock** | Session expiry (`expires_at > clock_timestamp()`) and revocations (`revoked_at = clock_timestamp()`) evaluate strictly against PostgreSQL `timestamptz` wall clock. |
| **Session Token Rotation** | `POST /api/auth/context` **atomically rotates sessions** inside a DB transaction (`UPDATE ... SET revoked_at = clock_timestamp() WHERE id = $1 AND revoked_at IS NULL RETURNING id`), blocking concurrent double-rotation races (`409 SESSION_ROTATED`) and issuing a fresh 32-byte token, SHA-256 DB digest, expiry, and HMAC-bound CSRF token. Both the previous cookie (`401`) and obsolete CSRF token (`403`) become invalid immediately. |
| **Cookie Attributes** | `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=SESSION_TTL_SECONDS`. Production/staging enforces `COOKIE_SECURE=true` (`__Host-placemd_session` prefix + `Secure`). Loopback HTTP demo disables `Secure` only when `APP_MODE=demo` and `NODE_ENV!=production` (logged at boot). |
| **CSRF & Origin Defense** | Every state-changing cookie-authenticated method (`POST`/`PUT`/`PATCH`/`DELETE`) enforces an exact `Origin`/`Referer` allowlist (`WEB_ORIGIN` + `ALLOWED_ORIGINS`) **and** constant-time `crypto.timingSafeEqual` verification of `X-CSRF-Token` derived via `HMAC-SHA256(sessionCsrfSecret, sessionTokenSha256)`. `POST /api/auth/dev/login` also enforces the `Origin`/`Referer` allowlist. `SESSION_CSRF_SECRET` (`>= 32` chars) is mandatory in staging/production. |
| **Dev-Auth Triple Lock** | `POST /api/auth/dev/login` is blocked at (1) `loadApiEnv()` boot (`SECURITY_VIOLATION` if `ENABLE_DEV_AUTH=true` in `production` or non-`demo`), (2) handler/service runtime check (`404 DEV_AUTH_DISABLED`), and (3) `is_synthetic_demo = true` DB guard. |
| **OIDC Claim Helpers (`Q09`)** | [identity-binding.ts](../apps/api/src/auth/identity-binding.ts) exports `validateGoogleVerifiedClaimShape` and `validateEntraVerifiedClaimShape` — **pure post-verification claim-shape checks ONLY (NOT complete authentication)**. They perform **no** JWKS signature verification, `aud`, `exp`/`nbf`/`iat`, `PKCE`, `state`, or `nonce` checks. Complete protocol verification must use `openid-client` v6 in `Task 9.2`. `GET /api/auth/oidc/status` honestly reports `configured: false`. |
| **Public Artifact Hygiene** | `apps/web/package.json` `build` moves all `dist/**/*.map` files out into `.private-sourcemaps/` (gitignored), leaving **zero `.map` files** in public `apps/web/dist/`. Mandatory CI check `pnpm verify:artifacts` ([verify-prod-artifacts.mjs](../scripts/verify-prod-artifacts.mjs)) fails if any `.map`, `sourceMappingURL=`, dev preview string, or `/api/auth/dev/login` exists in `dist/`, and validates compiled `loadApiEnv()` runtime guards. |
| **CI Fail-Closed Security Gate** | [run-security.mjs](../apps/api/scripts/run-security.mjs) (`pnpm test:security`) exits non-zero whenever required PostgreSQL test env vars are absent and runs mandatorily in [ci.yml](../.github/workflows/ci.yml) against isolated `placemd_test` after `db:migrate` + `db:seed`. |

## 3. Task `4.1` API Surface

| Method & Path | Policy | Purpose |
|---|---|---|
| `GET /api/health/live`, `GET /api/health/ready` | `@Public()` | Process liveness & PostgreSQL `clock_timestamp()` readiness |
| `GET /api/auth/oidc/status` | `@Public()` | Honest SSO readiness status (`Q09` open) |
| `POST /api/auth/dev/login` | `@Public()` + triple dev lock | Synthetic demo/test sign-in (`canonicalCode` or `(idpIssuer, idpSubject)`) |
| `GET /api/auth/session` | `session.read` | Returns canonical user, active context, grants, CSRF token, expiry |
| `POST /api/auth/context` | `session.switch_context` + CSRF | Switches `activeRoleContext` across active DB grants only |
| `POST /api/auth/logout` | `session.logout` + CSRF | Revokes session in DB and clears cookie |
| `GET /api/access/seasons/:seasonId/students/:studentUserId/record` | `student_record.read` | Minimal record read enforcing own / assigned-drive / season / Admin-audited scope |
| `GET /api/access/drives/:driveId` | `drive.manage_read` | Drive management read enforcing assigned-drive + `Q13` COI lock |
| `POST /api/access/seasons/:seasonId/students/:studentUserId/approval-check` | `approval_guard.check` + CSRF | Non-mutating verification of season role & anti-self-approval ban |
| `POST /api/admin/role-assignments/:assignmentId/revoke` | `@RequireRoles('ADMIN')` + CSRF | Revokes role grant & active matching sessions (blocks self-revocation) |
| `GET /api/admin/audit-events` | `@RequireRoles('ADMIN')` | Read-only recent redacted audit log (`limit <= 100`) |
| `GET /api/registrations/seasons` | `registration.read` (`STUDENT` only) | Lists active student season grants and membership status (`4.2`); `Cache-Control: no-store`, `Vary: Cookie` |
| `GET /api/registrations/seasons/:seasonId` | `registration.read` (`STUDENT` only) | Returns read-only authoritative record, verification status, editable fields, workflow/immutable receipt snapshot (`NOT_IN_COHORT` if unpreloaded); `Cache-Control: no-store`, `Vary: Cookie`, omits internal refs/hashes |
| `PUT /api/registrations/seasons/:seasonId/draft` | `registration.draft_save` + CSRF | Saves draft (`COHORT_PRELOADED`/`DRAFT` -> `DRAFT`, optimistic `version`, rejects restricted fields `403`, closed season `409`, redacted audit); `Cache-Control: no-store`, `Vary: Cookie` |
| `POST /api/registrations/seasons/:seasonId/submit` | `registration.submit` + CSRF | Atomic locked submission enforcing server-side `confirmedAccurate: true`, provisional `VERIFIED_ACTIVE` vs `PENDING_VERIFY` verification gate (`registerRevision >= 1 && bonafideStatus === 'VERIFIED'`), immutable `registration_receipt_snapshot`, idempotency key + SHA-256 payload check (`200` replay, `409 IDEMPOTENCY_CONFLICT` / `ALREADY_REGISTERED`), redacted audit; `Cache-Control: no-store`, `Vary: Cookie` |
| `GET /api/records/seasons/:seasonId/me` | `records.read_own` (`STUDENT` only) | Read-only authoritative academic profile, multi-semester CGPA history, verified offers (zero PlaceD policy columns), and own correction requests with sync status (`4.3`); `Cache-Control: no-store`, `Vary: Cookie` |
| `POST /api/records/seasons/:seasonId/corrections` | `records.correction_submit` + CSRF | Creates correction request without mutating verified records; validates field/scale/semester/M.Tech-only/safe evidence URL, idempotency + `SAVEPOINT` duplicate-open guard (`409`), redacted audit; `Cache-Control: no-store`, `Vary: Cookie` |
| `GET /api/records/review/corrections` | `records.review_queue` (`ADMIN` default, `Q02` open) | Pending-oldest-first queue with at-request vs. live vs. requested comparison, `isStaleSource` (open rows only), writeback sync status, and read-only impacted drives (`4.3`); `Cache-Control: no-store`, `Vary: Cookie` |
| `POST /api/records/review/corrections/:id/decision` | `records.correction_decide` + CSRF (`ADMIN`, `Q02` open) | Locked Approve/Reject enforcing hard anti-self-review (`403 SELF_ACTION_FORBIDDEN`), stale-source ack (`409 STALE_SOURCE_REVISION`), concurrent race protection (`409`); Approve queues `PENDING_WRITEBACK` without mutating authoritative records |
| `POST /api/records/review/corrections/:id/acknowledge` | `records.writeback_ack` + CSRF (`ADMIN`, `Q02` open) | Reconciles writeback key & strictly monotonic `acknowledgedRegisterRev > currentRev` (`409 STALE_REGISTER_REVISION`), preserving earlier semester rows, registration receipts, applications, and approved rosters untouched; idempotent replay supported |
| `GET /api/resumes/seasons/:seasonId/me` | `resumes.read_own` (`STUDENT` only) | Current profile resume link (honest format classification), immutable registration receipt resume snapshot, read-only `application_versions` resume snapshots, and append-only `resume_link_versions` history (`4.4`); `Cache-Control: no-store`, `Vary: Cookie` |
| `PUT /api/resumes/seasons/:seasonId/me` | `resumes.update_own` + CSRF (`STUDENT` only) | Validates safe `https://` URL (zero server-side fetches) or clears current link; rejects restricted fields (`403`), enforces optimistic `expectedVersion` (`409`), idempotency/SHA-256 replay/conflict (`SAVEPOINT`), appends immutable `resume_link_versions` without modifying receipts or application snapshots, writes redacted audit event (no raw URLs) |

## 4. Transactional Authorization Rule for Future Mutations (`Tasks 4.2–7.4`)

Route-level `AccessGuard` checks are **necessary but never sufficient** for sensitive business writes. Every future mutating service (`registration`, `academic corrections`, `roster imports`, `appeals`, `applications`, `round results`, `participation`, `selections`, and `verified offers`) **must** re-verify inside the **same database transaction boundary** as the row lock (`FOR UPDATE` / `FOR SHARE`) and write:

1. Active non-revoked role grant and season scope (`user_role_assignments.revoked_at IS NULL`).
2. Resource ownership / active `drive_assignments` status (`LOCKED_CONFLICT_OF_INTEREST` blocked).
3. `actor.userId !== targetStudentUserId` (and `assertBulkNoSelfImpact` across the **union of included + omitted** rows for bulk uploads).
4. Authoritative PostgreSQL `clock_timestamp()` cutoff checks (`clock_timestamp() < cutoff_at`) **after** acquiring the lock.
5. Append-only `audit_events` row written atomically with the mutation (plus PostgreSQL triggers/CHECK constraints as defense-in-depth).

## 5. Remaining Limitations & Deferred Tasks

- **Institutional SSO (`Q09` / `Task 9.2`):** Real `openid-client` v6 redirect/PKCE/nonce flow is not wired yet; only the claim-verification helpers and `(idp_issuer, idp_subject)` DB binding exist.
- **Rate limiting / proxy hardening (`Task 9.2`):** Reverse-proxy/API rate limiting and `trustProxy` allowlist configuration remain deployment tasks; `trustProxy` is currently `false`.
- **CSRF without Origin header:** Non-browser clients omitting `Origin`/`Referer` are still required to pass the session-bound `X-CSRF-Token`; browsers always send `Origin` on cross-site `POST`/`PUT`/`PATCH`/`DELETE`.
- **Business endpoints (`Stages 5–7`):** Drive creation, roster import, eligibility appeals, applications, round results, and verified offers are not implemented yet (`4.2` registration, `4.3` academic corrections, and `4.4` resume link management are implemented).
- **PostgreSQL RLS (`Task 8.3`):** Least-privilege DB roles (`portal_app`, `portal_worker`, `portal_readonly_audit`) and server-side RBAC/COI guards are active; optional defense-in-depth RLS policies remain scheduled separately.
