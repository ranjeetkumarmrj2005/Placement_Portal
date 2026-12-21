import 'reflect-metadata';
import fastifyCookie from '@fastify/cookie';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { CSRF_HEADER_NAME, SESSION_COOKIE_NAME_DEV } from '@placemd/contracts';
import {
  academicCorrectionRequests,
  academicSemesterRecords,
  and,
  assertLiveTestDatabaseIdentity,
  auditEvents,
  buildSecurityTestDbSpecs,
  createDatabaseClient,
  eq,
  externalIdentities,
  placementSeasons,
  seasonMemberships,
  sql,
  studentProfiles,
  userRoleAssignments,
  users,
  verifiedOffers,
  writebackRecords,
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
import { RecordsController } from '../../dist/records/records.controller.js';
import { RecordsService } from '../../dist/records/records.service.js';
import { RegistrationsController } from '../../dist/registrations/registrations.controller.js';
import { RegistrationsService } from '../../dist/registrations/registrations.service.js';
import { ResumesController } from '../../dist/resumes/resumes.controller.js';
import { ResumesService } from '../../dist/resumes/resumes.service.js';
import { API_ENV_TOKEN, DB_CLIENT_TOKEN } from '../../dist/tokens.js';

function getCookie(headers: Record<string, string | string[] | undefined>): string {
  const raw = headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const hit = list.find((item) => item.startsWith(`${SESSION_COOKIE_NAME_DEV}=`));
  if (!hit) throw new Error('Missing dev session cookie');
  return `${SESSION_COOKIE_NAME_DEV}=${hit.slice(SESSION_COOKIE_NAME_DEV.length + 1).split(';')[0] ?? ''}`;
}

describe('Task 4.3 Academic Record Corrections HTTP security & integrity suite', () => {
  const migratorUrl = process.env.TEST_MIGRATOR_DATABASE_URL;
  const appUrl = process.env.TEST_APP_DATABASE_URL;
  if (!migratorUrl || !appUrl) {
    throw new Error('FAIL_CLOSED: TEST_MIGRATOR_DATABASE_URL and TEST_APP_DATABASE_URL required.');
  }

  const WEB_ORIGIN = 'http://127.0.0.1:5173';
  let app: NestFastifyApplication;
  let appDb: DatabaseClient;
  let migDb: DatabaseClient;

  let seasonId = '';
  let seasonOtherId = '';
  let admId = '';
  let selfAdminId = '';
  let selfAdminMemId = '';
  let stuId = '';
  let stuMemId = '';
  let raceStuMemId = '';

  async function loginAs(canonicalCode: string, activeRoleContext: 'STUDENT' | 'COORDINATOR' | 'ADMIN') {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      headers: { origin: WEB_ORIGIN },
      payload: { canonicalCode, activeRoleContext },
    });
    expect(res.statusCode).toBe(200);
    return {
      cookie: getCookie(res.headers),
      csrf: String(res.json<Record<string, unknown>>().csrfToken),
    };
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
      SESSION_CSRF_SECRET: 'test-t43-csrf-secret-key-at-least-32-chars!!',
      APP_DATABASE_URL: appUrl,
    });

    class RecTestModule {}
    Module({
      controllers: [AuthController, RecordsController, RegistrationsController, ResumesController],
      providers: [
        { provide: API_ENV_TOKEN, useValue: env },
        { provide: DB_CLIENT_TOKEN, useValue: appDb },
        SessionService,
        AuthorizationService,
        AccessGuard,
        RecordsService,
        RegistrationsService,
        ResumesService,
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    })(RecTestModule);

    app = await NestFactory.create<NestFastifyApplication>(
      RecTestModule,
      new FastifyAdapter({ trustProxy: false }),
      { logger: false },
    );
    app.setGlobalPrefix('api');
    await app.register(fastifyCookie);
    registerPrivateCachePolicy(app.getHttpAdapter().getInstance());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    const [sOpen] = await migDb.db.select().from(placementSeasons).where(eq(placementSeasons.code, '2026-27'));
    seasonId = sOpen!.id;

    await migDb.db
      .insert(placementSeasons)
      .values({
        code: '2027-28',
        name: 'Draft Season',
        status: 'DRAFT',
        startsAt: new Date('2027-07-01T00:00:00.000Z'),
        endsAt: new Date('2028-06-30T23:59:59.000Z'),
      })
      .onConflictDoNothing({ target: placementSeasons.code });
    const [sOther] = await migDb.db.select().from(placementSeasons).where(eq(placementSeasons.code, '2027-28'));
    seasonOtherId = sOther!.id;

    const [adm] = await migDb.db.select().from(users).where(eq(users.canonicalCode, 'USR-ADM01'));
    admId = adm!.id;

    // Create dedicated Task 4.3 synthetic users
    const userDefs = [
      { code: 'USR-T43-STU', name: 'T43 Student', email: 't43-stu@demo.invalid', sub: 'sso-t43-stu', roll: '26T43STU01', isAdm: false, prog: 'B_TECH' as const },
      { code: 'USR-T43-RACE', name: 'T43 Race Student', email: 't43-race@demo.invalid', sub: 'sso-t43-race', roll: '26T43RAC01', isAdm: false, prog: 'B_TECH' as const },
      { code: 'USR-T43-SELFADM', name: 'T43 Dual Admin Student', email: 't43-selfadm@demo.invalid', sub: 'sso-t43-selfadm', roll: '26T43ADM01', isAdm: true, prog: 'B_TECH' as const },
    ];

    for (const def of userDefs) {
      await migDb.db
        .insert(users)
        .values({
          canonicalCode: def.code,
          fullName: def.name,
          institutionalEmail: def.email,
          isSyntheticDemo: true,
          status: 'ACTIVE',
        })
        .onConflictDoNothing({ target: users.canonicalCode });

      const [u] = await migDb.db.select().from(users).where(eq(users.canonicalCode, def.code));
      await migDb.db
        .insert(externalIdentities)
        .values({
          userId: u!.id,
          idpIssuer: 'https://demo-idp.invalid',
          idpSubject: def.sub,
          hostedDomain: 'demo.invalid',
          emailVerified: true,
          boundByUserId: admId,
        })
        .onConflictDoNothing();

      await migDb.db
        .insert(userRoleAssignments)
        .values({
          userId: u!.id,
          seasonId,
          role: 'STUDENT',
          canCreateDrives: false,
          assignedByUserId: admId,
        })
        .onConflictDoNothing();

      if (def.isAdm) {
        await migDb.db
          .insert(userRoleAssignments)
          .values({
            userId: u!.id,
            seasonId: null,
            role: 'ADMIN',
            canCreateDrives: true,
            assignedByUserId: admId,
          })
          .onConflictDoNothing();
      }

      const frozenSnap = {
        snapshotVersion: 1,
        rollNumber: def.roll,
        fullName: def.name,
        programmeType: def.prog,
        programmeBranch: 'CSE',
        latestCgpa: '7.50',
        latestSemesterNumber: 6,
        hasActiveBacklog: false,
        registerRevisionAtSubmit: 1,
        bonafideStatusAtSubmit: 'VERIFIED',
        registrationStatusAtSubmit: 'VERIFIED_ACTIVE',
        personalEmail: def.email,
        contactNumber: '+919810000001',
        permanentAddressProvided: false,
        submittedResumeUrl: 'https://demo.invalid/resumes/t43-frozen.pdf',
        reviewAcknowledged: true,
        reviewAcknowledgedAt: '2026-10-01T10:00:00.000Z',
      };

      await migDb.db
        .insert(seasonMemberships)
        .values({
          seasonId,
          userId: u!.id,
          rollNumber: def.roll,
          programmeType: def.prog,
          programmeBranch: 'CSE',
          registrationStatus: 'VERIFIED_ACTIVE',
          registeredAt: new Date('2026-10-01T10:00:00.000Z'),
          registrationConfirmedAt: new Date('2026-10-01T10:00:00.000Z'),
          registrationReceiptCode: `REG-T43-${def.roll}`,
          registrationReceiptSnapshot: frozenSnap,
        })
        .onConflictDoNothing();

      const [mem] = await migDb.db
        .select()
        .from(seasonMemberships)
        .where(and(eq(seasonMemberships.seasonId, seasonId), eq(seasonMemberships.userId, u!.id)));

      await migDb.db
        .insert(studentProfiles)
        .values({
          seasonMembershipId: mem!.id,
          hasActiveBacklog: false,
          tenthPassingYear: 2020,
          tenthScore: '90.00',
          tenthScoreScale: 'PERCENTAGE',
          bonafideStatus: 'VERIFIED',
          bonafideVerifiedByUserId: admId,
          bonafideVerifiedAt: new Date('2026-10-01T09:00:00.000Z'),
          registerRevision: 1,
        })
        .onConflictDoNothing({ target: studentProfiles.seasonMembershipId });

      await migDb.db
        .insert(academicSemesterRecords)
        .values({
          seasonMembershipId: mem!.id,
          programmeType: def.prog,
          semesterNumber: 6,
          cgpaValue: '7.50',
          registerRevision: 1,
          isLatest: true,
          verifiedByUserId: admId,
          verifiedAt: new Date('2026-10-01T09:00:00.000Z'),
        })
        .onConflictDoNothing();

      if (def.code === 'USR-T43-STU') {
        stuId = u!.id;
        stuMemId = mem!.id;
      } else if (def.code === 'USR-T43-RACE') {
        raceStuMemId = mem!.id;
      } else {
        selfAdminId = u!.id;
        selfAdminMemId = mem!.id;
      }
    }

    // Seed one read-only verified offer for USR-T43-STU (separate CTC & stipend units)
    await migDb.db
      .insert(verifiedOffers)
      .values({
        offerCode: 'OFR-T43-01',
        seasonId,
        seasonMembershipId: stuMemId,
        companyName: 'Aster Labs',
        jobType: 'INTERNSHIP_PLUS_FTE',
        isPrefinalPpo: false,
        offerOrigin: 'ON_CAMPUS_CURRENT_SEASON',
        annualCtcInr: '1250000.00',
        monthlyStipendInr: '30000.00',
        verificationStatus: 'RECONCILED_ACKNOWLEDGED',
        evidenceRef: 'EV-T43-01',
        verifiedByUserId: admId,
        verifiedAt: new Date('2026-10-05T10:00:00.000Z'),
        writebackIdempotencyKey: 'WB-OFR-T43-01',
      })
      .onConflictDoNothing({ target: verifiedOffers.offerCode });
  });

  afterAll(async () => {
    await app?.close();
    await appDb?.pool.end();
    await migDb?.pool.end();
  });

  it('enforces auth, Q02 conservative reviewer restriction, cross-season, no-store headers, and field validation', async () => {
    expect((await app.inject({ method: 'GET', url: `/api/records/seasons/${seasonId}/me` })).statusCode).toBe(401);

    const stu = await loginAs('USR-T43-STU', 'STUDENT');
    const coord = await loginAs('USR-C02', 'COORDINATOR');

    // Coordinator denied review queue pending Q02 delegation confirmation
    expect(
      (await app.inject({ method: 'GET', url: '/api/records/review/corrections', headers: { cookie: coord.cookie } }))
        .statusCode,
    ).toBe(403);

    // Student denied review queue
    expect(
      (await app.inject({ method: 'GET', url: '/api/records/review/corrections', headers: { cookie: stu.cookie } }))
        .statusCode,
    ).toBe(403);

    // Cross-season denied
    expect(
      (await app.inject({ method: 'GET', url: `/api/records/seasons/${seasonOtherId}/me`, headers: { cookie: stu.cookie } }))
        .statusCode,
    ).toBe(403);

    // Own record view returns strict no-store headers, verified offer, and ZERO PlaceD policy fields
    const own = await app.inject({
      method: 'GET',
      url: `/api/records/seasons/${seasonId}/me`,
      headers: { cookie: stu.cookie },
    });
    expect(own.statusCode).toBe(200);
    expect(String(own.headers['cache-control'])).toMatch(/no-store/i);
    expect(String(own.headers['vary'])).toMatch(/cookie/i);
    expect(own.body).toContain('OFR-T43-01');
    expect(own.body).not.toContain('legacyMinEligibleCtcRaw');

    // Reject invalid values: B.Tech ug_cgpa, CGPA > 10, unsafe evidence URL, unchanged value
    for (const bad of [
      { idempotencyKey: 'corr_bad_ug_00000001', fieldName: 'ug_cgpa', scoreScale: 'CGPA_10', proposedValue: '8.00', reason: 'Testing invalid BTech ug cgpa.', evidenceRef: null },
      { idempotencyKey: 'corr_bad_cgpa_000001', fieldName: 'semester_cgpa', semesterNumber: 6, proposedValue: '10.50', reason: 'Testing out of bounds cgpa.', evidenceRef: null },
      { idempotencyKey: 'corr_bad_url_0000001', fieldName: 'semester_cgpa', semesterNumber: 6, proposedValue: '8.20', reason: 'Testing javascript url block.', evidenceRef: 'javascript:alert(1)' },
      { idempotencyKey: 'corr_no_change_00001', fieldName: 'semester_cgpa', semesterNumber: 6, proposedValue: '7.50', reason: 'Same value as current recorded.', evidenceRef: null },
    ]) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/records/seasons/${seasonId}/corrections`,
        headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
        payload: bad,
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it('separates approval from authoritative sync, preserves history & receipts, enforces idempotency/duplicates/ack safety, and locks DB triggers', async () => {
    const stu = await loginAs('USR-T43-STU', 'STUDENT');
    const adm = await loginAs('USR-ADM01', 'ADMIN');

    const payload = {
      idempotencyKey: 'corr_t43_stu_sem6_0001',
      fieldName: 'semester_cgpa',
      semesterNumber: 6,
      scoreScale: null,
      proposedValue: '8.25',
      reason: 'Re-evaluation updated Semester 6 cumulative GPA.',
      evidenceRef: 'EXAM-2026-S06-109',
    };

    const submit = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload,
    });
    expect(submit.statusCode).toBe(200);
    const created = submit.json<{ item: { id: string; status: string; currentValueSnapshot: string }; idempotentReplay: boolean }>();
    expect(created.idempotentReplay).toBe(false);
    expect(created.item.status).toBe('SUBMITTED');
    expect(created.item.currentValueSnapshot).toBe('7.50');

    // Idempotent replay
    const replay = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload,
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json<{ idempotentReplay: boolean }>().idempotentReplay).toBe(true);

    // Same key, different payload -> 409 IDEMPOTENCY_CONFLICT
    const idemConflict = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: { ...payload, proposedValue: '8.40' },
    });
    expect(idemConflict.statusCode).toBe(409);
    expect(idemConflict.json()).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });

    // Duplicate open request with new key -> 409 DUPLICATE_OPEN_REQUEST
    const dupOpen = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: { ...payload, idempotencyKey: 'corr_t43_stu_sem6_0002' },
    });
    expect(dupOpen.statusCode).toBe(409);
    expect(dupOpen.json()).toMatchObject({ code: 'DUPLICATE_OPEN_REQUEST' });

    // Authoritative record MUST remain 7.50 before approval/sync
    const [preSem] = await migDb.db
      .select()
      .from(academicSemesterRecords)
      .where(and(eq(academicSemesterRecords.seasonMembershipId, stuMemId), eq(academicSemesterRecords.isLatest, true)));
    expect(preSem?.cgpaValue).toBe('7.50');

    // Admin APPROVES -> APPROVED_PENDING_REGISTER_SYNC (live CGPA STILL 7.50!)
    const approved = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${created.item.id}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        expectedRegisterRevision: 1,
        expectedLiveScoreScale: 'CGPA_10',
        reviewReason: 'Verified against official revised grade sheet reference.',
      },
    });
    expect(approved.statusCode).toBe(200);
    const appItem = approved.json<{ status: string; version: number; writebackIdempotencyKey: string; writebackStatus: string }>();
    expect(appItem.status).toBe('APPROVED_PENDING_REGISTER_SYNC');
    expect(appItem.writebackStatus).toBe('PENDING_WRITEBACK');

    const [postApproveSem] = await migDb.db
      .select()
      .from(academicSemesterRecords)
      .where(and(eq(academicSemesterRecords.seasonMembershipId, stuMemId), eq(academicSemesterRecords.isLatest, true)));
    expect(postApproveSem?.cgpaValue).toBe('7.50');

    // Stale/non-monotonic ack rev rejected (`1 <= 1`)
    const badRev = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${created.item.id}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: appItem.version,
        writebackIdempotencyKey: appItem.writebackIdempotencyKey,
        ackId: 'ACK-REG-2026-01',
        acknowledgedRegisterRev: 1,
      },
    });
    expect(badRev.statusCode).toBe(409);
    expect(badRev.json()).toMatchObject({ code: 'STALE_REGISTER_REVISION' });

    // Wrong writeback key rejected
    const badKey = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${created.item.id}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: appItem.version,
        writebackIdempotencyKey: 'WB-WRONG-KEY',
        ackId: 'ACK-REG-2026-01',
        acknowledgedRegisterRev: 2,
      },
    });
    expect(badKey.statusCode).toBe(409);
    expect(badKey.json()).toMatchObject({ code: 'WRITEBACK_KEY_MISMATCH' });

    // Valid monotonic acknowledgement reconciles & inserts NEW semester history row (preserving 7.50!)
    const ackRes = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${created.item.id}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: appItem.version,
        writebackIdempotencyKey: appItem.writebackIdempotencyKey,
        ackId: 'ACK-REG-2026-01',
        acknowledgedRegisterRev: 2,
      },
    });
    expect(ackRes.statusCode).toBe(200);
    expect(ackRes.json<{ item: { status: string; writebackStatus: string }; idempotentReplay: boolean }>()).toMatchObject({
      idempotentReplay: false,
      item: { status: 'RECONCILED_WITH_REGISTER', writebackStatus: 'RECONCILED_ACKNOWLEDGED' },
    });

    // Idempotent ack replay
    const ackReplay = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${created.item.id}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: appItem.version,
        writebackIdempotencyKey: appItem.writebackIdempotencyKey,
        ackId: 'ACK-REG-2026-01',
        acknowledgedRegisterRev: 2,
      },
    });
    expect(ackReplay.statusCode).toBe(200);
    expect(ackReplay.json<{ idempotentReplay: boolean }>().idempotentReplay).toBe(true);

    // Check semester history preserved BOTH 7.50 (isLatest=false) and 8.25 (isLatest=true)
    const allSems = await migDb.db
      .select()
      .from(academicSemesterRecords)
      .where(eq(academicSemesterRecords.seasonMembershipId, stuMemId));
    expect(allSems).toHaveLength(2);
    expect(allSems.find((s) => s.cgpaValue === '7.50')?.isLatest).toBe(false);
    expect(allSems.find((s) => s.cgpaValue === '8.25')?.isLatest).toBe(true);

    // Immutable registration_receipt_snapshot MUST STILL SHOW 7.50!
    const [memCheck] = await migDb.db.select().from(seasonMemberships).where(eq(seasonMemberships.id, stuMemId));
    expect((memCheck?.registrationReceiptSnapshot as { latestCgpa: string }).latestCgpa).toBe('7.50');

    // Audit metadata redacted (zero raw email/phone/proposed value/evidence ref)
    const [aud] = await migDb.db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.entityId, created.item.id), eq(auditEvents.action, 'ACADEMIC_CORRECTION_REQUESTED')));
    expect(JSON.stringify(aud?.metadataRedacted ?? {})).not.toContain('EXAM-2026-S06-109');
    expect(JSON.stringify(aud?.metadataRedacted ?? {})).not.toContain('8.25');

    // Writeback persisted with matching ack
    const [wbRow] = await migDb.db
      .select()
      .from(writebackRecords)
      .where(eq(writebackRecords.writebackIdempotencyKey, appItem.writebackIdempotencyKey));
    expect(wbRow?.status).toBe('RECONCILED_ACKNOWLEDGED');

    // Direct DB immutability trigger blocks DELETE, provenance edit, and status revert
    await expect(
      migDb.pool.query(`DELETE FROM app.academic_correction_requests WHERE id = $1`, [created.item.id]),
    ).rejects.toMatchObject({ code: '55000' });
    await expect(
      migDb.pool.query(`UPDATE app.academic_correction_requests SET status = 'SUBMITTED' WHERE id = $1`, [created.item.id]),
    ).rejects.toMatchObject({ code: '55000' });
    await expect(
      migDb.pool.query(`UPDATE app.academic_correction_requests SET proposed_value = '9.99' WHERE id = $1`, [created.item.id]),
    ).rejects.toMatchObject({ code: '55000' });
    expect(stuId).toBeTruthy();
  });

  it('blocks self-approval, handles concurrent review races [200, 409], and detects stale source revisions', async () => {
    const selfStu = await loginAs('USR-T43-SELFADM', 'STUDENT');
    const selfAdm = await loginAs('USR-T43-SELFADM', 'ADMIN');
    const otherAdm = await loginAs('USR-ADM01', 'ADMIN');
    const raceStu = await loginAs('USR-T43-RACE', 'STUDENT');

    // Self-approval blocked both in API (403 SELF_ACTION_FORBIDDEN) and DB trigger (42501)
    const selfReq = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: selfStu.cookie, [CSRF_HEADER_NAME]: selfStu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_t43_self_00000001',
        fieldName: 'semester_cgpa',
        semesterNumber: 6,
        proposedValue: '9.10',
        reason: 'Self review prohibition verification fixture.',
        evidenceRef: null,
      },
    });
    expect(selfReq.statusCode).toBe(200);
    const selfReqId = selfReq.json<{ item: { id: string } }>().item.id;

    const selfAttempt = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${selfReqId}/decision`,
      headers: { cookie: selfAdm.cookie, [CSRF_HEADER_NAME]: selfAdm.csrf, origin: WEB_ORIGIN },
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        expectedRegisterRevision: 1,
        expectedLiveScoreScale: 'CGPA_10',
        reviewReason: 'Attempted self approval must fail closed.',
      },
    });
    expect(selfAttempt.statusCode).toBe(403);
    expect(selfAttempt.json()).toMatchObject({ code: 'SELF_ACTION_FORBIDDEN' });

    await expect(
      migDb.pool.query(
        `UPDATE app.academic_correction_requests
         SET status = 'APPROVED_PENDING_REGISTER_SYNC',
             reviewed_by_user_id = $1,
             review_reason = 'Bypass attempt',
             reviewed_at = clock_timestamp()
         WHERE id = $2`,
        [selfAdminId, selfReqId],
      ),
    ).rejects.toMatchObject({ code: '42501' }); // guard_academic_correction_request() trigger fires before CHECK constraint
    expect(selfAdminMemId).toBeTruthy();

    // Concurrent review race on raceStu request -> exactly [200, 409]
    const raceReq = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: raceStu.cookie, [CSRF_HEADER_NAME]: raceStu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_t43_race_00000001',
        fieldName: 'semester_cgpa',
        semesterNumber: 6,
        proposedValue: '8.10',
        reason: 'Concurrent reviewer decision race fixture.',
        evidenceRef: null,
      },
    });
    const raceReqId = raceReq.json<{ item: { id: string } }>().item.id;

    // Bump student's authoritative register_revision -> stale source check triggers!
    await migDb.db
      .update(studentProfiles)
      .set({ registerRevision: 2, updatedAt: sql`clock_timestamp()` })
      .where(eq(studentProfiles.seasonMembershipId, raceStuMemId));

    const staleBlock = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${raceReqId}/decision`,
      headers: { cookie: otherAdm.cookie, [CSRF_HEADER_NAME]: otherAdm.csrf, origin: WEB_ORIGIN },
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        expectedRegisterRevision: 2,
        expectedLiveScoreScale: 'CGPA_10',
        reviewReason: 'Approving without acknowledging stale source rev.',
      },
    });
    expect(staleBlock.statusCode).toBe(409);
    expect(staleBlock.json()).toMatchObject({ code: 'STALE_SOURCE_REVISION' });

    const [rA, rB] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/records/review/corrections/${raceReqId}/decision`,
        headers: { cookie: otherAdm.cookie, [CSRF_HEADER_NAME]: otherAdm.csrf, origin: WEB_ORIGIN },
        payload: {
          decision: 'APPROVE',
          expectedVersion: 1,
          expectedRegisterRevision: 2,
          expectedLiveScoreScale: 'CGPA_10',
          reviewReason: 'Reviewed latest value and confirming approve.',
          acknowledgeStaleSource: true,
        },
      }),
      app.inject({
        method: 'POST',
        url: `/api/records/review/corrections/${raceReqId}/decision`,
        headers: { cookie: selfAdm.cookie, [CSRF_HEADER_NAME]: selfAdm.csrf, origin: WEB_ORIGIN },
        payload: {
          decision: 'REJECT',
          expectedVersion: 1,
          reviewReason: 'Competing reviewer rejection decision test.',
        },
      }),
    ]);
    const sorted = [rA.statusCode, rB.statusCode].sort((a, b) => a - b);
    expect(sorted).toEqual([200, 409]);

    const [afterRace] = await migDb.db
      .select()
      .from(academicCorrectionRequests)
      .where(eq(academicCorrectionRequests.id, raceReqId));
    expect(['APPROVED_PENDING_REGISTER_SYNC', 'REJECTED']).toContain(afterRace?.status);
  });

  it('blocks overlapping requests awaiting register confirmation, blocks out-of-order acks even with matching key & higher rev, and preserves latest CGPA for earlier-semester & non-semester corrections', async () => {
    const stu = await loginAs('USR-T43-STU', 'STUDENT');
    const adm = await loginAs('USR-ADM01', 'ADMIN');

    // Seed an earlier verified Semester 4 row (Rev 1, isLatest=false) alongside existing Sem 6 (8.25, Rev 2, isLatest=true)
    await migDb.db
      .insert(academicSemesterRecords)
      .values({
        seasonMembershipId: stuMemId,
        programmeType: 'B_TECH',
        semesterNumber: 4,
        cgpaValue: '7.80',
        registerRevision: 1,
        isLatest: false,
        verifiedByUserId: admId,
        verifiedAt: new Date('2026-05-10T09:00:00.000Z'),
      })
      .onConflictDoNothing();

    // 1. Submit earlier-semester correction (Sem 4: 7.80 -> 8.05) while Sem 6 (8.25) is Rev 2
    const sem4ReqRes = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_t43_stu_sem4_0001',
        fieldName: 'semester_cgpa',
        semesterNumber: 4,
        scoreScale: null,
        proposedValue: '8.05',
        reason: 'Earlier semester re-evaluation confirmed by exam cell.',
        evidenceRef: 'EXAM-2026-S04-202',
      },
    });
    expect(sem4ReqRes.statusCode).toBe(200);
    const sem4ReqId = sem4ReqRes.json<{ item: { id: string } }>().item.id;

    // Approve Sem 4 -> APPROVED_PENDING_REGISTER_SYNC (expectedRegisterRev = 2)
    const sem4AppRes = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${sem4ReqId}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        expectedRegisterRevision: 2,
        expectedLiveScoreScale: 'CGPA_10',
        reviewReason: 'Verified Semester 4 revision sheet.',
      },
    });
    expect(sem4AppRes.statusCode).toBe(200);
    const sem4App = sem4AppRes.json<{ version: number; writebackIdempotencyKey: string }>();

    // B.1: Overlapping request for SAME field & SAME semester (Sem 4) MUST be rejected while awaiting register update!
    const overlapSameSem = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_t43_stu_sem4_0002',
        fieldName: 'semester_cgpa',
        semesterNumber: 4,
        scoreScale: null,
        proposedValue: '8.12',
        reason: 'Attempted overlapping Semester 4 request while pending sync.',
        evidenceRef: null,
      },
    });
    expect(overlapSameSem.statusCode).toBe(409);
    expect(overlapSameSem.json()).toMatchObject({ code: 'DUPLICATE_OPEN_REQUEST' });

    // Confirm Sem 4 at Rev 3 -> Sem 6 (8.25) MUST remain isLatest=true!
    const sem4AckRes = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${sem4ReqId}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: sem4App.version,
        writebackIdempotencyKey: sem4App.writebackIdempotencyKey,
        ackId: 'REG-CONF-S4-003',
        acknowledgedRegisterRev: 3,
      },
    });
    expect(sem4AckRes.statusCode).toBe(200);

    const semRowsAfter = await migDb.db
      .select()
      .from(academicSemesterRecords)
      .where(eq(academicSemesterRecords.seasonMembershipId, stuMemId));
    expect(semRowsAfter.find((r) => r.semesterNumber === 6 && r.cgpaValue === '8.25')?.isLatest).toBe(true);
    expect(semRowsAfter.find((r) => r.semesterNumber === 4 && r.cgpaValue === '7.80')?.isLatest).toBe(false);
    expect(semRowsAfter.find((r) => r.semesterNumber === 4 && r.cgpaValue === '8.05')?.isLatest).toBe(false);
    expect(semRowsAfter.find((r) => r.semesterNumber === 4 && r.cgpaValue === '8.05')?.registerRevision).toBe(3);

    // 2. Non-semester correction (`tenth_score` with scale switch PERCENTAGE -> CGPA_10)
    const tenthRes = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_t43_stu_10th_0001',
        fieldName: 'tenth_score',
        semesterNumber: null,
        scoreScale: 'CGPA_10',
        proposedValue: '9.40',
        reason: 'Board issued original 10-point CGPA instead of percentage.',
        evidenceRef: 'BOARD-CERT-10-009',
      },
    });
    expect(tenthRes.statusCode).toBe(200);
    const tenthId = tenthRes.json<{ item: { id: string } }>().item.id;

    const tenthApp = (
      await app.inject({
        method: 'POST',
        url: `/api/records/review/corrections/${tenthId}/decision`,
        headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
        payload: {
          decision: 'APPROVE',
          expectedVersion: 1,
          expectedRegisterRevision: 3,
          expectedLiveScoreScale: 'PERCENTAGE',
          reviewReason: 'Confirmed 10-point scale from certificate.',
        },
      })
    ).json<{ version: number; writebackIdempotencyKey: string }>();

    const tenthAck = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${tenthId}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: tenthApp.version,
        writebackIdempotencyKey: tenthApp.writebackIdempotencyKey,
        ackId: 'REG-CONF-10TH-004',
        acknowledgedRegisterRev: 4,
      },
    });
    expect(tenthAck.statusCode).toBe(200);

    const [profileAfter10th] = await migDb.db
      .select()
      .from(studentProfiles)
      .where(eq(studentProfiles.seasonMembershipId, stuMemId));
    expect(profileAfter10th?.tenthScore).toBe('9.40');
    expect(profileAfter10th?.tenthScoreScale).toBe('CGPA_10');
    expect(profileAfter10th?.registerRevision).toBe(4);

    // 3. B.2: Out-of-order / post-approval revision drift MUST be blocked even with matching key & higher rev!
    const phoneRes = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_t43_stu_phone_0001',
        fieldName: 'contact_number',
        semesterNumber: null,
        scoreScale: null,
        proposedValue: '+919999888877',
        reason: 'Updated active mobile phone number.',
        evidenceRef: null,
      },
    });
    expect(phoneRes.statusCode).toBe(200);
    const phoneId = phoneRes.json<{ item: { id: string } }>().item.id;

    const phoneApp = (
      await app.inject({
        method: 'POST',
        url: `/api/records/review/corrections/${phoneId}/decision`,
        headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
        payload: {
          decision: 'APPROVE',
          expectedVersion: 1,
          expectedRegisterRevision: 4,
          expectedContactRevision: 0,
          reviewReason: 'Verified contact number update.',
        },
      })
    ).json<{ version: number; writebackIdempotencyKey: string }>();

    // Simulate external authoritative register advancing from Rev 4 -> Rev 5 AFTER approval!
    await migDb.db
      .update(studentProfiles)
      .set({
        registerRevision: 5,
        contactNumber: '+919888877777',
        updatedAt: sql`clock_timestamp()`,
      })
      .where(eq(studentProfiles.seasonMembershipId, stuMemId));

    // Attempt to ack with MATCHING key & HIGHER revision (6 > 5) -> MUST FAIL CLOSED with 409 REGISTER_STATE_CHANGED!
    const outOfOrderAck = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${phoneId}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: phoneApp.version,
        writebackIdempotencyKey: phoneApp.writebackIdempotencyKey,
        ackId: 'REG-CONF-PHONE-006',
        acknowledgedRegisterRev: 6,
      },
    });
    expect(outOfOrderAck.statusCode).toBe(409);
    expect(outOfOrderAck.json()).toMatchObject({ code: 'REGISTER_STATE_CHANGED' });

    // Confirm Rev 5 authoritative contact number was NOT overwritten!
    const [profileAfterBlocked] = await migDb.db
      .select()
      .from(studentProfiles)
      .where(eq(studentProfiles.seasonMembershipId, stuMemId));
    expect(profileAfterBlocked?.contactNumber).toBe('+919888877777');
    expect(profileAfterBlocked?.registerRevision).toBe(5);

    // 4. Semester-level out-of-order guard even when student_profiles.register_revision matches expectedRegisterRev
    const sem6DriftRes = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_t43_stu_sem6_drift',
        fieldName: 'semester_cgpa',
        semesterNumber: 6,
        scoreScale: null,
        proposedValue: '8.55',
        reason: 'Semester 6 drift guard test correction.',
        evidenceRef: null,
      },
    });
    const sem6DriftId = sem6DriftRes.json<{ item: { id: string } }>().item.id;
    const sem6DriftApp = (
      await app.inject({
        method: 'POST',
        url: `/api/records/review/corrections/${sem6DriftId}/decision`,
        headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
        payload: {
          decision: 'APPROVE',
          expectedVersion: 1,
          expectedRegisterRevision: 5,
          expectedLiveScoreScale: 'CGPA_10',
          reviewReason: 'Approved for semester drift guard check.',
        },
      })
    ).json<{ version: number; writebackIdempotencyKey: string }>();

    // Advance ONLY academic_semester_records (Rev 6) while student_profiles remains at Rev 5
    await migDb.db
      .update(academicSemesterRecords)
      .set({ isLatest: false })
      .where(and(eq(academicSemesterRecords.seasonMembershipId, stuMemId), eq(academicSemesterRecords.isLatest, true)));
    await migDb.db.insert(academicSemesterRecords).values({
      seasonMembershipId: stuMemId,
      programmeType: 'B_TECH',
      semesterNumber: 6,
      cgpaValue: '8.90',
      registerRevision: 6,
      isLatest: true,
      verifiedByUserId: admId,
      verifiedAt: new Date(),
    });

    const semDriftAck = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${sem6DriftId}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: sem6DriftApp.version,
        writebackIdempotencyKey: sem6DriftApp.writebackIdempotencyKey,
        ackId: 'REG-CONF-DRIFT-007',
        acknowledgedRegisterRev: 7,
      },
    });
    expect(semDriftAck.statusCode).toBe(409);
    expect(semDriftAck.json()).toMatchObject({ code: 'STALE_REGISTER_REVISION' });

    const [latestSemStillIntact] = await migDb.db
      .select()
      .from(academicSemesterRecords)
      .where(and(eq(academicSemesterRecords.seasonMembershipId, stuMemId), eq(academicSemesterRecords.isLatest, true)));
    expect(latestSemStillIntact?.cgpaValue).toBe('8.90');

    // Immutable registration_receipt_snapshot still reflects original submission!
    const [memSnapshot] = await migDb.db.select().from(seasonMemberships).where(eq(seasonMemberships.id, stuMemId));
    expect((memSnapshot?.registrationReceiptSnapshot as { latestCgpa: string; contactNumber: string }).latestCgpa).toBe('7.50');
    expect((memSnapshot?.registrationReceiptSnapshot as { latestCgpa: string; contactNumber: string }).contactNumber).toBe('+919810000001');

    // 5. Blocked writeback status (`CONFLICT_REJECTED`) & payload mismatch fail closed with 409
    await migDb.db
      .update(writebackRecords)
      .set({ status: 'CONFLICT_REJECTED' })
      .where(eq(writebackRecords.writebackIdempotencyKey, phoneApp.writebackIdempotencyKey));
    const blockedStatusAck = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${phoneId}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: phoneApp.version,
        writebackIdempotencyKey: phoneApp.writebackIdempotencyKey,
        ackId: 'REG-CONF-BLOCKED-008',
        acknowledgedRegisterRev: 8,
      },
    });
    expect(blockedStatusAck.statusCode).toBe(409);
    expect(blockedStatusAck.json()).toMatchObject({ code: 'INVALID_WRITEBACK_STATUS' });

    await migDb.db
      .update(writebackRecords)
      .set({
        status: 'PENDING_WRITEBACK',
        payloadDelta: {
          field_name: 'contact_number',
          semester_number: null,
          score_scale: null,
          proposed_value: '+910000000000',
        },
      })
      .where(eq(writebackRecords.writebackIdempotencyKey, sem6DriftApp.writebackIdempotencyKey));
    const mismatchPayloadAck = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${sem6DriftId}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: sem6DriftApp.version,
        writebackIdempotencyKey: sem6DriftApp.writebackIdempotencyKey,
        ackId: 'REG-CONF-MISMATCH-009',
        acknowledgedRegisterRev: 9,
      },
    });
    expect(mismatchPayloadAck.statusCode).toBe(409);
    expect(mismatchPayloadAck.json()).toMatchObject({ code: 'WRITEBACK_PAYLOAD_MISMATCH' });
  });

  it('recovers stale approved corrections via audited close/reissue & enforces self-supersede ban (PM-08)', async () => {
    const [admRow] = await migDb.db.select().from(users).where(eq(users.canonicalCode, 'USR-ADM01'));
    await migDb.db.insert(users).values({
      canonicalCode: 'USR-T43-PM08',
      fullName: 'PM08 Recovery Student',
      institutionalEmail: 'pm08@demo.invalid',
      isSyntheticDemo: true,
      status: 'ACTIVE',
    }).onConflictDoNothing({ target: users.canonicalCode });
    const [u] = await migDb.db.select().from(users).where(eq(users.canonicalCode, 'USR-T43-PM08'));
    await migDb.db.insert(externalIdentities).values({
      userId: u!.id,
      idpIssuer: 'https://demo-idp.invalid',
      idpSubject: 'sso-pm08',
      hostedDomain: 'demo.invalid',
      emailVerified: true,
      boundByUserId: admRow!.id,
    }).onConflictDoNothing();
    await migDb.db.insert(userRoleAssignments).values({
      userId: u!.id,
      seasonId,
      role: 'STUDENT',
      canCreateDrives: false,
      assignedByUserId: admRow!.id,
    }).onConflictDoNothing();
    await migDb.db.insert(seasonMemberships).values({
      seasonId,
      userId: u!.id,
      rollNumber: '26PM08001',
      programmeType: 'B_TECH',
      programmeBranch: 'ECE',
      registrationStatus: 'VERIFIED_ACTIVE',
      registeredAt: new Date('2026-10-01T10:00:00.000Z'),
      registrationConfirmedAt: new Date('2026-10-01T10:00:00.000Z'),
      registrationReceiptCode: 'REG-PM08-001',
      registrationReceiptSnapshot: {
        snapshotVersion: 1,
        rollNumber: '26PM08001',
        fullName: 'PM08 Recovery Student',
        programmeType: 'B_TECH',
        programmeBranch: 'ECE',
        latestCgpa: '8.00',
        latestSemesterNumber: 6,
        hasActiveBacklog: false,
        registerRevisionAtSubmit: 1,
        bonafideStatusAtSubmit: 'VERIFIED',
        registrationStatusAtSubmit: 'VERIFIED_ACTIVE',
        personalEmail: 'pm08-orig@demo.invalid',
        contactNumber: '+919800000008',
        permanentAddressProvided: true,
        submittedResumeUrl: 'https://drive.google.com/file/d/DEMO_PM08/view',
        reviewAcknowledged: true,
        reviewAcknowledgedAt: '2026-10-01T10:00:00.000Z',
      },
    }).onConflictDoNothing();
    const [m] = await migDb.db.select().from(seasonMemberships).where(and(eq(seasonMemberships.seasonId, seasonId), eq(seasonMemberships.userId, u!.id)));
    await migDb.db.insert(studentProfiles).values({
      seasonMembershipId: m!.id,
      tenthScore: '85.00',
      tenthScoreScale: 'PERCENTAGE',
      twelfthScore: '88.00',
      twelfthScoreScale: 'PERCENTAGE',
      hasActiveBacklog: false,
      bonafideStatus: 'VERIFIED',
      bonafideVerifiedByUserId: admRow!.id,
      bonafideVerifiedAt: new Date('2026-10-01T09:00:00.000Z'),
      registerRevision: 1,
      contactRevision: 0,
    }).onConflictDoNothing({ target: studentProfiles.seasonMembershipId });

    const stu = await loginAs('USR-T43-PM08', 'STUDENT');
    const adm = await loginAs('USR-ADM01', 'ADMIN');

    // 1. Submit and approve two distinct corrections at register rev 1
    const c1Sub = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_pm08_tenth_000001',
        fieldName: 'tenth_score',
        scoreScale: 'PERCENTAGE',
        proposedValue: '91.50',
        reason: 'Official CBSE correction for Class 10th.',
        evidenceRef: 'CBSE-10-PM08',
      },
    });
    const c2Sub = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_pm08_twelfth_0001',
        fieldName: 'twelfth_score',
        scoreScale: 'PERCENTAGE',
        proposedValue: '92.00',
        reason: 'Official CBSE correction for Class 12th.',
        evidenceRef: 'CBSE-12-PM08',
      },
    });
    expect(c1Sub.statusCode).toBe(200);
    expect(c2Sub.statusCode).toBe(200);
    const c1Id = c1Sub.json<{ item: { id: string } }>().item.id;
    const c2Id = c2Sub.json<{ item: { id: string } }>().item.id;

    const c1App = (await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${c1Id}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: { decision: 'APPROVE', expectedVersion: 1, expectedRegisterRevision: 1, expectedLiveScoreScale: 'PERCENTAGE', reviewReason: 'Verified Class 10th official certificate.' },
    })).json<{ version: number; writebackIdempotencyKey: string }>();
    const c2App = (await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${c2Id}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: { decision: 'APPROVE', expectedVersion: 1, expectedRegisterRevision: 1, expectedLiveScoreScale: 'PERCENTAGE', reviewReason: 'Verified Class 12th official certificate.' },
    })).json<{ version: number; writebackIdempotencyKey: string }>();

    // 2. Confirm first correction -> moves register rev 1 -> 2
    const c1Ack = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${c1Id}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: c1App.version,
        writebackIdempotencyKey: c1App.writebackIdempotencyKey,
        ackId: 'REG-PM08-ACK-01',
        acknowledgedRegisterRev: 2,
      },
    });
    expect(c1Ack.statusCode).toBe(200);

    // 3. Second ack MUST fail safely as REGISTER_STATE_CHANGED
    const c2AckStale = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${c2Id}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: c2App.version,
        writebackIdempotencyKey: c2App.writebackIdempotencyKey,
        ackId: 'REG-PM08-ACK-02',
        acknowledgedRegisterRev: 3,
      },
    });
    expect(c2AckStale.statusCode).toBe(409);
    expect(c2AckStale.json()).toMatchObject({ code: 'REGISTER_STATE_CHANGED' });

    // Confirm queue surfaces isWritebackStale=true on c2!
    const q = (await app.inject({
      method: 'GET',
      url: `/api/records/review/corrections?seasonId=${seasonId}`,
      headers: { cookie: adm.cookie },
    })).json<Array<{ id: string; isWritebackStale: boolean }>>();
    expect(q.find((x) => x.id === c2Id)?.isWritebackStale).toBe(true);

    // 4. Supported recovery: REISSUE_PENDING_APPROVAL (no direct DB edit!)
    const reissueRes = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${c2Id}/resolve-stale`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: c2App.version,
        action: 'REISSUE_PENDING_APPROVAL',
        resolutionReason: 'Class 10th confirmation advanced register to rev 2; reissuing for fresh review.',
        confirmReviewedFreshValues: true,
      },
    });
    expect(reissueRes.statusCode).toBe(200);
    const reissued = reissueRes.json<{
      closedItem: { status: string; reviewReason: string; writebackStatus: string };
      replacementItem: { id: string; status: string; sourceRegisterRevision: number; version: number };
    }>();
    expect(reissued.closedItem.status).toBe('SUPERSEDED_STALE');
    expect(reissued.closedItem.writebackStatus).toBe('CONFLICT_REJECTED');
    expect(reissued.closedItem.reviewReason).toContain('Class 12th');
    expect(reissued.replacementItem.status).toBe('SUBMITTED');
    expect(reissued.replacementItem.sourceRegisterRevision).toBe(2);

    // Old superseded ack rejected & DB trigger blocks tampering with SUPERSEDED_STALE row
    const oldAckRetry = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${c2Id}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: c2App.version,
        writebackIdempotencyKey: c2App.writebackIdempotencyKey,
        ackId: 'REG-PM08-ACK-OLD',
        acknowledgedRegisterRev: 3,
      },
    });
    expect(oldAckRetry.statusCode).toBe(409);
    await expect(
      migDb.pool.query(`UPDATE app.academic_correction_requests SET superseded_reason = 'Tamper' WHERE id = $1`, [c2Id]),
    ).rejects.toMatchObject({ code: '55000' });

    // 5. Independent re-review + confirm replacement at rev 3 (no direct DB edit!)
    const repApp = (await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${reissued.replacementItem.id}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: { decision: 'APPROVE', expectedVersion: reissued.replacementItem.version, expectedRegisterRevision: 2, expectedLiveScoreScale: 'PERCENTAGE', reviewReason: 'Re-verified against rev 2 official record.' },
    })).json<{ version: number; writebackIdempotencyKey: string }>();
    const repAck = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${reissued.replacementItem.id}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: repApp.version,
        writebackIdempotencyKey: repApp.writebackIdempotencyKey,
        ackId: 'REG-PM08-ACK-03',
        acknowledgedRegisterRev: 3,
      },
    });
    expect(repAck.statusCode).toBe(200);

    // 6. External drift + CLOSE_STALE releases active-field index so student can submit fresh request
    const b1Sub = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_pm08_backlog_0001',
        fieldName: 'has_active_backlog',
        semesterNumber: null,
        scoreScale: null,
        proposedValue: 'true',
        reason: 'External register update needed after grade update.',
        evidenceRef: null,
      },
    });
    const b1Id = b1Sub.json<{ item: { id: string } }>().item.id;
    const b1App = (await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${b1Id}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: { decision: 'APPROVE', expectedVersion: 1, expectedRegisterRevision: 3, reviewReason: 'Approved pending external sync.' },
    })).json<{ version: number }>();
    // Simulate external drift rev 3 -> 4
    await migDb.db.update(studentProfiles).set({ registerRevision: 4 }).where(eq(studentProfiles.seasonMembershipId, m!.id));
    const closeRes = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${b1Id}/resolve-stale`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: b1App.version,
        action: 'CLOSE_STALE',
        resolutionReason: 'Closed after external register moved to rev 4.',
        confirmReviewedFreshValues: true,
      },
    });
    expect(closeRes.statusCode).toBe(200);
    // Replacement submission succeeds (lock released!)
    const b2Sub = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_pm08_backlog_0002',
        fieldName: 'has_active_backlog',
        semesterNumber: null,
        scoreScale: null,
        proposedValue: 'true',
        reason: 'Fresh replacement after external register rev 4.',
        evidenceRef: null,
      },
    });
    expect(b2Sub.statusCode).toBe(200);

    // 7. DB trigger rejects self-supersede (42501)
    await expect(
      migDb.pool.query(
        `UPDATE app.academic_correction_requests SET superseded_by_user_id = $1, superseded_reason = 'Self', superseded_at = clock_timestamp() WHERE id = $2`,
        [u!.id, b2Sub.json<{ item: { id: string } }>().item.id],
      ),
    ).rejects.toMatchObject({ code: '42501' });

    // 8. Registration receipt snapshot untouched
    const [snapMem] = await migDb.db.select().from(seasonMemberships).where(eq(seasonMemberships.id, m!.id));
    expect((snapMem?.registrationReceiptSnapshot as { personalEmail: string }).personalEmail).toBe('pm08-orig@demo.invalid');
  });

  it('tracks independent recorded/live/requested scales and detects cross-scale changes & legacy null scales (PM-09)', async () => {
    const [admRow] = await migDb.db.select().from(users).where(eq(users.canonicalCode, 'USR-ADM01'));
    await migDb.db.insert(users).values({
      canonicalCode: 'USR-T43-PM09',
      fullName: 'PM09 Scale Student',
      institutionalEmail: 'pm09@demo.invalid',
      isSyntheticDemo: true,
      status: 'ACTIVE',
    }).onConflictDoNothing({ target: users.canonicalCode });
    const [u] = await migDb.db.select().from(users).where(eq(users.canonicalCode, 'USR-T43-PM09'));
    await migDb.db.insert(externalIdentities).values({
      userId: u!.id,
      idpIssuer: 'https://demo-idp.invalid',
      idpSubject: 'sso-pm09',
      hostedDomain: 'demo.invalid',
      emailVerified: true,
      boundByUserId: admRow!.id,
    }).onConflictDoNothing();
    await migDb.db.insert(userRoleAssignments).values({
      userId: u!.id,
      seasonId,
      role: 'STUDENT',
      canCreateDrives: false,
      assignedByUserId: admRow!.id,
    }).onConflictDoNothing();
    await migDb.db.insert(seasonMemberships).values({
      seasonId,
      userId: u!.id,
      rollNumber: '26PM09001',
      programmeType: 'M_TECH',
      programmeBranch: 'ECE',
      registrationStatus: 'VERIFIED_ACTIVE',
      registeredAt: new Date('2026-10-01T10:00:00.000Z'),
      registrationConfirmedAt: new Date('2026-10-01T10:00:00.000Z'),
      registrationReceiptCode: 'REG-PM09-001',
      registrationReceiptSnapshot: {
        snapshotVersion: 1,
        rollNumber: '26PM09001',
        fullName: 'PM09 Scale Student',
        programmeType: 'M_TECH',
        programmeBranch: 'ECE',
        latestCgpa: '8.20',
        latestSemesterNumber: 2,
        hasActiveBacklog: false,
        registerRevisionAtSubmit: 1,
        bonafideStatusAtSubmit: 'VERIFIED',
        registrationStatusAtSubmit: 'VERIFIED_ACTIVE',
        personalEmail: 'pm09-orig@demo.invalid',
        contactNumber: '+919800000009',
        permanentAddressProvided: true,
        submittedResumeUrl: 'https://drive.google.com/file/d/DEMO_PM09/view',
        reviewAcknowledged: true,
        reviewAcknowledgedAt: '2026-10-01T10:00:00.000Z',
      },
    }).onConflictDoNothing();
    const [m] = await migDb.db.select().from(seasonMemberships).where(and(eq(seasonMemberships.seasonId, seasonId), eq(seasonMemberships.userId, u!.id)));
    await migDb.db.insert(studentProfiles).values({
      seasonMembershipId: m!.id,
      tenthScore: '85.00',
      tenthScoreScale: 'PERCENTAGE',
      ugCgpa: '3.50',
      ugScoreScale: 'CGPA_4',
      registerRevision: 1,
    }).onConflictDoNothing({ target: studentProfiles.seasonMembershipId });

    const stu = await loginAs('USR-T43-PM09', 'STUDENT');
    const adm = await loginAs('USR-ADM01', 'ADMIN');

    // Same value & same scale rejected
    const unchanged = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_pm09_same_000001',
        fieldName: 'tenth_score',
        semesterNumber: null,
        scoreScale: 'PERCENTAGE',
        proposedValue: '85.00',
        reason: 'Attempting identical percentage value and scale.',
        evidenceRef: null,
      },
    });
    expect(unchanged.statusCode).toBe(400);
    expect(unchanged.json()).toMatchObject({ code: 'NO_CHANGE_REQUESTED' });

    // 85.00% -> 8.50/10 accepted with independent scales
    const c10 = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_pm09_tenth_000001',
        fieldName: 'tenth_score',
        semesterNumber: null,
        scoreScale: 'CGPA_10',
        proposedValue: '8.50',
        reason: 'Updating reported Class 10th scale to 10-point CGPA.',
        evidenceRef: null,
      },
    });
    expect(c10.statusCode).toBe(200);
    expect(c10.json<{ item: { currentValueScaleSnapshot: string; scoreScale: string } }>().item).toMatchObject({
      currentValueScaleSnapshot: 'PERCENTAGE',
      scoreScale: 'CGPA_10',
    });

    // 3.50/4 -> 3.50/10 accepted (equal magnitude, different scale!)
    const cUg = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_pm09_ug_00000001',
        fieldName: 'ug_cgpa',
        semesterNumber: null,
        scoreScale: 'CGPA_10',
        proposedValue: '3.50',
        reason: 'Prior UG transcript scale correction from 4 to 10.',
        evidenceRef: null,
      },
    });
    expect(cUg.statusCode).toBe(200);
    const ugId = cUg.json<{ item: { id: string } }>().item.id;

    // Live scale change after request submission flags isStaleSource=true even without register rev bump
    await migDb.db.update(studentProfiles).set({ ugScoreScale: 'CGPA_10' }).where(eq(studentProfiles.seasonMembershipId, m!.id));
    const queue = (await app.inject({
      method: 'GET',
      url: `/api/records/review/corrections?seasonId=${seasonId}`,
      headers: { cookie: adm.cookie },
    })).json<Array<{ id: string; currentValueScaleSnapshot: string | null; currentLiveScoreScale: string | null; scoreScale: string | null; isStaleSource: boolean }>>();
    const qUg = queue.find((r) => r.id === ugId);
    expect(qUg).toMatchObject({
      currentValueScaleSnapshot: 'CGPA_4',
      currentLiveScoreScale: 'CGPA_10',
      scoreScale: 'CGPA_10',
      isStaleSource: true,
    });

    // Legacy row with NULL current_value_scale_snapshot MUST remain null (never inferred from scoreScale)
    const legacyHash = 'a'.repeat(64);
    const legacyInsert = await migDb.pool.query<{ id: string }>(
      `INSERT INTO app.academic_correction_requests (
         season_id, season_membership_id, requested_by_user_id, field_name,
         semester_number, score_scale, source_register_revision, current_value_snapshot,
         current_value_scale_snapshot, proposed_value, reason, idempotency_key,
         payload_sha256, status
       ) VALUES ($1, $2, $3, 'twelfth_score', NULL, 'CGPA_10', 1, '90.00', NULL, '9.00',
         'Legacy pre-0011 request without recorded historical scale.', 'corr_pm09_legacy_null_01',
         $4, 'SUBMITTED')
       RETURNING id`,
      [seasonId, m!.id, u!.id, legacyHash],
    );
    const legacyId = legacyInsert.rows[0]!.id;

    const admAfterLegacy = (await app.inject({
      method: 'GET',
      url: `/api/records/review/corrections?seasonId=${seasonId}`,
      headers: { cookie: adm.cookie },
    })).json<Array<{ id: string; currentValueScaleSnapshot: string | null; scoreScale: string | null }>>();
    const legacyAdm = admAfterLegacy.find((r) => r.id === legacyId);
    expect(legacyAdm).toMatchObject({
      currentValueScaleSnapshot: null,
      scoreScale: 'CGPA_10',
    });

    const stuAfterLegacy = (await app.inject({
      method: 'GET',
      url: `/api/records/seasons/${seasonId}/me`,
      headers: { cookie: stu.cookie },
    })).json<{ corrections: Array<{ id: string; currentValueScaleSnapshot: string | null; scoreScale: string | null }> }>();
    const legacyStu = stuAfterLegacy.corrections.find((r) => r.id === legacyId);
    expect(legacyStu).toMatchObject({
      currentValueScaleSnapshot: null,
      scoreScale: 'CGPA_10',
    });
  });

  it('prevents stale overwrites in both directions between Season Registration and contact corrections without false resume conflicts (PM-10)', async () => {
    const [admRow] = await migDb.db.select().from(users).where(eq(users.canonicalCode, 'USR-ADM01'));
    await migDb.db.insert(users).values({
      canonicalCode: 'USR-T43-PM10',
      fullName: 'PM10 Contact Student',
      institutionalEmail: 'pm10@demo.invalid',
      isSyntheticDemo: true,
      status: 'ACTIVE',
    }).onConflictDoNothing({ target: users.canonicalCode });
    const [u] = await migDb.db.select().from(users).where(eq(users.canonicalCode, 'USR-T43-PM10'));
    await migDb.db.insert(externalIdentities).values({
      userId: u!.id,
      idpIssuer: 'https://demo-idp.invalid',
      idpSubject: 'sso-pm10',
      hostedDomain: 'demo.invalid',
      emailVerified: true,
      boundByUserId: admRow!.id,
    }).onConflictDoNothing();
    await migDb.db.insert(userRoleAssignments).values({
      userId: u!.id,
      seasonId,
      role: 'STUDENT',
      canCreateDrives: false,
      assignedByUserId: admRow!.id,
    }).onConflictDoNothing();
    await migDb.db.insert(seasonMemberships).values({
      seasonId,
      userId: u!.id,
      rollNumber: '26PM10001',
      programmeType: 'B_TECH',
      programmeBranch: 'ECE',
      registrationStatus: 'DRAFT',
    }).onConflictDoNothing();
    const [m] = await migDb.db.select().from(seasonMemberships).where(and(eq(seasonMemberships.seasonId, seasonId), eq(seasonMemberships.userId, u!.id)));
    await migDb.db.insert(studentProfiles).values({
      seasonMembershipId: m!.id,
      personalEmail: 'old@demo.invalid',
      contactNumber: '+919811111111',
      bonafideStatus: 'VERIFIED',
      bonafideVerifiedByUserId: admRow!.id,
      bonafideVerifiedAt: new Date('2026-10-01T09:00:00.000Z'),
      registerRevision: 1,
      contactRevision: 0,
    }).onConflictDoNothing({ target: studentProfiles.seasonMembershipId });

    const stu = await loginAs('USR-T43-PM10', 'STUDENT');
    const adm = await loginAs('USR-ADM01', 'ADMIN');

    // Direction 1: Confirmed contact correction blocks stale open Registration draft
    const staleDraftVersion = m!.version;
    const phSub = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_pm10_phone_000001',
        fieldName: 'contact_number',
        semesterNumber: null,
        scoreScale: null,
        proposedValue: '+919822222222',
        reason: 'Updated primary phone via official correction.',
        evidenceRef: null,
      },
    });
    const phId = phSub.json<{ item: { id: string } }>().item.id;
    const phApp = (await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${phId}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: { decision: 'APPROVE', expectedVersion: 1, expectedRegisterRevision: 1, expectedContactRevision: 0, reviewReason: 'Phone update verified by office.' },
    })).json<{ version: number; writebackIdempotencyKey: string }>();

    // Resume-only update must NOT trigger a false-positive contact conflict!
    const resumeOnly = await app.inject({
      method: 'PUT',
      url: `/api/resumes/seasons/${seasonId}/me`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: staleDraftVersion,
        idempotencyKey: 'res_pm10_no_conflict_01',
        resumeUrl: 'https://drive.google.com/file/d/DEMO_PM10_RES/view',
        displayLabel: 'Resume Only',
      },
    });
    expect(resumeOnly.statusCode).toBe(200);

    // Confirming phone correction STILL succeeds cleanly after resume-only update!
    const phAck = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${phId}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: phApp.version,
        writebackIdempotencyKey: phApp.writebackIdempotencyKey,
        ackId: 'REG-PM10-ACK-01',
        acknowledgedRegisterRev: 2,
      },
    });
    expect(phAck.statusCode).toBe(200);

    // Stale Registration draft using pre-confirmation version MUST fail 409 VERSION_CONFLICT!
    const staleDraft = await app.inject({
      method: 'PUT',
      url: `/api/registrations/seasons/${seasonId}/draft`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: resumeOnly.json<{ view: { profile: { membershipVersion: number } } }>().view.profile.membershipVersion,
        personalEmail: 'old@demo.invalid',
        contactNumber: '9811111111',
        permanentAddress: 'Synthetic Address',
        currentResumeUrl: 'https://drive.google.com/file/d/DEMO_PM10_RES/view',
      },
    });
    expect(staleDraft.statusCode).toBe(409);
    expect(staleDraft.json()).toMatchObject({ code: 'VERSION_CONFLICT' });

    // Direction 2: Registration contact draft blocks stale pending email correction ack!
    const freshVerRes = await app.inject({
      method: 'GET',
      url: `/api/registrations/seasons/${seasonId}`,
      headers: { cookie: stu.cookie },
    });
    const freshVer = freshVerRes.json<{ workflow: { version: number } }>().workflow.version;
    const emSub = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_pm10_email_000001',
        fieldName: 'personal_email',
        semesterNumber: null,
        scoreScale: null,
        proposedValue: 'corr-new@demo.invalid',
        reason: 'Backup email update request for official register.',
        evidenceRef: null,
      },
    });
    const emId = emSub.json<{ item: { id: string } }>().item.id;
    const emApp = (await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${emId}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: { decision: 'APPROVE', expectedVersion: 1, expectedRegisterRevision: 2, expectedContactRevision: 1, reviewReason: 'Approved backup email update.' },
    })).json<{ version: number; writebackIdempotencyKey: string }>();

    // Student legitimately changes personal_email via Season Registration draft -> advances contactRevision!
    const newerDraft = await app.inject({
      method: 'PUT',
      url: `/api/registrations/seasons/${seasonId}/draft`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: freshVer,
        personalEmail: 'reg-newer@demo.invalid',
        contactNumber: '9822222222',
        permanentAddress: 'Synthetic Address',
        currentResumeUrl: 'https://drive.google.com/file/d/DEMO_PM10_RES/view',
      },
    });
    expect(newerDraft.statusCode).toBe(200);

    // Pending email correction acknowledgement MUST reject with 409 REGISTER_STATE_CHANGED!
    const emAckStale = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${emId}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: emApp.version,
        writebackIdempotencyKey: emApp.writebackIdempotencyKey,
        ackId: 'REG-PM10-ACK-02',
        acknowledgedRegisterRev: 3,
      },
    });
    expect(emAckStale.statusCode).toBe(409);
    expect(emAckStale.json()).toMatchObject({ code: 'REGISTER_STATE_CHANGED' });

    // Newer registration email and confirmed phone both remain intact!
    const [finalProf] = await migDb.db.select().from(studentProfiles).where(eq(studentProfiles.seasonMembershipId, m!.id));
    expect(finalProf?.personalEmail).toBe('reg-newer@demo.invalid');
    expect(finalProf?.contactNumber).toBe('+919822222222');
  });

  it('rejects explicitly contradictory semester_cgpa scales before persistence without altering historical records (RA-01)', async () => {
    const stu = await loginAs('USR-T43-STU', 'STUDENT');
    const beforeRows = await migDb.db
      .select()
      .from(academicCorrectionRequests)
      .where(eq(academicCorrectionRequests.seasonMembershipId, stuMemId));

    for (const [key, scale, val] of [
      ['corr_ra01_cgpa4_00001', 'CGPA_4', '3.50'],
      ['corr_ra01_pct_0000001', 'PERCENTAGE', '8.5'],
    ] as const) {
      const bad = await app.inject({
        method: 'POST',
        url: `/api/records/seasons/${seasonId}/corrections`,
        headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
        payload: {
          idempotencyKey: key,
          fieldName: 'semester_cgpa',
          semesterNumber: 6,
          scoreScale: scale,
          proposedValue: val,
          reason: 'Testing explicit contradictory scale rejection.',
          evidenceRef: null,
        },
      });
      expect(bad.statusCode).toBe(400);
      expect(bad.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
    }

    const afterRows = await migDb.db
      .select()
      .from(academicCorrectionRequests)
      .where(eq(academicCorrectionRequests.seasonMembershipId, stuMemId));
    expect(afterRows).toHaveLength(beforeRows.length);
  });

  it('binds contact approvals to displayed revisions (0->1->2, draft, submit), handles legacy missing baselines, allows recovery, and ignores resume-only edits (RA-02)', async () => {
    const [admRow] = await migDb.db.select().from(users).where(eq(users.canonicalCode, 'USR-ADM01'));
    const code = 'USR-T43-RA02';
    await migDb.db.insert(users).values({
      canonicalCode: code,
      fullName: 'RA02 Contact Student',
      institutionalEmail: 'ra02@demo.invalid',
      isSyntheticDemo: true,
      status: 'ACTIVE',
    }).onConflictDoNothing({ target: users.canonicalCode });
    const [u] = await migDb.db.select().from(users).where(eq(users.canonicalCode, code));
    await migDb.db.insert(externalIdentities).values({
      userId: u!.id,
      idpIssuer: 'https://demo-idp.invalid',
      idpSubject: 'sso-ra02',
      hostedDomain: 'demo.invalid',
      emailVerified: true,
      boundByUserId: admRow!.id,
    }).onConflictDoNothing();
    await migDb.db.insert(userRoleAssignments).values({
      userId: u!.id,
      seasonId,
      role: 'STUDENT',
      canCreateDrives: false,
      assignedByUserId: admRow!.id,
    }).onConflictDoNothing();
    await migDb.db.insert(seasonMemberships).values({
      seasonId,
      userId: u!.id,
      rollNumber: '26RA02001',
      programmeType: 'B_TECH',
      programmeBranch: 'CSE',
      registrationStatus: 'DRAFT',
    }).onConflictDoNothing();
    const [m] = await migDb.db.select().from(seasonMemberships).where(and(eq(seasonMemberships.seasonId, seasonId), eq(seasonMemberships.userId, u!.id)));
    await migDb.db.insert(studentProfiles).values({
      seasonMembershipId: m!.id,
      personalEmail: 'init@demo.invalid',
      contactNumber: '+919800000000',
      bonafideStatus: 'VERIFIED',
      bonafideVerifiedByUserId: admRow!.id,
      bonafideVerifiedAt: new Date('2026-10-01T09:00:00.000Z'),
      registerRevision: 1,
      contactRevision: 0,
    }).onConflictDoNothing({ target: studentProfiles.seasonMembershipId });

    const stu = await loginAs(code, 'STUDENT');
    const adm = await loginAs('USR-ADM01', 'ADMIN');

    // 1. Request submitted at contact_revision = 0
    const reqRes = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_ra02_phone_000001',
        fieldName: 'contact_number',
        semesterNumber: null,
        scoreScale: null,
        proposedValue: '+919800000099',
        reason: 'Updating mobile contact number.',
        evidenceRef: null,
      },
    });
    expect(reqRes.statusCode).toBe(200);
    const corrId = reqRes.json<{ item: { id: string } }>().item.id;

    // 2. Contact rev advances 0 -> 1 via registration DRAFT (admin opens review at rev 1)
    const regView1 = (await app.inject({
      method: 'GET',
      url: `/api/registrations/seasons/${seasonId}`,
      headers: { cookie: stu.cookie },
    })).json<{ workflow: { version: number } }>();
    const draft1 = await app.inject({
      method: 'PUT',
      url: `/api/registrations/seasons/${seasonId}/draft`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: regView1.workflow.version,
        personalEmail: 'init@demo.invalid',
        contactNumber: '9800000011',
        permanentAddress: 'Synthetic Hostel',
        currentResumeUrl: 'https://drive.google.com/file/d/DEMO_RA02/view',
      },
    });
    expect(draft1.statusCode).toBe(200);

    // 3. Unrelated resume-only edit does NOT bump contact_revision!
    const draft1Ver = draft1.json<{ workflow: { version: number } }>().workflow.version;
    const resOnly = await app.inject({
      method: 'PUT',
      url: `/api/resumes/seasons/${seasonId}/me`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: draft1Ver,
        idempotencyKey: 'res_ra02_only_0000001',
        resumeUrl: 'https://drive.google.com/file/d/DEMO_RA02_V2/view',
        displayLabel: 'Resume V2',
      },
    });
    expect(resOnly.statusCode).toBe(200);
    const [profAfterResume] = await migDb.db.select().from(studentProfiles).where(eq(studentProfiles.seasonMembershipId, m!.id));
    expect(profAfterResume?.contactRevision).toBe(1);

    // 4. Contact rev advances 1 -> 2 via registration SUBMIT while admin still holds displayed rev 1!
    const resVer = resOnly.json<{ view: { profile: { membershipVersion: number } } }>().view.profile.membershipVersion;
    const submitRes = await app.inject({
      method: 'POST',
      url: `/api/registrations/seasons/${seasonId}/submit`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: resVer,
        idempotencyKey: 'reg_ra02_submit_00001',
        personalEmail: 'init@demo.invalid',
        contactNumber: '9800000022',
        permanentAddress: 'Synthetic Hostel',
        currentResumeUrl: 'https://drive.google.com/file/d/DEMO_RA02_V2/view',
        confirmedAccurate: true,
      },
    });
    expect(submitRes.statusCode).toBe(200);

    // Generic acknowledgeStaleSource=true MUST NOT authorize unseen rev 1 -> 2 drift!
    const unseenApprove = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${corrId}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        expectedRegisterRevision: 1,
        expectedContactRevision: 1,
        acknowledgeStaleSource: true,
        reviewReason: 'Approving stale view after unseen submit.',
      },
    });
    expect(unseenApprove.statusCode).toBe(409);
    expect(unseenApprove.json()).toMatchObject({ code: 'STALE_SOURCE_REVISION' });

    // Omitting expectedRegisterRevision on APPROVE is rejected 400
    const missingDisplayedRev = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${corrId}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        reviewReason: 'Missing displayed revisions must fail.',
      },
    });
    expect(missingDisplayedRev.statusCode).toBe(400);

    // 5. Admin reloads fresh rev 2 and approves concurrently -> [200, 409]
    const [d1, d2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/records/review/corrections/${corrId}/decision`,
        headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
        payload: {
          decision: 'APPROVE',
          expectedVersion: 1,
          expectedRegisterRevision: 1,
          expectedContactRevision: 2,
          acknowledgeStaleSource: true,
          reviewReason: 'Fresh rev 2 verified and approved.',
        },
      }),
      app.inject({
        method: 'POST',
        url: `/api/records/review/corrections/${corrId}/decision`,
        headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
        payload: {
          decision: 'REJECT',
          expectedVersion: 1,
          reviewReason: 'Competing reviewer rejection decision.',
        },
      }),
    ]);
    expect([d1.statusCode, d2.statusCode].sort()).toEqual([200, 409]);

    // 6. Legacy pending contact correction with missing contact baseline (source_contact_revision NULL)
    const legacyId = 'b0000000-0000-4000-8000-000000000402';
    const legacyKey = 'WB-LEGACY-RA02-EMAIL';
    const [wbLeg] = await migDb.db
      .insert(writebackRecords)
      .values({
        writebackIdempotencyKey: legacyKey,
        seasonId,
        seasonMembershipId: m!.id,
        entityType: 'ACADEMIC_CORRECTION',
        entityId: legacyId,
        payloadDelta: {
          field_name: 'personal_email',
          semester_number: null,
          score_scale: null,
          proposed_value: 'legacy@demo.invalid',
          source_register_revision: 1,
          // Intentionally omit source_contact_revision (pre-0011 legacy envelope)
        },
        verifiedByUserId: admRow!.id,
        verifiedAt: new Date(),
        expectedRegisterRev: 1,
        status: 'PENDING_WRITEBACK',
      })
      .returning();
    await migDb.db.insert(academicCorrectionRequests).values({
      id: legacyId,
      seasonId,
      seasonMembershipId: m!.id,
      requestedByUserId: u!.id,
      fieldName: 'personal_email',
      sourceRegisterRevision: 1,
      sourceContactRevision: null,
      currentValueSnapshot: 'init@demo.invalid',
      proposedValue: 'legacy@demo.invalid',
      reason: 'Legacy pre-tracking email correction.',
      idempotencyKey: 'corr_ra02_legacy_00001',
      payloadSha256: '5'.repeat(64),
      writebackId: wbLeg!.id,
      status: 'APPROVED_PENDING_REGISTER_SYNC',
      reviewedByUserId: admRow!.id,
      reviewReason: 'Legacy approval without contact baseline.',
      reviewedAt: new Date(),
      version: 2,
    });

    const queue = (await app.inject({
      method: 'GET',
      url: `/api/records/review/corrections?seasonId=${seasonId}`,
      headers: { cookie: adm.cookie },
    })).json<Array<{ id: string; sourceContactRevision: number | null; isStaleSource: boolean; isWritebackStale: boolean }>>();
    const legRow = queue.find((x) => x.id === legacyId);
    expect(legRow?.sourceContactRevision).toBeNull();
    expect(legRow?.isStaleSource).toBe(true);
    expect(legRow?.isWritebackStale).toBe(true);

    // Blind ack on legacy missing baseline MUST fail closed (409 REGISTER_STATE_CHANGED)
    const legAck = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${legacyId}/acknowledge`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: 2,
        writebackIdempotencyKey: legacyKey,
        ackId: 'REG-LEG-001',
        acknowledgedRegisterRev: 2,
      },
    });
    expect(legAck.statusCode).toBe(409);
    expect(legAck.json()).toMatchObject({ code: 'REGISTER_STATE_CHANGED' });

    // Supported stale recovery reissues with real current contactRevision (2) — never fabricating 0!
    const recover = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${legacyId}/resolve-stale`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: 2,
        action: 'REISSUE_PENDING_APPROVAL',
        resolutionReason: 'Legacy envelope lacked contact baseline; reissuing for fresh review.',
        confirmReviewedFreshValues: true,
      },
    });
    expect(recover.statusCode).toBe(200);
    expect(recover.json<{ replacementItem: { sourceContactRevision: number } }>().replacementItem.sourceContactRevision).toBe(2);
  });

  it('requires explicit expectedLiveScoreScale (omitted vs null vs match vs conflict) and handles both-null legacy score edge case (RA-02)', async () => {
    const adm = await loginAs('USR-ADM01', 'ADMIN');
    const [u] = await migDb.db
      .insert(users)
      .values({
        canonicalCode: 'USR-RA02-SC01',
        fullName: 'RA02 Score Student',
        institutionalEmail: 'ra02-sc01@demo.invalid',
        isSyntheticDemo: true,
        status: 'ACTIVE',
      })
      .returning();
    await migDb.db.insert(externalIdentities).values({
      userId: u!.id,
      idpIssuer: 'https://demo-idp.invalid',
      idpSubject: 'sso-ra02-sc01',
      hostedDomain: 'demo.invalid',
      emailVerified: true,
      boundByUserId: admId,
    });
    await migDb.db.insert(userRoleAssignments).values({
      userId: u!.id,
      seasonId,
      role: 'STUDENT',
      canCreateDrives: false,
      assignedByUserId: admId,
    });
    const [mem] = await migDb.db
      .insert(seasonMemberships)
      .values({
        seasonId,
        userId: u!.id,
        rollNumber: '26RA02SC01',
        programmeType: 'B_TECH',
        programmeBranch: 'ECE',
        registrationStatus: 'VERIFIED_ACTIVE',
        registeredAt: new Date(),
        version: 1,
      })
      .returning();
    await migDb.db.insert(studentProfiles).values({
      seasonMembershipId: mem!.id,
      tenthScore: null, // reachable: no tenth score recorded yet (live scale is null)
      tenthScoreScale: null,
      twelfthScore: '86.00',
      twelfthScoreScale: 'PERCENTAGE', // reachable legacy mismatch: live scale known, historical snapshot null
      registerRevision: 1,
      contactRevision: 0,
    });

    const [bothNullCorr] = await migDb.db
      .insert(academicCorrectionRequests)
      .values({
        seasonId,
        seasonMembershipId: mem!.id,
        requestedByUserId: u!.id,
        fieldName: 'tenth_score',
        scoreScale: 'PERCENTAGE',
        sourceRegisterRevision: 1,
        currentValueSnapshot: null,
        currentValueScaleSnapshot: null, // both historical & live scale null (no recorded score yet)
        proposedValue: '89.50',
        reason: 'Initial tenth score entry where no prior score or scale exists.',
        idempotencyKey: 'corr_ra02_both_null_01',
        payloadSha256: '9'.repeat(64),
        status: 'SUBMITTED',
        version: 1,
      })
      .returning();

    // 1. Omitted expectedLiveScoreScale MUST fail closed with 400 VALIDATION_ERROR (zero DB mutation)
    const omittedRes = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${bothNullCorr!.id}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        expectedRegisterRevision: 1,
        acknowledgeStaleSource: true,
        reviewReason: 'Omitted expectedLiveScoreScale must be rejected.',
      },
    });
    expect(omittedRes.statusCode).toBe(400);
    expect(omittedRes.json()).toMatchObject({ code: 'VALIDATION_ERROR' });

    // 2. Conflicting explicit scale ('PERCENTAGE' when live is null) MUST fail 409 STALE_SOURCE_REVISION
    const mismatchRes = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${bothNullCorr!.id}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        expectedRegisterRevision: 1,
        expectedLiveScoreScale: 'PERCENTAGE',
        acknowledgeStaleSource: true,
        reviewReason: 'Wrong displayed live scale must be rejected.',
      },
    });
    expect(mismatchRes.statusCode).toBe(409);
    expect(mismatchRes.json()).toMatchObject({ code: 'STALE_SOURCE_REVISION' });

    // 3. Explicit null matches absent live score scale -> approves cleanly (no false baseline warning!)
    const okNull = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${bothNullCorr!.id}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        expectedRegisterRevision: 1,
        expectedLiveScoreScale: null,
        reviewReason: 'Verified absent initial score with explicit null live scale.',
      },
    });
    expect(okNull.statusCode).toBe(200);
    expect(okNull.json<{ status: string }>().status).toBe('APPROVED_PENDING_REGISTER_SYNC');

    // 4. Legacy populated score where historical snapshot scale is null & live scale is known ('PERCENTAGE')
    const [legacyTwelfth] = await migDb.db
      .insert(academicCorrectionRequests)
      .values({
        seasonId,
        seasonMembershipId: mem!.id,
        requestedByUserId: u!.id,
        fieldName: 'twelfth_score',
        scoreScale: 'PERCENTAGE',
        sourceRegisterRevision: 1,
        currentValueSnapshot: '86.00',
        currentValueScaleSnapshot: null,
        proposedValue: '87.50',
        reason: 'Legacy twelfth score with missing historical scale snapshot.',
        idempotencyKey: 'corr_ra02_legacy_tw_01',
        payloadSha256: '8'.repeat(64),
        status: 'SUBMITTED',
        version: 1,
      })
      .returning();

    const queue = (await app.inject({
      method: 'GET',
      url: `/api/records/review/corrections?seasonId=${seasonId}`,
      headers: { cookie: adm.cookie },
    })).json<Array<{ id: string; isStaleSource: boolean; currentValueScaleSnapshot: string | null; currentLiveScoreScale: string | null; staleReason: string | null }>>();
    const legRow = queue.find((r) => r.id === legacyTwelfth!.id);
    expect(legRow?.currentValueScaleSnapshot).toBeNull();
    expect(legRow?.currentLiveScoreScale).toBe('PERCENTAGE');
    expect(legRow?.isStaleSource).toBe(true);
    expect(legRow?.staleReason).toMatch(/lacks a recorded original score scale/i);

    // 5. Populated score without baseline ack MUST fail 409; explicit matching 'PERCENTAGE' + ack approves!
    const noAck = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${legacyTwelfth!.id}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        expectedRegisterRevision: 1,
        expectedLiveScoreScale: 'PERCENTAGE',
        reviewReason: 'Missing baseline acknowledgement must fail.',
      },
    });
    expect(noAck.statusCode).toBe(409);
    expect(noAck.json()).toMatchObject({ code: 'STALE_SOURCE_REVISION' });

    const okLegacy = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${legacyTwelfth!.id}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        expectedRegisterRevision: 1,
        expectedLiveScoreScale: 'PERCENTAGE',
        acknowledgeStaleSource: true,
        reviewReason: 'Verified missing historical scale against live PERCENTAGE.',
      },
    });
    expect(okLegacy.statusCode).toBe(200);

    // 6. Populated live scale (CGPA_10): explicit null MUST fail 409, matching 'CGPA_10' succeeds
    const stu = await loginAs('USR-RA02-SC01', 'STUDENT');
    const [semRow] = await migDb.db
      .insert(academicSemesterRecords)
      .values({
        seasonMembershipId: mem!.id,
        programmeType: 'B_TECH',
        semesterNumber: 4,
        cgpaValue: '8.10',
        registerRevision: 1,
        isLatest: true,
        verifiedByUserId: admId,
        verifiedAt: new Date(),
      })
      .returning();
    expect(semRow?.cgpaValue).toBe('8.10');
    const sub = await app.inject({
      method: 'POST',
      url: `/api/records/seasons/${seasonId}/corrections`,
      headers: { cookie: stu.cookie, [CSRF_HEADER_NAME]: stu.csrf, origin: WEB_ORIGIN },
      payload: {
        idempotencyKey: 'corr_ra02_live_cgpa10_01',
        fieldName: 'semester_cgpa',
        semesterNumber: 4,
        proposedValue: '8.25',
        reason: 'Updated semester 4 GPA.',
        evidenceRef: null,
      },
    });
    expect(sub.statusCode).toBe(200);
    const semCorrId = sub.json<{ item: { id: string } }>().item.id;

    const explicitNullOnKnown = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${semCorrId}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        expectedRegisterRevision: 1,
        expectedLiveScoreScale: null,
        acknowledgeStaleSource: true,
        reviewReason: 'Explicit null against known CGPA_10 must fail.',
      },
    });
    expect(explicitNullOnKnown.statusCode).toBe(409);
    expect(explicitNullOnKnown.json()).toMatchObject({ code: 'STALE_SOURCE_REVISION' });

    const matchingKnown = await app.inject({
      method: 'POST',
      url: `/api/records/review/corrections/${semCorrId}/decision`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: {
        decision: 'APPROVE',
        expectedVersion: 1,
        expectedRegisterRevision: 1,
        expectedLiveScoreScale: 'CGPA_10',
        reviewReason: 'Explicit matching CGPA_10 scale approved.',
      },
    });
    expect(matchingKnown.statusCode).toBe(200);
  });
});
