import 'reflect-metadata';
import { createHash } from 'node:crypto';
import fastifyCookie from '@fastify/cookie';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { CSRF_HEADER_NAME, SESSION_COOKIE_NAME_DEV } from '@placemd/contracts';
import {
  and,
  applications,
  applicationVersions,
  assertLiveTestDatabaseIdentity,
  auditEvents,
  buildSecurityTestDbSpecs,
  createDatabaseClient,
  driveRoles,
  eq,
  externalIdentities,
  placementSeasons,
  resumeLinkVersions,
  rosterRevisionMembers,
  rosterRevisions,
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

describe('Task 4.4 Resume Management HTTP security & integrity suite', () => {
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
  let stuAId = '';
  let stuAMemId = '';
  let stuBMemId = '';
  let regStuMemId = '';
  let regStuVersion = 1;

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
      SESSION_CSRF_SECRET: 'test-t44-csrf-secret-key-at-least-32-chars!!',
      APP_DATABASE_URL: appUrl,
    });

    class ResTestModule {}
    Module({
      controllers: [AuthController, RegistrationsController, ResumesController],
      providers: [
        { provide: API_ENV_TOKEN, useValue: env },
        { provide: DB_CLIENT_TOKEN, useValue: appDb },
        SessionService,
        AuthorizationService,
        AccessGuard,
        RegistrationsService,
        ResumesService,
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    })(ResTestModule);

    app = await NestFactory.create<NestFastifyApplication>(
      ResTestModule,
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
    const admId = adm!.id;

    const defs = [
      { code: 'USR-T44-A', name: 'T44 Student A', email: 't44-a@demo.invalid', sub: 'sso-t44-a', roll: '26T44STUA1', status: 'VERIFIED_ACTIVE' as const },
      { code: 'USR-T44-B', name: 'T44 Student B', email: 't44-b@demo.invalid', sub: 'sso-t44-b', roll: '26T44STUB1', status: 'VERIFIED_ACTIVE' as const },
      { code: 'USR-T44-REG', name: 'T44 Register Sync', email: 't44-reg@demo.invalid', sub: 'sso-t44-reg', roll: '26T44REG01', status: 'COHORT_PRELOADED' as const },
    ];

    for (const def of defs) {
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

      await migDb.db
        .insert(seasonMemberships)
        .values({
          seasonId,
          userId: u!.id,
          rollNumber: def.roll,
          programmeType: 'B_TECH',
          programmeBranch: 'ECE',
          registrationStatus: def.status,
          registeredAt: def.status === 'VERIFIED_ACTIVE' ? new Date('2026-10-01T10:00:00.000Z') : null,
          registrationConfirmedAt: def.status === 'VERIFIED_ACTIVE' ? new Date('2026-10-01T10:00:00.000Z') : null,
          registrationReceiptCode: def.status === 'VERIFIED_ACTIVE' ? `REG-T44-${def.roll}` : null,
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
          bonafideStatus: 'VERIFIED',
          bonafideVerifiedByUserId: admId,
          bonafideVerifiedAt: new Date('2026-10-01T09:00:00.000Z'),
          registerRevision: 1,
        })
        .onConflictDoNothing({ target: studentProfiles.seasonMembershipId });

      if (def.code === 'USR-T44-A') {
        stuAId = u!.id;
        stuAMemId = mem!.id;
      } else if (def.code === 'USR-T44-B') {
        stuBMemId = mem!.id;
      } else {
        regStuMemId = mem!.id;
        regStuVersion = mem!.version;
      }
    }

    // Seed one finalized roster_revision + immutable application_version for USR-T44-A
    const [asterRole] = await migDb.db
      .select()
      .from(driveRoles)
      .where(and(eq(driveRoles.seasonId, seasonId), eq(driveRoles.roleCode, 'ROLE-DEMO-SWE-01')));

    const rev = await migDb.db.transaction(async (tx) => {
      await tx
        .insert(rosterRevisions)
        .values({
          seasonId,
          driveRoleId: asterRole!.id,
          revisionNo: 44,
          sourceRevision: 'T44-REV-44',
          sourcePreparedAt: new Date('2026-10-02T09:00:00.000Z'),
          normalizedSetHash: createHash('sha256').update('t44-roster-44').digest('hex'),
          approvedCount: 1,
          addedCount: 1,
          isFinalized: false,
          approvedByUserId: admId,
        })
        .onConflictDoNothing();

      const [r] = await tx
        .select()
        .from(rosterRevisions)
        .where(and(eq(rosterRevisions.driveRoleId, asterRole!.id), eq(rosterRevisions.revisionNo, 44)));

      if (r && !r.isFinalized) {
        await tx
          .insert(rosterRevisionMembers)
          .values({
            rosterRevisionId: r.id,
            seasonId,
            driveRoleId: asterRole!.id,
            seasonMembershipId: stuAMemId,
            rollNumberSnapshot: '26T44STUA1',
          })
          .onConflictDoNothing();
        await tx
          .update(rosterRevisions)
          .set({ isFinalized: true })
          .where(eq(rosterRevisions.id, r.id));
      }
      return r;
    });

    await migDb.db
      .insert(applications)
      .values({
        seasonId,
        driveId: asterRole!.driveId,
        driveRoleId: asterRole!.id,
        seasonMembershipId: stuAMemId,
        receiptCode: 'APP-T44-FROZEN-01',
        status: 'SUBMITTED',
        activeVersionNo: 1,
        submittedAt: new Date('2026-10-03T10:00:00.000Z'),
      })
      .onConflictDoNothing();

    const [appRow] = await migDb.db
      .select()
      .from(applications)
      .where(eq(applications.receiptCode, 'APP-T44-FROZEN-01'));

    await migDb.db
      .insert(applicationVersions)
      .values({
        applicationId: appRow!.id,
        driveRoleId: asterRole!.id,
        versionNumber: 1,
        rosterRevisionId: rev!.id,
        submittedResumeUrl: 'https://drive.google.com/file/d/DEMO_FROZEN_APP_V1/view',
        snapshotRollNumber: '26T44STUA1',
        snapshotFullName: 'T44 Student A',
        snapshotInstitutionalEmail: 't44-a@demo.invalid',
        snapshotBranch: 'ECE',
        submittedAt: new Date('2026-10-03T10:00:00.000Z'),
      })
      .onConflictDoNothing();
  });

  afterAll(async () => {
    await app?.close();
    await appDb?.pool.end();
    await migDb?.pool.end();
  });

  it('enforces auth, role context, cross-season, restricted fields, no-store headers, and unsafe URL blocking', async () => {
    expect((await app.inject({ method: 'GET', url: `/api/resumes/seasons/${seasonId}/me` })).statusCode).toBe(401);

    const stuA = await loginAs('USR-T44-A', 'STUDENT');
    const coord = await loginAs('USR-C02', 'COORDINATOR');
    const adm = await loginAs('USR-ADM01', 'ADMIN');

    expect((await app.inject({ method: 'GET', url: `/api/resumes/seasons/${seasonId}/me`, headers: { cookie: coord.cookie } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: `/api/resumes/seasons/${seasonId}/me`, headers: { cookie: adm.cookie } })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: `/api/resumes/seasons/${seasonOtherId}/me`, headers: { cookie: stuA.cookie } })).statusCode).toBe(403);

    const own = await app.inject({
      method: 'GET',
      url: `/api/resumes/seasons/${seasonId}/me`,
      headers: { cookie: stuA.cookie },
    });
    expect(own.statusCode).toBe(200);
    expect(String(own.headers['cache-control'])).toMatch(/no-store/i);
    expect(String(own.headers['vary'])).toMatch(/cookie/i);
    expect(own.json<{ profile: { currentResumeUrl: null } }>().profile.currentResumeUrl).toBeNull();

    // Restricted fields denied (403)
    const restricted = await app.inject({
      method: 'PUT',
      url: `/api/resumes/seasons/${seasonId}/me`,
      headers: { cookie: stuA.cookie, [CSRF_HEADER_NAME]: stuA.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: 1,
        idempotencyKey: 'res_t44_restricted_01',
        resumeUrl: 'https://drive.google.com/file/d/DEMO_OK/view',
        userId: '00000000-0000-0000-0000-000000000000',
      },
    });
    expect(restricted.statusCode).toBe(403);
    expect(restricted.json()).toMatchObject({ code: 'RESTRICTED_FIELD' });

    // Unsafe URLs rejected (400)
    for (const badUrl of [
      'http://drive.google.com/file/d/INSECURE/view',
      'javascript:alert(1)',
      'https://127.0.0.1/resume.pdf',
      'https://user:pass@drive.google.com/file/d/CRED/view',
      'https://localhost/resume.pdf',
    ]) {
      const r = await app.inject({
        method: 'PUT',
        url: `/api/resumes/seasons/${seasonId}/me`,
        headers: { cookie: stuA.cookie, [CSRF_HEADER_NAME]: stuA.csrf, origin: WEB_ORIGIN },
        payload: {
          expectedVersion: 1,
          idempotencyKey: 'res_t44_bad_url_0001',
          resumeUrl: badUrl,
        },
      });
      expect(r.statusCode).toBe(400);
    }
  });

  it('creates, updates, clears, preserves append-only version history, handles concurrency/idempotency, isolates students, and leaves application snapshots untouched', async () => {
    const stuA = await loginAs('USR-T44-A', 'STUDENT');
    const stuB = await loginAs('USR-T44-B', 'STUDENT');

    const url1 = 'https://drive.google.com/file/d/DEMO_STUA_V1/view';
    const url2 = 'https://docs.google.com/document/d/DEMO_STUA_DOC_V2/edit';
    const url3 = 'https://drive.google.com/drive/folders/DEMO_STUA_FOLDER_V3';

    // 1. Initial save
    const save1Payload = {
      expectedVersion: 1,
      idempotencyKey: 'res_t44_stua_save_0001',
      resumeUrl: url1,
      displayLabel: 'ECE Resume v1',
    };
    const r1 = await app.inject({
      method: 'PUT',
      url: `/api/resumes/seasons/${seasonId}/me`,
      headers: { cookie: stuA.cookie, [CSRF_HEADER_NAME]: stuA.csrf, origin: WEB_ORIGIN },
      payload: save1Payload,
    });
    expect(r1.statusCode).toBe(200);
    const v1 = r1.json<{ view: { profile: { membershipVersion: number; currentLinkInfo: { linkType: string } }; versions: unknown[] }; idempotentReplay: boolean }>();
    expect(v1.idempotentReplay).toBe(false);
    expect(v1.view.profile.currentLinkInfo.linkType).toBe('GOOGLE_DRIVE_FILE');
    expect(v1.view.versions).toHaveLength(1);

    // 2. Idempotent replay & conflict
    const replay = await app.inject({
      method: 'PUT',
      url: `/api/resumes/seasons/${seasonId}/me`,
      headers: { cookie: stuA.cookie, [CSRF_HEADER_NAME]: stuA.csrf, origin: WEB_ORIGIN },
      payload: save1Payload,
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json<{ idempotentReplay: boolean }>().idempotentReplay).toBe(true);

    const idemConflict = await app.inject({
      method: 'PUT',
      url: `/api/resumes/seasons/${seasonId}/me`,
      headers: { cookie: stuA.cookie, [CSRF_HEADER_NAME]: stuA.csrf, origin: WEB_ORIGIN },
      payload: { ...save1Payload, resumeUrl: url2 },
    });
    expect(idemConflict.statusCode).toBe(409);
    expect(idemConflict.json()).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });

    // 3. Student B sees ONLY their own empty profile (never Student A's links!)
    const viewB = await app.inject({
      method: 'GET',
      url: `/api/resumes/seasons/${seasonId}/me`,
      headers: { cookie: stuB.cookie },
    });
    expect(viewB.statusCode).toBe(200);
    expect(viewB.body).not.toContain('DEMO_STUA_V1');
    expect(viewB.json<{ profile: { currentResumeUrl: null }; versions: unknown[] }>().profile.currentResumeUrl).toBeNull();
    expect(viewB.json<{ versions: unknown[] }>().versions).toHaveLength(0);
    expect(stuBMemId).toBeTruthy();

    // 4. Concurrent update race with identical expectedVersion -> [200, 409 VERSION_CONFLICT]
    const curVer = v1.view.profile.membershipVersion;
    const [raceA, raceB] = await Promise.all([
      app.inject({
        method: 'PUT',
        url: `/api/resumes/seasons/${seasonId}/me`,
        headers: { cookie: stuA.cookie, [CSRF_HEADER_NAME]: stuA.csrf, origin: WEB_ORIGIN },
        payload: {
          expectedVersion: curVer,
          idempotencyKey: 'res_t44_stua_race_0001',
          resumeUrl: url2,
          displayLabel: 'Google Doc Draft',
        },
      }),
      app.inject({
        method: 'PUT',
        url: `/api/resumes/seasons/${seasonId}/me`,
        headers: { cookie: stuA.cookie, [CSRF_HEADER_NAME]: stuA.csrf, origin: WEB_ORIGIN },
        payload: {
          expectedVersion: curVer,
          idempotencyKey: 'res_t44_stua_race_0002',
          resumeUrl: url3,
          displayLabel: 'Drive Folder',
        },
      }),
    ]);
    expect([raceA.statusCode, raceB.statusCode].sort((a, b) => a - b)).toEqual([200, 409]);

    const afterRaceRes = await app.inject({
      method: 'GET',
      url: `/api/resumes/seasons/${seasonId}/me`,
      headers: { cookie: stuA.cookie },
    });
    const afterRace = afterRaceRes.json<{ profile: { membershipVersion: number }; versions: unknown[]; applicationReferences: Array<{ submittedResumeUrl: string }> }>();
    expect(afterRace.versions).toHaveLength(2);
    // Captured application snapshot MUST remain frozen at DEMO_FROZEN_APP_V1!
    expect(afterRace.applicationReferences[0]?.submittedResumeUrl).toBe(
      'https://drive.google.com/file/d/DEMO_FROZEN_APP_V1/view',
    );

    // 5. Clear link -> appends PROFILE_CLEARED version (never deletes history!)
    const clr = await app.inject({
      method: 'PUT',
      url: `/api/resumes/seasons/${seasonId}/me`,
      headers: { cookie: stuA.cookie, [CSRF_HEADER_NAME]: stuA.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: afterRace.profile.membershipVersion,
        idempotencyKey: 'res_t44_stua_clear_001',
        resumeUrl: null,
        displayLabel: null,
      },
    });
    expect(clr.statusCode).toBe(200);
    const clrBody = clr.json<{
      view: {
        profile: { currentResumeUrl: null };
        versions: Array<{ versionNumber: number; changeSource: string; resumeUrl: string | null }>;
        applicationReferences: Array<{ submittedResumeUrl: string }>;
      };
    }>();
    expect(clrBody.view.versions).toHaveLength(3);
    expect(clrBody.view.profile.currentResumeUrl).toBeNull();
    // Clearing current resume must preserve prior history versions AND frozen application snapshot
    expect(clrBody.view.versions.map((v) => v.versionNumber)).toEqual([3, 2, 1]);
    expect(clrBody.view.versions[0]).toMatchObject({ changeSource: 'PROFILE_CLEARED', resumeUrl: null });
    expect([url2, url3]).toContain(clrBody.view.versions[1]?.resumeUrl);
    expect(clrBody.view.versions[2]).toMatchObject({ changeSource: 'PROFILE_UPDATE', resumeUrl: url1 });
    expect(clrBody.view.applicationReferences[0]?.submittedResumeUrl).toBe(
      'https://drive.google.com/file/d/DEMO_FROZEN_APP_V1/view',
    );

    // 6. Redacted audit metadata NEVER leaks raw resume URLs
    const audits = await migDb.db
      .select()
      .from(auditEvents)
      .where(and(eq(auditEvents.targetStudentUserId, stuAId), eq(auditEvents.action, 'RESUME_LINK_UPDATED')));
    expect(audits.length).toBeGreaterThanOrEqual(2);
    for (const a of audits) {
      expect(JSON.stringify(a.metadataRedacted)).not.toContain('DEMO_STUA_V1');
      expect(JSON.stringify(a.metadataRedacted)).not.toContain('DEMO_STUA_DOC_V2');
    }

    // 7. DB immutability: portal_app cannot UPDATE/DELETE (42501); migrator blocked by trigger (55000)
    const [verRow] = await migDb.db
      .select({ id: resumeLinkVersions.id })
      .from(resumeLinkVersions)
      .where(eq(resumeLinkVersions.seasonMembershipId, stuAMemId))
      .limit(1);

    await expect(
      appDb.pool.query(`UPDATE app.resume_link_versions SET display_label = 'Tampered' WHERE id = $1`, [verRow!.id]),
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      migDb.pool.query(`DELETE FROM app.resume_link_versions WHERE id = $1`, [verRow!.id]),
    ).rejects.toMatchObject({ code: '55000' });
  });

  it('keeps registration submit snapshot and resume management unified without altering immutable receipt snapshot', async () => {
    const regStu = await loginAs('USR-T44-REG', 'STUDENT');
    const regUrl = 'https://drive.google.com/file/d/DEMO_REG_SNAPSHOT_V1/view';
    const laterUrl = 'https://drive.google.com/file/d/DEMO_PROFILE_UPDATED_V2/view';

    const submit = await app.inject({
      method: 'POST',
      url: `/api/registrations/seasons/${seasonId}/submit`,
      headers: { cookie: regStu.cookie, [CSRF_HEADER_NAME]: regStu.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: regStuVersion,
        idempotencyKey: 'reg_t44_submit_idem_01',
        personalEmail: 't44-reg-p@demo.invalid',
        contactNumber: '9876543210',
        permanentAddress: 'Synthetic Address',
        currentResumeUrl: regUrl,
        confirmedAccurate: true,
      },
    });
    expect(submit.statusCode).toBe(200);

    // Resume view sees REGISTRATION_SUBMIT automatically in history!
    const beforeUpdate = (
      await app.inject({
        method: 'GET',
        url: `/api/resumes/seasons/${seasonId}/me`,
        headers: { cookie: regStu.cookie },
      })
    ).json<{
      profile: {
        membershipVersion: number;
        currentResumeUrl: string;
        registrationSnapshotResumeUrl: string;
      };
      versions: Array<{ changeSource: string; resumeUrl: string }>;
    }>();
    expect(beforeUpdate.profile.currentResumeUrl).toBe(regUrl);
    expect(beforeUpdate.profile.registrationSnapshotResumeUrl).toBe(regUrl);
    expect(beforeUpdate.versions[0]).toMatchObject({ changeSource: 'REGISTRATION_SUBMIT', resumeUrl: regUrl });

    // Update current resume -> registration receipt snapshot stays frozen at v1, profile updates to v2!
    const update = await app.inject({
      method: 'PUT',
      url: `/api/resumes/seasons/${seasonId}/me`,
      headers: { cookie: regStu.cookie, [CSRF_HEADER_NAME]: regStu.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: beforeUpdate.profile.membershipVersion,
        idempotencyKey: 'res_t44_reg_update_001',
        resumeUrl: laterUrl,
        displayLabel: 'Updated After Registration',
      },
    });
    expect(update.statusCode).toBe(200);

    const regAfter = (
      await app.inject({
        method: 'GET',
        url: `/api/registrations/seasons/${seasonId}`,
        headers: { cookie: regStu.cookie },
      })
    ).json<{
      studentEditable: { currentResumeUrl: string };
      workflow: { submittedSnapshot: { submittedResumeUrl: string } };
    }>();
    expect(regAfter.studentEditable.currentResumeUrl).toBe(laterUrl);
    expect(regAfter.workflow.submittedSnapshot.submittedResumeUrl).toBe(regUrl);

    // Clearing current resume after registration submit must still preserve the non-null receipt snapshot
    const clearAfterReg = await app.inject({
      method: 'PUT',
      url: `/api/resumes/seasons/${seasonId}/me`,
      headers: { cookie: regStu.cookie, [CSRF_HEADER_NAME]: regStu.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedVersion: update.json<{ view: { profile: { membershipVersion: number } } }>().view.profile.membershipVersion,
        idempotencyKey: 'res_t44_reg_clear_001',
        resumeUrl: null,
        displayLabel: null,
      },
    });
    expect(clearAfterReg.statusCode).toBe(200);
    expect(
      clearAfterReg.json<{
        view: {
          profile: { currentResumeUrl: null; registrationSnapshotResumeUrl: string };
          versions: Array<{ resumeUrl: string | null; changeSource: string }>;
        };
      }>().view,
    ).toMatchObject({
      profile: {
        currentResumeUrl: null,
        registrationSnapshotResumeUrl: regUrl,
      },
    });
    const clearVersions = clearAfterReg.json<{
      view: { versions: Array<{ resumeUrl: string | null; changeSource: string }> };
    }>().view.versions;
    expect(clearVersions).toHaveLength(3);
    expect(clearVersions[0]).toMatchObject({ changeSource: 'PROFILE_CLEARED', resumeUrl: null });
    expect(clearVersions[1]).toMatchObject({ changeSource: 'PROFILE_UPDATE', resumeUrl: laterUrl });
    expect(clearVersions[2]).toMatchObject({ changeSource: 'REGISTRATION_SUBMIT', resumeUrl: regUrl });

    const regAfterClear = (
      await app.inject({
        method: 'GET',
        url: `/api/registrations/seasons/${seasonId}`,
        headers: { cookie: regStu.cookie },
      })
    ).json<{
      studentEditable: { currentResumeUrl: null };
      workflow: { submittedSnapshot: { submittedResumeUrl: string } };
    }>();
    expect(regAfterClear.studentEditable.currentResumeUrl).toBeNull();
    expect(regAfterClear.workflow.submittedSnapshot.submittedResumeUrl).toBe(regUrl);
    expect(regStuMemId).toBeTruthy();
  });

  it('serializes concurrent resume writes across Season Registration (draft/submit) and Resume Management', async () => {
    const [adm] = await migDb.db.select().from(users).where(eq(users.canonicalCode, 'USR-ADM01'));
    await migDb.db
      .insert(users)
      .values({
        canonicalCode: 'USR-T44-XEND',
        fullName: 'T44 Cross-Endpoint Race',
        institutionalEmail: 't44-xend@demo.invalid',
        isSyntheticDemo: true,
        status: 'ACTIVE',
      })
      .onConflictDoNothing({ target: users.canonicalCode });
    const [xUser] = await migDb.db.select().from(users).where(eq(users.canonicalCode, 'USR-T44-XEND'));

    await migDb.db
      .insert(externalIdentities)
      .values({
        userId: xUser!.id,
        idpIssuer: 'https://demo-idp.invalid',
        idpSubject: 'sso-t44-xend',
        hostedDomain: 'demo.invalid',
        emailVerified: true,
        boundByUserId: adm!.id,
      })
      .onConflictDoNothing();
    await migDb.db
      .insert(userRoleAssignments)
      .values({
        userId: xUser!.id,
        seasonId,
        role: 'STUDENT',
        canCreateDrives: false,
        assignedByUserId: adm!.id,
      })
      .onConflictDoNothing();
    await migDb.db
      .insert(seasonMemberships)
      .values({
        seasonId,
        userId: xUser!.id,
        rollNumber: '26T44XEND1',
        programmeType: 'B_TECH',
        programmeBranch: 'ECE',
        registrationStatus: 'COHORT_PRELOADED',
      })
      .onConflictDoNothing();
    const [xMem] = await migDb.db
      .select()
      .from(seasonMemberships)
      .where(and(eq(seasonMemberships.seasonId, seasonId), eq(seasonMemberships.userId, xUser!.id)));
    await migDb.db
      .insert(studentProfiles)
      .values({
        seasonMembershipId: xMem!.id,
        bonafideStatus: 'VERIFIED',
        bonafideVerifiedByUserId: adm!.id,
        bonafideVerifiedAt: new Date('2026-10-01T09:00:00.000Z'),
        registerRevision: 1,
      })
      .onConflictDoNothing({ target: studentProfiles.seasonMembershipId });

    const xStu = await loginAs('USR-T44-XEND', 'STUDENT');
    const draftUrl = 'https://drive.google.com/file/d/DEMO_XEND_DRAFT/view';
    const resumeUrl1 = 'https://drive.google.com/file/d/DEMO_XEND_PROF1/view';
    const submitUrl = 'https://drive.google.com/file/d/DEMO_XEND_SUBMIT/view';
    const resumeUrl2 = 'https://drive.google.com/file/d/DEMO_XEND_PROF2/view';

    // Race 1: Registration Draft vs. Resume Management PUT
    const [rDraft, rProf1] = await Promise.all([
      app.inject({
        method: 'PUT',
        url: `/api/registrations/seasons/${seasonId}/draft`,
        headers: { cookie: xStu.cookie, [CSRF_HEADER_NAME]: xStu.csrf, origin: WEB_ORIGIN },
        payload: {
          expectedVersion: xMem!.version,
          personalEmail: null,
          contactNumber: null,
          permanentAddress: null,
          currentResumeUrl: draftUrl,
        },
      }),
      app.inject({
        method: 'PUT',
        url: `/api/resumes/seasons/${seasonId}/me`,
        headers: { cookie: xStu.cookie, [CSRF_HEADER_NAME]: xStu.csrf, origin: WEB_ORIGIN },
        payload: {
          expectedVersion: xMem!.version,
          idempotencyKey: 'res_t44_xend_race_0001',
          resumeUrl: resumeUrl1,
          displayLabel: 'Profile Race 1',
        },
      }),
    ]);
    expect([rDraft.statusCode, rProf1.statusCode].sort((a, b) => a - b)).toEqual([200, 409]);

    const afterR1 = (
      await app.inject({
        method: 'GET',
        url: `/api/resumes/seasons/${seasonId}/me`,
        headers: { cookie: xStu.cookie },
      })
    ).json<{
      profile: { membershipVersion: number; currentResumeUrl: string };
      versions: Array<{ versionNumber: number; resumeUrl: string }>;
    }>();
    expect(afterR1.versions).toHaveLength(1);
    expect(afterR1.versions[0]?.resumeUrl).toBe(afterR1.profile.currentResumeUrl);
    expect([draftUrl, resumeUrl1]).toContain(afterR1.profile.currentResumeUrl);

    // Race 2: Registration Submit vs. Resume Management PUT
    const [rSubmit, rProf2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/registrations/seasons/${seasonId}/submit`,
        headers: { cookie: xStu.cookie, [CSRF_HEADER_NAME]: xStu.csrf, origin: WEB_ORIGIN },
        payload: {
          expectedVersion: afterR1.profile.membershipVersion,
          idempotencyKey: 'reg_t44_xend_submit_01',
          personalEmail: 't44-xend-p@demo.invalid',
          contactNumber: '9876543211',
          permanentAddress: 'Synthetic Address',
          currentResumeUrl: submitUrl,
          confirmedAccurate: true,
        },
      }),
      app.inject({
        method: 'PUT',
        url: `/api/resumes/seasons/${seasonId}/me`,
        headers: { cookie: xStu.cookie, [CSRF_HEADER_NAME]: xStu.csrf, origin: WEB_ORIGIN },
        payload: {
          expectedVersion: afterR1.profile.membershipVersion,
          idempotencyKey: 'res_t44_xend_race_0002',
          resumeUrl: resumeUrl2,
          displayLabel: 'Profile Race 2',
        },
      }),
    ]);
    expect([rSubmit.statusCode, rProf2.statusCode].sort((a, b) => a - b)).toEqual([200, 409]);

    const afterR2 = (
      await app.inject({
        method: 'GET',
        url: `/api/resumes/seasons/${seasonId}/me`,
        headers: { cookie: xStu.cookie },
      })
    ).json<{
      profile: {
        currentResumeUrl: string;
        registrationSnapshotResumeUrl: string | null;
      };
      versions: Array<{ versionNumber: number; resumeUrl: string }>;
    }>();
    expect(afterR2.versions).toHaveLength(2);
    expect(afterR2.versions[0]?.resumeUrl).toBe(afterR2.profile.currentResumeUrl);
    if (rSubmit.statusCode === 200) {
      expect(afterR2.profile.currentResumeUrl).toBe(submitUrl);
      expect(afterR2.profile.registrationSnapshotResumeUrl).toBe(submitUrl);
    } else {
      expect(afterR2.profile.currentResumeUrl).toBe(resumeUrl2);
      expect(afterR2.profile.registrationSnapshotResumeUrl).toBeNull();
    }
  });
});
