import 'reflect-metadata';
import fastifyCookie from '@fastify/cookie';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import {
  CSRF_HEADER_NAME,
  SESSION_COOKIE_NAME_DEV,
} from '@placemd/contracts';
import {
  and,
  assertLiveTestDatabaseIdentity,
  auditEvents,
  buildSecurityTestDbSpecs,
  createDatabaseClient,
  eq,
  externalIdentities,
  placementSeasons,
  seasonMemberships,
  studentProfiles,
  userRoleAssignments,
  users,
  type DatabaseClient,
} from '@placemd/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AccessGuard } from '../../dist/auth/access.guard.js';
import { registerPrivateCachePolicy } from '../../dist/auth/cache-policy.js';
import { AuthController } from '../../dist/auth/auth.controller.js';
import { AuthorizationService } from '../../dist/auth/authorization.service.js';
import { ApiExceptionFilter } from '../../dist/auth/errors.js';
import { SessionService } from '../../dist/auth/session.service.js';
import { loadApiEnv } from '../../dist/env.js';
import { RegistrationsController } from '../../dist/registrations/registrations.controller.js';
import { RegistrationsService } from '../../dist/registrations/registrations.service.js';
import { API_ENV_TOKEN, DB_CLIENT_TOKEN } from '../../dist/tokens.js';

function getCookie(headers: Record<string, string | string[] | undefined>): string {
  const raw = headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const hit = list.find((item) => item.startsWith(`${SESSION_COOKIE_NAME_DEV}=`));
  if (!hit) throw new Error('Missing dev session cookie');
  return `${SESSION_COOKIE_NAME_DEV}=${hit.slice(SESSION_COOKIE_NAME_DEV.length + 1).split(';')[0] ?? ''}`;
}

