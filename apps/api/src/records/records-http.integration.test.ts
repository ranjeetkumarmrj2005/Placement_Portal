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
  auditEvents,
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
import { AuthController } from '../../dist/auth/auth.controller.js';
import { AuthorizationService } from '../../dist/auth/authorization.service.js';
import { ApiExceptionFilter } from '../../dist/auth/errors.js';
import { SessionService } from '../../dist/auth/session.service.js';
import { loadApiEnv } from '../../dist/env.js';
import { RecordsController } from '../../dist/records/records.controller.js';
import { RecordsService } from '../../dist/records/records.service.js';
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
      controllers: [AuthController, RecordsController],
      providers: [
        { provide: API_ENV_TOKEN, useValue: env },
        { provide: DB_CLIENT_TOKEN, useValue: appDb },
        SessionService,
        AuthorizationService,
        AccessGuard,
        RecordsService,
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
});
