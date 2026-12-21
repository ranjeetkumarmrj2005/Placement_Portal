import crypto from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  type ActiveRoleGrant,
  type DevLoginRequest,
  type RoleCode,
  SESSION_COOKIE_NAME_DEV,
  SESSION_COOKIE_NAME_SECURE,
  type SessionResponse,
} from '@placemd/contracts';
import {
  and,
  auditEvents,
  eq,
  externalIdentities,
  isNull,
  sessions,
  sql,
  type DatabaseClient,
  userRoleAssignments,
  users,
} from '@placemd/db';
import type { ApiEnv } from '../env.js';
import { API_ENV_TOKEN, DB_CLIENT_TOKEN } from '../tokens.js';
import type { RequestAuthContext } from './decorators.js';
import { AccessError } from './errors.js';
import {
  DenialWithAuditError,
  runWithDenialAudit,
  writeDenialAuditSafely,
} from './denial-audit.js';

export function generateOpaqueSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function computeSessionCsrfToken(
  sessionTokenSha256: string,
  secret: string,
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`csrf:${sessionTokenSha256}`, 'utf8')
    .digest('hex');
}

export function verifyCsrfTokenConstantTime(
  expected: string,
  supplied: string | undefined,
): boolean {
  if (!supplied || typeof supplied !== 'string') return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(supplied, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function getSessionCookieName(cookieSecure: boolean): string {
  return cookieSecure ? SESSION_COOKIE_NAME_SECURE : SESSION_COOKIE_NAME_DEV;
}

export interface CreatedSession {
  rawToken: string;
  response: SessionResponse;
}

/**
 * PostgreSQL-backed session lifecycle service (`portal_app` role).
 * - Stores ONLY SHA-256 digests of 32-byte CSPRNG opaque cookie tokens.
 * - Compares expiry directly against authoritative PostgreSQL `clock_timestamp()`.
 * - Re-verifies active role grants live on every request so revocations apply immediately.
 */
@Injectable()
export class SessionService {
  constructor(
    @Inject(API_ENV_TOKEN) private readonly env: ApiEnv,
    @Inject(DB_CLIENT_TOKEN) private readonly dbClient: DatabaseClient | null,
  ) {}

  private requireDb(): DatabaseClient {
    if (!this.dbClient) {
      throw new AccessError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'DATABASE_UNAVAILABLE',
        'Authentication service is temporarily unavailable.',
      );
    }
    return this.dbClient;
  }

  private async loadActiveRoleGrants(
    db: DatabaseClient['db'],
    userId: string,
  ): Promise<ActiveRoleGrant[]> {
    const rows = await db
      .select({
        assignmentId: userRoleAssignments.id,
        role: userRoleAssignments.role,
        seasonId: userRoleAssignments.seasonId,
        canCreateDrives: userRoleAssignments.canCreateDrives,
      })
      .from(userRoleAssignments)
      .where(
        and(
          eq(userRoleAssignments.userId, userId),
          isNull(userRoleAssignments.revokedAt),
        ),
      );
    return rows;
  }

  async createSessionForUser(
    userId: string,
    preferredRole?: RoleCode,
    requestId?: string,
  ): Promise<CreatedSession> {
    const { db } = this.requireDb();

    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        const [user] = await tx
        .select({
          id: users.id,
          canonicalCode: users.canonicalCode,
          fullName: users.fullName,
          institutionalEmail: users.institutionalEmail,
          isSyntheticDemo: users.isSyntheticDemo,
          status: users.status,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!user || user.status !== 'ACTIVE') {
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'ACCOUNT_INACTIVE',
          'Account is not active for portal sign-in.',
        );
      }

      const grants = await this.loadActiveRoleGrants(tx as unknown as DatabaseClient['db'], user.id);
      if (grants.length === 0) {
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'NO_ACTIVE_ROLE',
          'Account holds no active portal role.',
        );
      }

      let activeRole: RoleCode;
      if (preferredRole) {
        if (!grants.some((g) => g.role === preferredRole)) {
          throw new DenialWithAuditError(
            new AccessError(
              HttpStatus.FORBIDDEN,
              'ROLE_ESCALATION_FORBIDDEN',
              'Requested role context is not assigned to this account.',
            ),
            {
              actorUserId: user.id,
              actingRoleContext: 'SYSTEM_WORKER',
              entityType: 'session',
              entityId: user.canonicalCode,
              action: 'ROLE_ESCALATION_DENIED',
              reason: `Requested role ${preferredRole} not granted during sign-in.`,
              requestId,
            },
          );
        }
        activeRole = preferredRole;
      } else {
        // Default conservatively: prefer STUDENT over elevated contexts on dual-role sign-in
        activeRole = grants.some((g) => g.role === 'STUDENT')
          ? 'STUDENT'
          : grants[0]!.role;
      }

      const rawToken = generateOpaqueSessionToken();
      const tokenSha256 = sha256Hex(rawToken);
      const ttlSeconds = this.env.SESSION_TTL_SECONDS;

      const [inserted] = await tx
        .insert(sessions)
        .values({
          userId: user.id,
          tokenSha256,
          activeRoleContext: activeRole,
          expiresAt: sql`clock_timestamp() + (${ttlSeconds} * interval '1 second')`,
        })
        .returning({
          id: sessions.id,
          expiresAt: sessions.expiresAt,
        });

      if (!inserted) {
        throw new AccessError(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'SESSION_CREATE_FAILED',
          'Could not create session.',
        );
      }

      await tx.insert(auditEvents).values({
        actorUserId: user.id,
        actingRoleContext: activeRole,
        entityType: 'session',
        entityId: inserted.id,
        action: 'SESSION_CREATED',
        metadataRedacted: {
          auth_mode: this.env.APP_MODE,
          role_context: activeRole,
        },
        requestId,
      });

      const csrfToken = computeSessionCsrfToken(
        tokenSha256,
        this.env.sessionCsrfSecret,
      );

      return {
        rawToken,
        response: {
          user: {
            id: user.id,
            canonicalCode: user.canonicalCode,
            fullName: user.fullName,
            institutionalEmail: user.institutionalEmail,
            isSyntheticDemo: user.isSyntheticDemo,
          },
          activeRoleContext: activeRole,
          availableRoles: grants,
          csrfToken,
          expiresAt: inserted.expiresAt.toISOString(),
            mode: this.env.APP_MODE,
          },
        };
      }),
    );
  }

  /**
   * Isolated demo/test authentication ONLY.
   * Triple fail-closed:
   * 1. `loadApiEnv()` throws on boot if dev auth is enabled in staging/production.
   * 2. Handler + service re-verify runtime flags on every call.
   * 3. Accepts ONLY `is_synthetic_demo = true` accounts.
   */
  async devLogin(
    dto: DevLoginRequest,
    requestId?: string,
  ): Promise<CreatedSession> {
    if (
      !this.env.ENABLE_DEV_AUTH ||
      this.env.APP_MODE !== 'demo' ||
      this.env.NODE_ENV === 'production'
    ) {
      throw new AccessError(
        HttpStatus.NOT_FOUND,
        'DEV_AUTH_DISABLED',
        'Endpoint is not available.',
      );
    }

    const { db } = this.requireDb();
    let userRow:
      | { id: string; isSyntheticDemo: boolean; status: string }
      | undefined;

    if ('canonicalCode' in dto) {
      const [found] = await db
        .select({
          id: users.id,
          isSyntheticDemo: users.isSyntheticDemo,
          status: users.status,
        })
        .from(users)
        .where(eq(users.canonicalCode, dto.canonicalCode))
        .limit(1);
      userRow = found;
    } else {
      // Composite (idp_issuer, idp_subject) binding — never `sub` alone
      const [found] = await db
        .select({
          id: users.id,
          isSyntheticDemo: users.isSyntheticDemo,
          status: users.status,
        })
        .from(externalIdentities)
        .innerJoin(users, eq(users.id, externalIdentities.userId))
        .where(
          and(
            eq(externalIdentities.idpIssuer, dto.idpIssuer),
            eq(externalIdentities.idpSubject, dto.idpSubject),
            isNull(externalIdentities.revokedAt),
          ),
        )
        .limit(1);
      userRow = found;
    }

    if (!userRow || !userRow.isSyntheticDemo || userRow.status !== 'ACTIVE') {
      throw new AccessError(
        HttpStatus.UNAUTHORIZED,
        'INVALID_DEMO_IDENTITY',
        'Synthetic demo identity was not found or is inactive.',
      );
    }

    return this.createSessionForUser(userRow.id, dto.activeRoleContext, requestId);
  }

  async resolveSession(rawToken: string): Promise<RequestAuthContext> {
    if (!rawToken || rawToken.length < 20) {
      throw new AccessError(
        HttpStatus.UNAUTHORIZED,
        'SESSION_INVALID',
        'Authentication session is invalid or expired.',
      );
    }

    const { db } = this.requireDb();
    const tokenSha256 = sha256Hex(rawToken);

    const [row] = await db
      .select({
        sessionId: sessions.id,
        userId: users.id,
        canonicalCode: users.canonicalCode,
        fullName: users.fullName,
        institutionalEmail: users.institutionalEmail,
        isSyntheticDemo: users.isSyntheticDemo,
        userStatus: users.status,
        activeRoleContext: sessions.activeRoleContext,
        expiresAt: sessions.expiresAt,
      })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(
        and(
          eq(sessions.tokenSha256, tokenSha256),
          isNull(sessions.revokedAt),
          sql`${sessions.expiresAt} > clock_timestamp()`,
        ),
      )
      .limit(1);

    if (!row || row.userStatus !== 'ACTIVE') {
      throw new AccessError(
        HttpStatus.UNAUTHORIZED,
        'SESSION_INVALID',
        'Authentication session is invalid or expired.',
      );
    }

    // Always re-verify active role grants against live database state
    const availableRoles = await this.loadActiveRoleGrants(db, row.userId);
    if (!availableRoles.some((g) => g.role === row.activeRoleContext)) {
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'ROLE_GRANT_REVOKED',
        'The active role for this session has been revoked.',
      );
    }

    await db
      .update(sessions)
      .set({ lastSeenAt: sql`clock_timestamp()` })
      .where(eq(sessions.id, row.sessionId));

    const csrfToken = computeSessionCsrfToken(
      tokenSha256,
      this.env.sessionCsrfSecret,
    );

    return Object.freeze({
      userId: row.userId,
      canonicalCode: row.canonicalCode,
      fullName: row.fullName,
      institutionalEmail: row.institutionalEmail,
      isSyntheticDemo: row.isSyntheticDemo,
      sessionId: row.sessionId,
      sessionTokenSha256: tokenSha256,
      activeRoleContext: row.activeRoleContext,
      availableRoles: Object.freeze(availableRoles.map((g) => Object.freeze(g))),
      csrfToken,
      expiresAt: row.expiresAt,
    });
  }

  /**
   * Privilege-changing role-context switch with ATOMIC session rotation:
   * 1. Verifies the target role grant is live (`revoked_at IS NULL`) before touching the session.
   * 2. Atomically revokes the previous session (`WHERE id = $1 AND revoked_at IS NULL`),
   *    blocking concurrent double-rotation races with `409 SESSION_ROTATED`.
   * 3. Issues a brand-new 32-byte CSPRNG opaque token, SHA-256 DB digest, expiry,
   *    and HMAC-bound CSRF token so both old cookie and old CSRF token become invalid.
   */
  async switchRoleContext(
    auth: RequestAuthContext,
    nextRole: RoleCode,
    seasonId?: string | null,
    requestId?: string,
  ): Promise<CreatedSession> {
    const { db } = this.requireDb();
    const grants = await this.loadActiveRoleGrants(db, auth.userId);
    const matching = grants.find(
      (g) =>
        g.role === nextRole &&
        (seasonId === undefined || g.seasonId === seasonId),
    );

    if (!matching) {
      await writeDenialAuditSafely(db, {
        actorUserId: auth.userId,
        actingRoleContext: auth.activeRoleContext,
        seasonId: seasonId ?? null,
        entityType: 'session',
        entityId: auth.sessionId,
        action: 'ROLE_ESCALATION_DENIED',
        reason: `Attempted context switch to ungranted role ${nextRole}.`,
        requestId,
      });
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'ROLE_ESCALATION_FORBIDDEN',
        'Requested role context is not assigned to this account.',
      );
    }

    return db.transaction(async (tx) => {
      // Re-verify target grant inside the rotation transaction
      const [liveGrant] = await tx
        .select({ id: userRoleAssignments.id, seasonId: userRoleAssignments.seasonId })
        .from(userRoleAssignments)
        .where(
          and(
            eq(userRoleAssignments.id, matching.assignmentId),
            eq(userRoleAssignments.userId, auth.userId),
            isNull(userRoleAssignments.revokedAt),
          ),
        )
        .for('share')
        .limit(1);

      if (!liveGrant) {
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'ROLE_GRANT_REVOKED',
          'Requested role grant is no longer active.',
        );
      }

      const [revokedOld] = await tx
        .update(sessions)
        .set({
          revokedAt: sql`clock_timestamp()`,
          lastSeenAt: sql`clock_timestamp()`,
        })
        .where(
          and(eq(sessions.id, auth.sessionId), isNull(sessions.revokedAt)),
        )
        .returning({ id: sessions.id });

      if (!revokedOld) {
        throw new AccessError(
          HttpStatus.CONFLICT,
          'SESSION_ROTATED',
          'Session was already rotated or revoked by a concurrent request.',
        );
      }

      const freshRawToken = generateOpaqueSessionToken();
      const freshTokenSha256 = sha256Hex(freshRawToken);
      const ttlSeconds = this.env.SESSION_TTL_SECONDS;

      const [inserted] = await tx
        .insert(sessions)
        .values({
          userId: auth.userId,
          tokenSha256: freshTokenSha256,
          activeRoleContext: nextRole,
          expiresAt: sql`clock_timestamp() + (${ttlSeconds} * interval '1 second')`,
        })
        .returning({
          id: sessions.id,
          expiresAt: sessions.expiresAt,
        });

      if (!inserted) {
        throw new AccessError(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'SESSION_CREATE_FAILED',
          'Could not rotate session.',
        );
      }

      await tx.insert(auditEvents).values({
        actorUserId: auth.userId,
        actingRoleContext: nextRole,
        seasonId: liveGrant.seasonId,
        entityType: 'session',
        entityId: inserted.id,
        action: 'ROLE_CONTEXT_SWITCHED',
        metadataRedacted: {
          from_role: auth.activeRoleContext,
          to_role: nextRole,
          rotated_from_session_id: auth.sessionId,
        },
        requestId,
      });

      const freshCsrfToken = computeSessionCsrfToken(
        freshTokenSha256,
        this.env.sessionCsrfSecret,
      );

      return {
        rawToken: freshRawToken,
        response: {
          user: {
            id: auth.userId,
            canonicalCode: auth.canonicalCode,
            fullName: auth.fullName,
            institutionalEmail: auth.institutionalEmail,
            isSyntheticDemo: auth.isSyntheticDemo,
          },
          activeRoleContext: nextRole,
          availableRoles: grants,
          csrfToken: freshCsrfToken,
          expiresAt: inserted.expiresAt.toISOString(),
          mode: this.env.APP_MODE,
        },
      };
    });
  }

  /**
   * RA-06: Commit session revocation first so an audit-table outage can never leave a
   * session active. Emit SESSION_REVOKED only for the transition that actually revoked
   * the session (preventing duplicate success events under concurrent logout requests).
   * If audit persistence fails after revocation, log a sanitized diagnostic without
   * tokens/PII and still report the confirmed revocation honestly.
   */
  async revokeSession(
    auth: RequestAuthContext,
    reason: string,
    requestId?: string,
  ): Promise<{ revoked: boolean; auditPersisted: boolean }> {
    const { db } = this.requireDb();
    const revokedRows = await db
      .update(sessions)
      .set({ revokedAt: sql`clock_timestamp()` })
      .where(and(eq(sessions.id, auth.sessionId), isNull(sessions.revokedAt)))
      .returning({ id: sessions.id });

    if (revokedRows.length === 0) {
      return { revoked: false, auditPersisted: false };
    }

    try {
      await db.insert(auditEvents).values({
        actorUserId: auth.userId,
        actingRoleContext: auth.activeRoleContext,
        entityType: 'session',
        entityId: auth.sessionId,
        action: 'SESSION_REVOKED',
        reason,
        requestId,
      });
      return { revoked: true, auditPersisted: true };
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
          ? (err as { code: string }).code
          : 'UNKNOWN';
      process.stderr.write(
        `${JSON.stringify({
          level: 'error',
          event: 'LOGOUT_AUDIT_PERSISTENCE_FAILED',
          action: 'SESSION_REVOKED',
          entityId: auth.sessionId,
          requestId: requestId ?? null,
          pgCode: code,
        })}\n`,
      );
      return { revoked: true, auditPersisted: false };
    }
  }

  toSessionResponse(auth: RequestAuthContext): SessionResponse {
    return {
      user: {
        id: auth.userId,
        canonicalCode: auth.canonicalCode,
        fullName: auth.fullName,
        institutionalEmail: auth.institutionalEmail,
        isSyntheticDemo: auth.isSyntheticDemo,
      },
      activeRoleContext: auth.activeRoleContext,
      availableRoles: [...auth.availableRoles],
      csrfToken: auth.csrfToken,
      expiresAt: auth.expiresAt.toISOString(),
      mode: this.env.APP_MODE,
    };
  }
}