describe('Task 4.2 Season Registration HTTP security & integrity suite', () => {
  const migratorUrl = process.env.TEST_MIGRATOR_DATABASE_URL;
  const appUrl = process.env.TEST_APP_DATABASE_URL;

  if (!migratorUrl || !appUrl) {
    throw new Error(
      'FAIL_CLOSED: TEST_MIGRATOR_DATABASE_URL and TEST_APP_DATABASE_URL are required.',
    );
  }

  const WEB_ORIGIN = 'http://127.0.0.1:5173';
  let app: NestFastifyApplication;
  let appDb: DatabaseClient;
  let migDb: DatabaseClient;

  let seasonOpenId = '';
  let seasonDraftId = '';
  let admId = '';
  let s13Id = '';
  let s13MemId = '';
  let s14Id = '';
  const race1UserCode = 'USR-T42-R1';
  const race2UserCode = 'USR-T42-R2';

  async function ensureCohortFixture(opts: {
    code: string;
    email: string;
    sub: string;
    roll: string;
    grantOpen: boolean;
    grantDraft?: boolean;
    withMembership: boolean;
    registerRevision?: number;
    bonafideStatus?: 'NOT_SUBMITTED' | 'PENDING_REVIEW' | 'VERIFIED' | 'REJECTED';
  }): Promise<{ userId: string; membershipId: string | null }> {
    await migDb.db
      .insert(users)
      .values({
        canonicalCode: opts.code,
        fullName: `${opts.code} Synthetic Fixture`,
        institutionalEmail: opts.email,
        isSyntheticDemo: true,
        status: 'ACTIVE',
      })
      .onConflictDoNothing({ target: users.canonicalCode });

    const [u] = await migDb.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, opts.code));
    if (!u) throw new Error(`Missing user ${opts.code}`);

    await migDb.db
      .insert(externalIdentities)
      .values({
        userId: u.id,
        idpIssuer: 'https://demo-idp.invalid',
        idpSubject: opts.sub,
        hostedDomain: 'demo.invalid',
        emailVerified: true,
        boundByUserId: admId,
      })
      .onConflictDoNothing();

    if (opts.grantOpen) {
      await migDb.db
        .insert(userRoleAssignments)
        .values({
          userId: u.id,
          seasonId: seasonOpenId,
          role: 'STUDENT',
          canCreateDrives: false,
          assignedByUserId: admId,
        })
        .onConflictDoNothing();
    }
    if (opts.grantDraft) {
      await migDb.db
        .insert(userRoleAssignments)
        .values({
          userId: u.id,
          seasonId: seasonDraftId,
          role: 'STUDENT',
          canCreateDrives: false,
          assignedByUserId: admId,
        })
        .onConflictDoNothing();
    }

    if (!opts.withMembership) {
      return { userId: u.id, membershipId: null };
    }

    await migDb.db
      .insert(seasonMemberships)
      .values({
        seasonId: seasonOpenId,
        userId: u.id,
        rollNumber: opts.roll,
        programmeType: 'M_TECH',
        programmeBranch: 'AI & Data Science',
        registrationStatus: 'COHORT_PRELOADED',
        currentResumeUrl: null,
        registeredAt: null,
      })
      .onConflictDoNothing();

    const [mem] = await migDb.db
      .select()
      .from(seasonMemberships)
      .where(
        and(
          eq(seasonMemberships.seasonId, seasonOpenId),
          eq(seasonMemberships.userId, u.id),
        ),
      );
    if (!mem) throw new Error(`Missing membership for ${opts.code}`);

    const bStatus = opts.bonafideStatus ?? 'PENDING_REVIEW';
    await migDb.db
      .insert(studentProfiles)
      .values({
        seasonMembershipId: mem.id,
        hasActiveBacklog: false,
        bonafideStatus: bStatus,
        bonafideVerifiedByUserId: bStatus === 'VERIFIED' ? admId : null,
        bonafideVerifiedAt: bStatus === 'VERIFIED' ? new Date('2026-10-01T09:00:00.000Z') : null,
        registerRevision: opts.registerRevision ?? 1,
      })
      .onConflictDoNothing({ target: studentProfiles.seasonMembershipId });

    return { userId: u.id, membershipId: mem.id };
  }

  async function loginAs(
    canonicalCode: string,
    activeRoleContext: 'STUDENT' | 'COORDINATOR' | 'ADMIN' = 'STUDENT',
  ) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      headers: { origin: WEB_ORIGIN },
      payload: { canonicalCode, activeRoleContext },
    });
    expect(res.statusCode).toBe(200);
    const json = res.json<Record<string, unknown>>();
    return { cookie: getCookie(res.headers), csrf: String(json.csrfToken) };
  }

  beforeAll(async () => {
    await assertLiveTestDatabaseIdentity(buildSecurityTestDbSpecs(process.env));
    appDb = createDatabaseClient(appUrl, { max: 6 });
    migDb = createDatabaseClient(migratorUrl, { max: 2 });

    const env = loadApiEnv({
      NODE_ENV: 'test',
      APP_MODE: 'demo',
      ENABLE_DEV_AUTH: 'true',
      WEB_ORIGIN,
      SESSION_CSRF_SECRET: 'test-reg-csrf-secret-key-at-least-32-chars!!',
      APP_DATABASE_URL: appUrl,
    });

    class RegTestModule {}
    Module({
      controllers: [AuthController, RegistrationsController],
      providers: [
        { provide: API_ENV_TOKEN, useValue: env },
        { provide: DB_CLIENT_TOKEN, useValue: appDb },
        SessionService,
        AuthorizationService,
        AccessGuard,
        RegistrationsService,
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    })(RegTestModule);

    app = await NestFactory.create<NestFastifyApplication>(
      RegTestModule,
      new FastifyAdapter({ trustProxy: false }),
      { logger: false },
    );
    app.setGlobalPrefix('api');
    await app.register(fastifyCookie);
    registerPrivateCachePolicy(app.getHttpAdapter().getInstance());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    const [sOpen] = await migDb.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2026-27'));
    seasonOpenId = sOpen!.id;

    await migDb.db
      .insert(placementSeasons)
      .values({
        code: '2027-28',
        name: 'Synthetic Closed Season',
        status: 'DRAFT',
        startsAt: new Date('2027-07-01T00:00:00.000Z'),
        endsAt: new Date('2028-06-30T23:59:59.000Z'),
      })
      .onConflictDoNothing({ target: placementSeasons.code });
    const [sDraft] = await migDb.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2027-28'));
    seasonDraftId = sDraft!.id;

    const [adm] = await migDb.db
      .select()
      .from(users)
      .where(eq(users.canonicalCode, 'USR-ADM01'));
    admId = adm!.id;

    const s13 = await ensureCohortFixture({
      code: 'USR-T42-S13',
      email: 't42-s13@demo.invalid',
      sub: 'sso-sub-t42-s13',
      roll: '26T42MT013',
      grantOpen: true,
      grantDraft: true,
      withMembership: true,
      bonafideStatus: 'PENDING_REVIEW',
    });
    s13Id = s13.userId;
    s13MemId = s13.membershipId!;

    await ensureCohortFixture({
      code: 'USR-T42-S15',
      email: 't42-s15@demo.invalid',
      sub: 'sso-sub-t42-s15',
      roll: '26T42VF015',
      grantOpen: true,
      withMembership: true,
      bonafideStatus: 'VERIFIED',
      registerRevision: 1,
    });

    // Preloaded cohort membership inside the DRAFT season to verify SEASON_NOT_OPEN
    await migDb.db
      .insert(seasonMemberships)
      .values({
        seasonId: seasonDraftId,
        userId: s13Id,
        rollNumber: '27T42MT013',
        programmeType: 'M_TECH',
        programmeBranch: 'AI & Data Science',
        registrationStatus: 'COHORT_PRELOADED',
      })
      .onConflictDoNothing();

    const s14 = await ensureCohortFixture({
      code: 'USR-T42-S14',
      email: 't42-s14@demo.invalid',
      sub: 'sso-sub-t42-s14',
      roll: 'UNUSED',
      grantOpen: true,
      withMembership: false,
    });
    s14Id = s14.userId;

    await ensureCohortFixture({
      code: race1UserCode,
      email: 't42-r1@demo.invalid',
      sub: 'sso-sub-t42-r1',
      roll: '26T42R001',
      grantOpen: true,
      withMembership: true,
    });
    await ensureCohortFixture({
      code: race2UserCode,
      email: 't42-r2@demo.invalid',
      sub: 'sso-sub-t42-r2',
      roll: '26T42R002',
      grantOpen: true,
      withMembership: true,
    });
  });

  afterAll(async () => {
    await app?.close();
    await appDb?.pool.end();
    await migDb?.pool.end();
  });

  it('blocks unauthenticated, non-student contexts, dual-role coordinator context, cross-season, CSRF, and unlisted accounts', async () => {
    expect(
      (await app.inject({ method: 'GET', url: '/api/registrations/seasons' })).statusCode,
    ).toBe(401);

    const coord = await loginAs('USR-C02', 'COORDINATOR');
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/registrations/seasons/${seasonOpenId}`,
          headers: { cookie: coord.cookie },
        })
      ).statusCode,
    ).toBe(403);

    // Dual-role USR-S11 acting as COORDINATOR cannot touch student registration endpoints
    const dualCoord = await loginAs('USR-S11', 'COORDINATOR');
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/registrations/seasons/${seasonOpenId}`,
          headers: { cookie: dualCoord.cookie },
        })
      ).statusCode,
    ).toBe(403);

    const adm = await loginAs('USR-ADM01', 'ADMIN');
    expect(
      (
        await app.inject({
          method: 'GET',
          url: `/api/registrations/seasons/${seasonOpenId}`,
          headers: { cookie: adm.cookie },
        })
      ).statusCode,
    ).toBe(403);

    // Cross-season denied for student without grant
    const r1 = await loginAs(race1UserCode, 'STUDENT');
    const crossSeason = await app.inject({
      method: 'GET',
      url: `/api/registrations/seasons/${seasonDraftId}`,
      headers: { cookie: r1.cookie },
    });
    expect(crossSeason.statusCode).toBe(403);
    expect(crossSeason.json()).toMatchObject({ code: 'CROSS_SEASON_ACCESS_FORBIDDEN' });

    // Unlisted account gets calm NOT_IN_COHORT read and 403 on draft/submit
    const s14 = await loginAs('USR-T42-S14', 'STUDENT');
    const s14View = await app.inject({
      method: 'GET',
      url: `/api/registrations/seasons/${seasonOpenId}`,
      headers: { cookie: s14.cookie },
    });
    expect(s14View.statusCode).toBe(200);
    expect(s14View.json()).toMatchObject({ cohortStatus: 'NOT_IN_COHORT', workflow: null });
    expect(s14Id).toBeTruthy();

    const s14Draft = await app.inject({
      method: 'PUT',
      url: `/api/registrations/seasons/${seasonOpenId}/draft`,
      headers: { cookie: s14.cookie, [CSRF_HEADER_NAME]: s14.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: 1,
        personalEmail: 's14@demo.invalid',
        contactNumber: '9876543210',
        permanentAddress: null,
        currentResumeUrl: null,
      },
    });
    expect(s14Draft.statusCode).toBe(403);
    expect(s14Draft.json()).toMatchObject({ code: 'NOT_IN_COHORT' });

    // CSRF missing blocked on PUT draft
    const noCsrf = await app.inject({
      method: 'PUT',
      url: `/api/registrations/seasons/${seasonOpenId}/draft`,
      headers: { cookie: r1.cookie, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: 1,
        personalEmail: null,
        contactNumber: null,
        permanentAddress: null,
        currentResumeUrl: null,
      },
    });
    expect(noCsrf.statusCode).toBe(403);
    expect(noCsrf.json()).toMatchObject({ code: 'CSRF_TOKEN_INVALID' });
  });

  it('rejects restricted authoritative field tampering, invalid URLs, closed season, and stale versions', async () => {
    const s13 = await loginAs('USR-T42-S13', 'STUDENT');

    // Closed season blocks draft & submit cleanly
    const closedDraft = await app.inject({
      method: 'PUT',
      url: `/api/registrations/seasons/${seasonDraftId}/draft`,
      headers: { cookie: s13.cookie, [CSRF_HEADER_NAME]: s13.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: 1,
        personalEmail: 's13@demo.invalid',
        contactNumber: '9876543210',
        permanentAddress: null,
        currentResumeUrl: null,
      },
    });
    expect(closedDraft.statusCode).toBe(409);
    expect(closedDraft.json()).toMatchObject({ code: 'SEASON_NOT_OPEN' });

    // Attempt overwriting authoritative fields -> 403 RESTRICTED_FIELD + audited without raw values
    const tamper = await app.inject({
      method: 'PUT',
      url: `/api/registrations/seasons/${seasonOpenId}/draft`,
      headers: { cookie: s13.cookie, [CSRF_HEADER_NAME]: s13.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: 1,
        personalEmail: 's13@demo.invalid',
        contactNumber: '9876543210',
        permanentAddress: null,
        currentResumeUrl: null,
        rollNumber: '26SPOOF999',
        cgpaValue: '9.99',
        bonafideStatus: 'VERIFIED',
      },
    });
    expect(tamper.statusCode).toBe(403);
    expect(tamper.json()).toMatchObject({ code: 'RESTRICTED_FIELD' });

    const [tamperAudit] = await migDb.db
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.actorUserId, s13Id),
          eq(auditEvents.action, 'RESTRICTED_FIELD_ATTEMPT_DENIED'),
        ),
      )
      .limit(1);
    expect(tamperAudit).toBeTruthy();
    expect(JSON.stringify(tamperAudit?.metadataRedacted)).not.toContain('26SPOOF999');
    expect(JSON.stringify(tamperAudit?.metadataRedacted)).not.toContain('9.99');

    // Unsafe resume URL blocked
    const badUrl = await app.inject({
      method: 'PUT',
      url: `/api/registrations/seasons/${seasonOpenId}/draft`,
      headers: { cookie: s13.cookie, [CSRF_HEADER_NAME]: s13.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: 1,
        personalEmail: 's13@demo.invalid',
        contactNumber: '9876543210',
        permanentAddress: null,
        currentResumeUrl: 'javascript:alert(1)',
      },
    });
    expect(badUrl.statusCode).toBe(400);

    // Save valid draft -> version 1 to 2
    const saved = await app.inject({
      method: 'PUT',
      url: `/api/registrations/seasons/${seasonOpenId}/draft`,
      headers: { cookie: s13.cookie, [CSRF_HEADER_NAME]: s13.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: 1,
        personalEmail: 'S13MT-PERSONAL@DEMO.INVALID',
        contactNumber: '98765 43210',
        permanentAddress: 'Hostel Demo Block',
        currentResumeUrl: 'https://demo.invalid/resumes/s13mt-v1.pdf',
      },
    });
    expect(saved.statusCode).toBe(200);
    const savedJson = saved.json<{
      workflow: { registrationStatus: string; version: number; draftSavedAt: string };
      studentEditable: { personalEmail: string; contactNumber: string };
    }>();
    expect(savedJson.workflow.registrationStatus).toBe('DRAFT');
    expect(savedJson.workflow.version).toBe(2);
    expect(savedJson.workflow.draftSavedAt).toBeTruthy();
    expect(savedJson.studentEditable.personalEmail).toBe('s13mt-personal@demo.invalid');
    expect(savedJson.studentEditable.contactNumber).toBe('+919876543210');

    // Stale version rejected
    const stale = await app.inject({
      method: 'PUT',
      url: `/api/registrations/seasons/${seasonOpenId}/draft`,
      headers: { cookie: s13.cookie, [CSRF_HEADER_NAME]: s13.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: 1,
        personalEmail: 'stale@demo.invalid',
        contactNumber: '9876543210',
        permanentAddress: null,
        currentResumeUrl: null,
      },
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ code: 'VERSION_CONFLICT' });

    // Verify authoritative roll number untouched after draft edits
    const [memAfter] = await migDb.db
      .select()
      .from(seasonMemberships)
      .where(eq(seasonMemberships.id, s13MemId));
    expect(memAfter?.rollNumber).toBe('26T42MT013');
  });

  it('submits once, enforces server-side acknowledgment, separates PENDING_VERIFY vs VERIFIED_ACTIVE, freezes receipt snapshot, sets no-store headers, and blocks ownership spoofing', async () => {
    const s13 = await loginAs('USR-T42-S13', 'STUDENT');
    const idemKey = 'reg_t42_s13_primary_0001';
    const submitPayload = {
      expectedVersion: 2,
      idempotencyKey: idemKey,
      personalEmail: 's13mt-personal@demo.invalid',
      contactNumber: '+919876543210',
      permanentAddress: 'Hostel Demo Block',
      currentResumeUrl: 'https://demo.invalid/resumes/s13mt-v1.pdf',
      confirmedAccurate: true,
    };

    // Privacy headers: strict non-caching & no unnecessary internal/PII fields
    const viewRes = await app.inject({
      method: 'GET',
      url: `/api/registrations/seasons/${seasonOpenId}`,
      headers: { cookie: s13.cookie, 'x-user-id': admId },
    });
    expect(viewRes.statusCode).toBe(200);
    expect(String(viewRes.headers['cache-control'])).toMatch(/no-store/i);
    expect(String(viewRes.headers['vary'])).toMatch(/cookie/i);
    const rawViewText = viewRes.body;
    expect(rawViewText).not.toContain('bonafideEvidenceRef');
    expect(rawViewText).not.toContain('registrationIdempotencyKey');
    expect(rawViewText).not.toContain('registrationPayloadSha256');

    // Ownership spoofing check: Student S15 passing spoofed headers/query still gets ONLY own record
    const s15 = await loginAs('USR-T42-S15', 'STUDENT');
    const spoofRead = await app.inject({
      method: 'GET',
      url: `/api/registrations/seasons/${seasonOpenId}?userId=${s13Id}&rollNumber=26T42MT013`,
      headers: { cookie: s15.cookie, 'x-user-id': s13Id, 'x-roll-number': '26T42MT013' },
    });
    expect(spoofRead.statusCode).toBe(200);
    expect(spoofRead.json<{ authoritative: { rollNumber: string } }>().authoritative.rollNumber).toBe('26T42VF015');

    // Server-side review acknowledgment enforcement (omitted, false, string spoof)
    const { confirmedAccurate: _omit, ...missingAck } = submitPayload;
    void _omit;
    for (const badAckPayload of [
      missingAck,
      { ...submitPayload, confirmedAccurate: false },
      { ...submitPayload, confirmedAccurate: 'true' },
    ]) {
      const ackFail = await app.inject({
        method: 'POST',
        url: `/api/registrations/seasons/${seasonOpenId}/submit`,
        headers: { cookie: s13.cookie, [CSRF_HEADER_NAME]: s13.csrf, origin: WEB_ORIGIN },
        payload: badAckPayload,
      });
      expect(ackFail.statusCode).toBe(400);
    }

    // S13 has bonafideStatus PENDING_REVIEW -> MUST be PENDING_VERIFY (never falsely VERIFIED_ACTIVE!)
    const first = await app.inject({
      method: 'POST',
      url: `/api/registrations/seasons/${seasonOpenId}/submit`,
      headers: { cookie: s13.cookie, [CSRF_HEADER_NAME]: s13.csrf, origin: WEB_ORIGIN },
      payload: submitPayload,
    });
    expect(first.statusCode).toBe(200);
    expect(String(first.headers['cache-control'])).toMatch(/no-store/i);
    const receipt = first.json<{
      receiptCode: string;
      registrationStatus: string;
      idempotentReplay: boolean;
      version: number;
      submittedSnapshot: {
        rollNumber: string;
        personalEmail: string;
        contactNumber: string;
        permanentAddressProvided: boolean;
        submittedResumeUrl: string;
        bonafideStatusAtSubmit: string;
        registrationStatusAtSubmit: string;
        reviewAcknowledged: boolean;
        reviewAcknowledgedAt: string;
      };
    }>();
    expect(receipt.registrationStatus).toBe('PENDING_VERIFY');
    expect(receipt.receiptCode).toMatch(/^REG-2026-27-[0-9A-F]{8}$/);
    expect(receipt.idempotentReplay).toBe(false);
    expect(receipt.submittedSnapshot).toMatchObject({
      rollNumber: '26T42MT013',
      personalEmail: 's13mt-personal@demo.invalid',
      contactNumber: '+919876543210',
      permanentAddressProvided: true,
      submittedResumeUrl: 'https://demo.invalid/resumes/s13mt-v1.pdf',
      bonafideStatusAtSubmit: 'PENDING_REVIEW',
      registrationStatusAtSubmit: 'PENDING_VERIFY',
      reviewAcknowledged: true,
    });
    // Raw permanent address MUST NOT be duplicated into the snapshot
    expect(JSON.stringify(receipt.submittedSnapshot)).not.toContain('Hostel Demo Block');

    // S15 has registerRevision >= 1 AND bonafideStatus === 'VERIFIED' -> VERIFIED_ACTIVE!
    const s15Submit = await app.inject({
      method: 'POST',
      url: `/api/registrations/seasons/${seasonOpenId}/submit`,
      headers: { cookie: s15.cookie, [CSRF_HEADER_NAME]: s15.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: 1,
        idempotencyKey: 'reg_t42_s15_verified_0001',
        personalEmail: 's15-verified@demo.invalid',
        contactNumber: '+919800000015',
        permanentAddress: null,
        currentResumeUrl: null,
        confirmedAccurate: true,
      },
    });
    expect(s15Submit.statusCode).toBe(200);
    expect(s15Submit.json<{ registrationStatus: string }>().registrationStatus).toBe('VERIFIED_ACTIVE');

    // Same key + same payload -> idempotent replay returning identical receipt
    const replay = await app.inject({
      method: 'POST',
      url: `/api/registrations/seasons/${seasonOpenId}/submit`,
      headers: { cookie: s13.cookie, [CSRF_HEADER_NAME]: s13.csrf, origin: WEB_ORIGIN },
      payload: submitPayload,
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json()).toMatchObject({
      receiptCode: receipt.receiptCode,
      idempotentReplay: true,
      version: receipt.version,
    });

    // Same key + different payload -> 409 IDEMPOTENCY_CONFLICT
    const conflict = await app.inject({
      method: 'POST',
      url: `/api/registrations/seasons/${seasonOpenId}/submit`,
      headers: { cookie: s13.cookie, [CSRF_HEADER_NAME]: s13.csrf, origin: WEB_ORIGIN },
      payload: { ...submitPayload, personalEmail: 'changed@demo.invalid' },
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json()).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });

    // Different key after submit -> 409 ALREADY_REGISTERED
    const dup = await app.inject({
      method: 'POST',
      url: `/api/registrations/seasons/${seasonOpenId}/submit`,
      headers: { cookie: s13.cookie, [CSRF_HEADER_NAME]: s13.csrf, origin: WEB_ORIGIN },
      payload: { ...submitPayload, idempotencyKey: 'reg_t42_s13_different_0002' },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json()).toMatchObject({ code: 'ALREADY_REGISTERED' });

    // Editing draft after submit -> 409 REGISTRATION_LOCKED
    const editLocked = await app.inject({
      method: 'PUT',
      url: `/api/registrations/seasons/${seasonOpenId}/draft`,
      headers: { cookie: s13.cookie, [CSRF_HEADER_NAME]: s13.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: receipt.version,
        personalEmail: 'new@demo.invalid',
        contactNumber: '9876543210',
        permanentAddress: null,
        currentResumeUrl: null,
      },
    });
    expect(editLocked.statusCode).toBe(409);
    expect(editLocked.json()).toMatchObject({ code: 'REGISTRATION_LOCKED' });

    // Simulate later profile resume update & authorized contact/record update:
    // immutable registration_receipt_snapshot MUST remain unchanged!
    await migDb.pool.query(
      `UPDATE app.season_memberships SET current_resume_url = 'https://demo.invalid/resumes/s13mt-v2-later.pdf' WHERE id = $1`,
      [s13MemId],
    );
    await migDb.pool.query(
      `UPDATE app.student_profiles SET personal_email = 'updated-later@demo.invalid', contact_number = '+919999999999', register_revision = 2 WHERE season_membership_id = $1`,
      [s13MemId],
    );

    const afterMutation = await app.inject({
      method: 'GET',
      url: `/api/registrations/seasons/${seasonOpenId}`,
      headers: { cookie: s13.cookie },
    });
    expect(afterMutation.statusCode).toBe(200);
    const afterJson = afterMutation.json<{
      studentEditable: { currentResumeUrl: string; personalEmail: string };
      authoritative: { registerRevision: number };
      workflow: { submittedSnapshot: { submittedResumeUrl: string; personalEmail: string; contactNumber: string; registerRevisionAtSubmit: number } };
    }>();
    expect(afterJson.studentEditable.currentResumeUrl).toBe('https://demo.invalid/resumes/s13mt-v2-later.pdf');
    expect(afterJson.studentEditable.personalEmail).toBe('updated-later@demo.invalid');
    expect(afterJson.authoritative.registerRevision).toBe(2);
    expect(afterJson.workflow.submittedSnapshot.submittedResumeUrl).toBe('https://demo.invalid/resumes/s13mt-v1.pdf');
    expect(afterJson.workflow.submittedSnapshot.personalEmail).toBe('s13mt-personal@demo.invalid');
    expect(afterJson.workflow.submittedSnapshot.contactNumber).toBe('+919876543210');
    expect(afterJson.workflow.submittedSnapshot.registerRevisionAtSubmit).toBe(1);

    // Audit metadata MUST redact personal email, phone, address, and resume URL
    const [regAudit] = await migDb.db
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.entityId, s13MemId),
          eq(auditEvents.action, 'SEASON_REGISTERED'),
        ),
      );
    const metaStr = JSON.stringify(regAudit?.metadataRedacted ?? {});
    expect(metaStr).not.toContain('s13mt-personal@demo.invalid');
    expect(metaStr).not.toContain('9876543210');
    expect(metaStr).not.toContain('Hostel Demo Block');
    expect(metaStr).not.toContain('s13mt-v1.pdf');
    expect(metaStr).toContain('"review_acknowledged":true');

    // Direct DB immutability trigger blocks status revert, receipt tampering, and snapshot tampering
    await expect(
      migDb.pool.query(
        `UPDATE app.season_memberships SET registration_status = 'DRAFT' WHERE id = $1`,
        [s13MemId],
      ),
    ).rejects.toMatchObject({ code: '55000' });
    await expect(
      migDb.pool.query(
        `UPDATE app.season_memberships SET registration_receipt_code = 'REG-TAMPERED' WHERE id = $1`,
        [s13MemId],
      ),
    ).rejects.toMatchObject({ code: '55000' });
    await expect(
      migDb.pool.query(
        `UPDATE app.season_memberships SET registration_receipt_snapshot = '{"tampered":true}'::jsonb WHERE id = $1`,
        [s13MemId],
      ),
    ).rejects.toMatchObject({ code: '55000' });
  });

  it('serializes concurrent duplicate submissions cleanly for distinct and identical keys', async () => {
    // Distinct keys racing -> exactly [200, 409]
    const r1 = await loginAs(race1UserCode, 'STUDENT');
    const base1 = {
      expectedVersion: 1,
      personalEmail: 'race1@demo.invalid',
      contactNumber: '9811111111',
      permanentAddress: null,
      currentResumeUrl: null,
      confirmedAccurate: true,
    };
    const [dA, dB] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/registrations/seasons/${seasonOpenId}/submit`,
        headers: { cookie: r1.cookie, [CSRF_HEADER_NAME]: r1.csrf, origin: WEB_ORIGIN },
        payload: { ...base1, idempotencyKey: 'reg_race1_key_alpha_0001' },
      }),
      app.inject({
        method: 'POST',
        url: `/api/registrations/seasons/${seasonOpenId}/submit`,
        headers: { cookie: r1.cookie, [CSRF_HEADER_NAME]: r1.csrf, origin: WEB_ORIGIN },
        payload: { ...base1, idempotencyKey: 'reg_race1_key_beta_0002' },
      }),
    ]);
    const sortedDistinct = [dA.statusCode, dB.statusCode].sort((a, b) => a - b);
    expect(sortedDistinct).toEqual([200, 409]);

    // Identical key + payload racing -> BOTH 200 with exact same receipt code
    const r2 = await loginAs(race2UserCode, 'STUDENT');
    const samePayload = {
      expectedVersion: 1,
      idempotencyKey: 'reg_race2_same_key_0001',
      personalEmail: 'race2@demo.invalid',
      contactNumber: '9822222222',
      permanentAddress: null,
      currentResumeUrl: null,
      confirmedAccurate: true,
    };
    const [sA, sB] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/registrations/seasons/${seasonOpenId}/submit`,
        headers: { cookie: r2.cookie, [CSRF_HEADER_NAME]: r2.csrf, origin: WEB_ORIGIN },
        payload: samePayload,
      }),
      app.inject({
        method: 'POST',
        url: `/api/registrations/seasons/${seasonOpenId}/submit`,
        headers: { cookie: r2.cookie, [CSRF_HEADER_NAME]: r2.csrf, origin: WEB_ORIGIN },
        payload: samePayload,
      }),
    ]);
    expect(sA.statusCode).toBe(200);
    expect(sB.statusCode).toBe(200);
    expect(sA.json().receiptCode).toBe(sB.json().receiptCode);
  });
});
