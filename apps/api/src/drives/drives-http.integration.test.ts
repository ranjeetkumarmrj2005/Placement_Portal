import 'reflect-metadata';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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
  buildSyntheticPdfBuffer,
  completedRoundResults,
  createDatabaseClient,
  driveAssignments,
  driveRoleDeadlineHistory,
  driveRoleRevisions,
  driveRoles,
  drives,
  eq,
  externalIdentities,
  logicalNotifications,
  notificationBatches,
  participationDecisions,
  placementSeasons,
  recruitmentRounds,
  rosterEntries,
  rosterRevisionMembers,
  rosterRevisions,
  seasonMemberships,
  userRoleAssignments,
  users,
  verifiedOffers,
  type DatabaseClient,
} from '@placemd/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AccessGuard } from '../../dist/auth/access.guard.js';
import { AuthController } from '../../dist/auth/auth.controller.js';
import { AuthorizationService } from '../../dist/auth/authorization.service.js';
import { registerPrivateCachePolicy } from '../../dist/auth/cache-policy.js';
import { ApiExceptionFilter } from '../../dist/auth/errors.js';
import { SessionService } from '../../dist/auth/session.service.js';
import { DrivesController } from '../../dist/drives/drives.controller.js';
import { DrivesService } from '../../dist/drives/drives.service.js';
import {
  PdfStorageService,
  registerPdfBodyParser,
} from '../../dist/drives/pdf-storage.service.js';
import { loadApiEnv } from '../../dist/env.js';
import { API_ENV_TOKEN, DB_CLIENT_TOKEN } from '../../dist/tokens.js';

function getCookie(headers: Record<string, string | string[] | undefined>): string {
  const raw = headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const hit = list.find((item) => item.startsWith(`${SESSION_COOKIE_NAME_DEV}=`));
  if (!hit) throw new Error('Missing dev session cookie');
  return `${SESSION_COOKIE_NAME_DEV}=${hit.slice(SESSION_COOKIE_NAME_DEV.length + 1).split(';')[0] ?? ''}`;
}

function sha256(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

describe('Task 5.1 Drives directory, lifecycle, cross-drive RBAC & selective cancel HTTP suite', () => {
  const migratorUrl = process.env.TEST_MIGRATOR_DATABASE_URL;
  const appUrl = process.env.TEST_APP_DATABASE_URL;
  if (!migratorUrl || !appUrl) {
    throw new Error('FAIL_CLOSED: TEST_MIGRATOR_DATABASE_URL and TEST_APP_DATABASE_URL required.');
  }

  const WEB_ORIGIN = 'http://127.0.0.1:5173';
  const FUTURE_ISO_1 = '2027-06-15T12:30:00.000Z';
  const FUTURE_ISO_2 = '2027-06-20T12:30:00.000Z';

  let app: NestFastifyApplication;
  let appDb: DatabaseClient;
  let migDb: DatabaseClient;
  let tempDocRoot = '';

  let season26Id = '';
  let seasonHistId = '';
  let histDriveId = '';
  let admId = '';
  let c02Id = '';
  let c03Id = '';
  let c04Id = '';
  let c05Id = '';
  let c09Id = '';
  let s01UserId = '';
  let s01MemId = '';
  let s11UserId = '';
  let s11MemId = '';
  let selfDriveId = '';

  async function loginAs(
    canonicalCode: string,
    activeRoleContext: 'STUDENT' | 'COORDINATOR' | 'ADMIN',
  ) {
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

    tempDocRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'placemd-t51-pdfs-'));
    const env = loadApiEnv({
      NODE_ENV: 'test',
      APP_MODE: 'demo',
      ENABLE_DEV_AUTH: 'true',
      WEB_ORIGIN,
      SESSION_CSRF_SECRET: 'test-t51-csrf-secret-key-at-least-32-chars!!',
      APP_DATABASE_URL: appUrl,
      DOCUMENT_STORAGE_ROOT: tempDocRoot,
    });

    class DrivesTestModule {}
    Module({
      controllers: [AuthController, DrivesController],
      providers: [
        { provide: API_ENV_TOKEN, useValue: env },
        { provide: DB_CLIENT_TOKEN, useValue: appDb },
        SessionService,
        AuthorizationService,
        AccessGuard,
        PdfStorageService,
        DrivesService,
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    })(DrivesTestModule);

    app = await NestFactory.create<NestFastifyApplication>(
      DrivesTestModule,
      new FastifyAdapter({ trustProxy: false }),
      { logger: false },
    );
    app.setGlobalPrefix('api');
    await app.register(fastifyCookie);
    registerPrivateCachePolicy(app.getHttpAdapter().getInstance());
    registerPdfBodyParser(app.getHttpAdapter().getInstance());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    // Load seeded canonical identities & season
    const [season26] = await migDb.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2026-27'));
    season26Id = season26!.id;

    const loadUser = async (code: string) => {
      const [u] = await migDb.db.select().from(users).where(eq(users.canonicalCode, code));
      return u!;
    };
    admId = (await loadUser('USR-ADM01')).id;
    const s01 = await loadUser('USR-S01');
    s01UserId = s01.id;

    const [s01Mem] = await migDb.db
      .select()
      .from(seasonMemberships)
      .where(and(eq(seasonMemberships.seasonId, season26Id), eq(seasonMemberships.userId, s01UserId)));
    s01MemId = s01Mem!.id;

    // Create fully isolated coordinators & dual-role student-coordinator so parallel Vitest files never collide
    for (const extra of [
      { code: 'USR-T51-C02', name: 'T51 Primary Coordinator', email: 't51-c02@demo.invalid', sub: 'sso-t51-c02' },
      { code: 'USR-T51-C03', name: 'T51 View Coordinator', email: 't51-c03@demo.invalid', sub: 'sso-t51-c03' },
      { code: 'USR-T51-C04', name: 'T51 Peer Coordinator', email: 't51-c04@demo.invalid', sub: 'sso-t51-c04' },
      { code: 'USR-T51-C05', name: 'T51 Third Coordinator', email: 't51-c05@demo.invalid', sub: 'sso-t51-c05' },
      { code: 'USR-T51-S11', name: 'T51 Dual-Role Student', email: 't51-s11@demo.invalid', sub: 'sso-t51-s11' },
    ]) {
      await migDb.db
        .insert(users)
        .values({
          canonicalCode: extra.code,
          fullName: extra.name,
          institutionalEmail: extra.email,
          isSyntheticDemo: true,
          status: 'ACTIVE',
        })
        .onConflictDoNothing({ target: users.canonicalCode });
      const u = await loadUser(extra.code);
      await migDb.db
        .insert(externalIdentities)
        .values({
          userId: u.id,
          idpIssuer: 'https://demo-idp.invalid',
          idpSubject: extra.sub,
          hostedDomain: 'demo.invalid',
          emailVerified: true,
          boundByUserId: admId,
        })
        .onConflictDoNothing();
      await migDb.db
        .insert(userRoleAssignments)
        .values({
          userId: u.id,
          seasonId: season26Id,
          role: 'COORDINATOR',
          canCreateDrives: true,
          assignedByUserId: admId,
        })
        .onConflictDoNothing();
    }
    c02Id = (await loadUser('USR-T51-C02')).id;
    c03Id = (await loadUser('USR-T51-C03')).id;
    c04Id = (await loadUser('USR-T51-C04')).id;
    c05Id = (await loadUser('USR-T51-C05')).id;
    s11UserId = (await loadUser('USR-T51-S11')).id;
    await migDb.db
      .insert(userRoleAssignments)
      .values({
        userId: s11UserId,
        seasonId: season26Id,
        role: 'STUDENT',
        canCreateDrives: false,
        assignedByUserId: admId,
      })
      .onConflictDoNothing();
    await migDb.db
      .insert(seasonMemberships)
      .values({
        seasonId: season26Id,
        userId: s11UserId,
        rollNumber: '26T51S11',
        programmeType: 'B_TECH',
        programmeBranch: 'CSE',
        registrationStatus: 'VERIFIED_ACTIVE',
        registeredAt: new Date(),
      })
      .onConflictDoNothing();
    const [s11Mem] = await migDb.db
      .select()
      .from(seasonMemberships)
      .where(and(eq(seasonMemberships.seasonId, season26Id), eq(seasonMemberships.userId, s11UserId)));
    s11MemId = s11Mem!.id;

    // Archived historical season (> 1 year old) with DEACTIVATED former coordinator
    await migDb.db
      .insert(placementSeasons)
      .values({
        code: '2024-25-T51',
        name: 'Historical Season 2024-25 (T51)',
        status: 'ARCHIVED',
        startsAt: new Date('2024-07-01T00:00:00.000Z'),
        endsAt: new Date('2025-06-30T23:59:59.000Z'),
      })
      .onConflictDoNothing({ target: placementSeasons.code });
    const [histSeason] = await migDb.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2024-25-T51'));
    seasonHistId = histSeason!.id;

    await migDb.db
      .insert(users)
      .values({
        canonicalCode: 'USR-T51-C09',
        fullName: 'Former Coordinator T51',
        institutionalEmail: 't51-c09@demo.invalid',
        isSyntheticDemo: true,
        status: 'DEACTIVATED',
      })
      .onConflictDoNothing({ target: users.canonicalCode });
    c09Id = (await loadUser('USR-T51-C09')).id;

    const [histDrive] = await migDb.db
      .insert(drives)
      .values({
        driveCode: 'DRV-T51-HIST',
        seasonId: seasonHistId,
        companyName: 'Legacy Corp T51',
        recruiterContactEmail: 'secret-hist@legacy-demo.invalid',
        recruiterContactPhone: '+91-11-5550-9999',
        supportingRefUrl: 'https://legacy-demo.invalid/private-jd',
        status: 'PUBLISHED',
        createdByUserId: c09Id,
      })
      .onConflictDoNothing({ target: drives.driveCode })
      .returning();
    const loadedHistDrive =
      histDrive ??
      (await migDb.db.select().from(drives).where(eq(drives.driveCode, 'DRV-T51-HIST')))[0]!;
    histDriveId = loadedHistDrive.id;

    await migDb.db
      .insert(driveRoles)
      .values({
        roleCode: 'ROLE-T51-HIST-01',
        driveId: histDriveId,
        seasonId: seasonHistId,
        title: 'Former Systems Role',
        description: 'Historical closed role.',
        locations: ['Delhi'],
        jobType: 'FTE',
        ctcDisclosureStatus: 'DISCLOSED',
        annualCtcInr: '1100000.00',
        status: 'CLOSED',
        publishedAt: new Date('2025-01-10T09:00:00.000Z'),
        closedAt: new Date('2025-01-25T12:30:00.000Z'),
        closedByUserId: c09Id,
        closeReason: 'Season completed.',
      })
      .onConflictDoNothing({ target: driveRoles.roleCode });

    // Dual-role USR-S11 self-participant drive
    const [selfDrive] = await migDb.db
      .insert(drives)
      .values({
        driveCode: 'DRV-T51-SELF',
        seasonId: season26Id,
        companyName: 'ConflictTest Cloud',
        recruiterContactEmail: 'secret-self@conflict-demo.invalid',
        recruiterContactPhone: '+91-11-5550-8888',
        supportingRefUrl: 'https://conflict-demo.invalid/internal-notes',
        status: 'DRAFT',
        createdByUserId: admId,
      })
      .onConflictDoNothing({ target: drives.driveCode })
      .returning();
    selfDriveId = (
      selfDrive ??
      (await migDb.db.select().from(drives).where(eq(drives.driveCode, 'DRV-T51-SELF')))[0]!
    ).id;
    await migDb.db
      .insert(driveAssignments)
      .values({
        driveId: selfDriveId,
        userId: s11UserId,
        scope: 'FULL_COORDINATOR',
        status: 'ACTIVE',
        assignedByUserId: admId,
      })
      .onConflictDoNothing();
    const [selfRole] = await migDb.db
      .insert(driveRoles)
      .values({
        roleCode: 'ROLE-T51-SELF-01',
        driveId: selfDriveId,
        seasonId: season26Id,
        title: 'Cloud Candidate Role',
        description: 'Draft role with S11 participating.',
        locations: ['Bengaluru'],
        jobType: 'FTE',
        ctcDisclosureStatus: 'DISCLOSED',
        annualCtcInr: '1400000.00',
        status: 'DRAFT',
      })
      .onConflictDoNothing({ target: driveRoles.roleCode })
      .returning();
    const loadedSelfRole =
      selfRole ??
      (await migDb.db.select().from(driveRoles).where(eq(driveRoles.roleCode, 'ROLE-T51-SELF-01')))[0]!;
    await migDb.db
      .insert(rosterEntries)
      .values({
        seasonId: season26Id,
        driveRoleId: loadedSelfRole.id,
        seasonMembershipId: s11MemId,
        status: 'ELIGIBLE_APPROVED',
        sourceRegisterRev: 1,
      })
      .onConflictDoNothing();
  });

  afterAll(async () => {
    await app?.close();
    await appDb?.pool.end();
    await migDb?.pool.end();
    if (tempDocRoot) {
      await fs.rm(tempDocRoot, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('denies students access to the central recruitment directory and mutations', async () => {
    const s01 = await loginAs('USR-S01', 'STUDENT');
    const listRes = await app.inject({
      method: 'GET',
      url: '/api/drives',
      headers: { cookie: s01.cookie },
    });
    expect(listRes.statusCode).toBe(403);

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/drives/${histDriveId}`,
      headers: { cookie: s01.cookie },
    });
    expect(detailRes.statusCode).toBe(403);

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/drives',
      headers: { cookie: s01.cookie, [CSRF_HEADER_NAME]: s01.csrf },
      payload: { seasonId: season26Id, companyName: 'Student Sneak' },
    });
    expect(createRes.statusCode).toBe(403);
  });

  it('allows cross-season (>1 yr) read-only directory access while hiding confidential contacts, preserving deactivated attribution, and blocking writes', async () => {
    const c03 = await loginAs('USR-T51-C03', 'COORDINATOR');

    const histList = await app.inject({
      method: 'GET',
      url: '/api/drives?view=historical',
      headers: { cookie: c03.cookie },
    });
    expect(histList.statusCode).toBe(200);
    const items = histList.json<{ items: Array<{ id: string; canManage: boolean }> }>().items;
    expect(items.some((d) => d.id === histDriveId && d.canManage === false)).toBe(true);

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/drives/${histDriveId}`,
      headers: { cookie: c03.cookie },
    });
    expect(detailRes.statusCode).toBe(200);
    const detail = detailRes.json<{
      confidentialContactsVisible: boolean;
      recruiterContactEmail: string | null;
      recruiterContactPhone: string | null;
      supportingRefUrl: string | null;
      canManage: boolean;
      createdByName: string;
      createdByStatus: string;
    }>();
    expect(detail.confidentialContactsVisible).toBe(false);
    expect(detail.recruiterContactEmail).toBeNull();
    expect(detail.recruiterContactPhone).toBeNull();
    expect(detail.supportingRefUrl).toBeNull();
    expect(detail.canManage).toBe(false);
    expect(detail.createdByName).toBe('Former Coordinator T51');
    expect(detail.createdByStatus).toBe('DEACTIVATED');

    // Every write attempt by unassigned cross-season coordinator MUST fail 403 & audit denial
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/drives/${histDriveId}`,
      headers: { cookie: c03.cookie, [CSRF_HEADER_NAME]: c03.csrf },
      payload: { expectedVersion: 1, companyName: 'Unauthorized Rename' },
    });
    expect(patchRes.statusCode).toBe(403);
    expect(patchRes.json<{ code: string }>().code).toBe('CROSS_SEASON_ACCESS_FORBIDDEN');

    const denials = await migDb.db
      .select()
      .from(auditEvents)
      .where(
        and(
          eq(auditEvents.actorUserId, c03Id),
          eq(auditEvents.action, 'CROSS_SEASON_MANAGE_DENIED'),
        ),
      );
    expect(denials.length).toBeGreaterThanOrEqual(1);
  });

  it('enforces dual-role self-participant conflict hiding peer data, notifications, and confidential contacts (A2/Q13)', async () => {
    const s11Coord = await loginAs('USR-T51-S11', 'COORDINATOR');

    const detailRes = await app.inject({
      method: 'GET',
      url: `/api/drives/${selfDriveId}`,
      headers: { cookie: s11Coord.cookie },
    });
    expect(detailRes.statusCode).toBe(200);
    const detail = detailRes.json<{
      isSelfParticipant: boolean;
      peerDataHiddenForSelfConflict: boolean;
      canManage: boolean;
      confidentialContactsVisible: boolean;
      recruiterContactEmail: string | null;
      cancellationNotifications: unknown[];
    }>();
    expect(detail.isSelfParticipant).toBe(true);
    expect(detail.peerDataHiddenForSelfConflict).toBe(true);
    expect(detail.canManage).toBe(false);
    expect(detail.confidentialContactsVisible).toBe(false);
    expect(detail.recruiterContactEmail).toBeNull();
    expect(detail.cancellationNotifications).toEqual([]);

    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/drives/${selfDriveId}`,
      headers: { cookie: s11Coord.cookie, [CSRF_HEADER_NAME]: s11Coord.csrf },
      payload: { expectedVersion: 1, driveTitle: 'Self Edit Blocked' },
    });
    expect(patchRes.statusCode).toBe(403);
    expect(patchRes.json<{ code: string }>().code).toBe('CONFLICT_OF_INTEREST_DRIVE_LOCK');
  });

  it('handles concurrent idempotent createDrive, VIEW_ONLY vs dual FULL_COORDINATOR, A3 publish matrix, deadline history, and selective cancel', async () => {
    const c02 = await loginAs('USR-T51-C02', 'COORDINATOR');
    const c03 = await loginAs('USR-T51-C03', 'COORDINATOR');
    const c04 = await loginAs('USR-T51-C04', 'COORDINATOR');
    const adm = await loginAs('USR-ADM01', 'ADMIN');

    // 1. Concurrent idempotent createDrive with same key
    const idemKey = `t51-idem-${crypto.randomUUID()}`;
    const createBody = {
      seasonId: season26Id,
      companyName: 'Orbit Labs T51',
      driveTitle: 'Platform & Research Hiring',
      allowMultipleRoles: true,
      idempotencyKey: idemKey,
    };
    const [rA, rB] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/drives',
        headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
        payload: createBody,
      }),
      app.inject({
        method: 'POST',
        url: '/api/drives',
        headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
        payload: createBody,
      }),
    ]);
    expect(rA.statusCode).toBe(200);
    expect(rB.statusCode).toBe(200);
    const idA = rA.json<{ drive: { id: string; version: number }; idempotentReplay: boolean }>().drive.id;
    const idB = rB.json<{ drive: { id: string }; idempotentReplay: boolean }>().drive.id;
    expect(idA).toBe(idB);
    expect([rA.json().idempotentReplay, rB.json().idempotentReplay].sort()).toEqual([false, true]);

    // Conflicting payload with same idempotencyKey -> 409
    const conflictCreate = await app.inject({
      method: 'POST',
      url: '/api/drives',
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: { ...createBody, companyName: 'Different Corp' },
    });
    expect(conflictCreate.statusCode).toBe(409);
    expect(conflictCreate.json<{ code: string }>().code).toBe('IDEMPOTENCY_CONFLICT');

    // 2. Admin assigns C03 VIEW_ONLY and C04 FULL_COORDINATOR
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/drives/${idA}/assignments`,
          headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf },
          payload: { userId: c03Id, scope: 'VIEW_ONLY' },
        })
      ).statusCode,
    ).toBe(200);
    const assignC04 = await app.inject({
      method: 'POST',
      url: `/api/drives/${idA}/assignments`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf },
      payload: { userId: c04Id, scope: 'FULL_COORDINATOR' },
    });
    expect(assignC04.statusCode).toBe(200);

    // VIEW_ONLY cannot mutate -> 403
    const viewOnlyPatch = await app.inject({
      method: 'PATCH',
      url: `/api/drives/${idA}`,
      headers: { cookie: c03.cookie, [CSRF_HEADER_NAME]: c03.csrf },
      payload: { expectedVersion: 1, driveTitle: 'Blocked' },
    });
    expect(viewOnlyPatch.statusCode).toBe(403);
    expect(viewOnlyPatch.json<{ code: string }>().code).toBe('VIEW_ONLY_ASSIGNMENT_FORBIDDEN');

    // Equal peer FULL_COORDINATOR (C04) can create roles & add recruiter contact
    const roleUndiscRes = await app.inject({
      method: 'POST',
      url: `/api/drives/${idA}/roles`,
      headers: { cookie: c04.cookie, [CSRF_HEADER_NAME]: c04.csrf },
      payload: {
        title: 'Undisclosed FTE Engineer',
        description: 'FTE role pending compensation disclosure.',
        locations: ['Bengaluru'],
        jobType: 'FTE',
        ctcDisclosureStatus: 'UNDISCLOSED',
        annualCtcInr: null,
        stipendDisclosureStatus: 'NOT_SET',
        monthlyStipendInr: null,
        cutoffAtUtc: FUTURE_ISO_1,
      },
    });
    expect(roleUndiscRes.statusCode).toBe(200);
    const undiscRole = roleUndiscRes.json<{ roles: Array<{ id: string; version: number; title: string; requiresManualEligibilityAdvisory: boolean }> }>().roles[0]!;
    expect(undiscRole.requiresManualEligibilityAdvisory).toBe(true);

    // Publish without recruiter contact -> 422
    const noContactPub = await app.inject({
      method: 'POST',
      url: `/api/drives/${idA}/roles/${undiscRole.id}/publish`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: {
        expectedVersion: undiscRole.version,
        confirmedReviewed: true,
        acknowledgeUndisclosedFtePolicy: true,
      },
    });
    expect(noContactPub.statusCode).toBe(422);

    // Add recruiter email via C02
    const addContact = await app.inject({
      method: 'PATCH',
      url: `/api/drives/${idA}`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: { expectedVersion: 1, recruiterContactEmail: 'campus@orbit-t51.invalid' },
    });
    expect(addContact.statusCode).toBe(200);

    // Publish undisclosed FTE WITHOUT ack -> 422 UNDISCLOSED_FTE_ACK_REQUIRED
    const noAckPub = await app.inject({
      method: 'POST',
      url: `/api/drives/${idA}/roles/${undiscRole.id}/publish`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: { expectedVersion: undiscRole.version, confirmedReviewed: true },
    });
    expect(noAckPub.statusCode).toBe(422);
    expect(noAckPub.json<{ code: string }>().code).toBe('UNDISCLOSED_FTE_ACK_REQUIRED');

    // Publish undisclosed FTE WITH ack -> 200 (zero auto notifications)
    const pubOk = await app.inject({
      method: 'POST',
      url: `/api/drives/${idA}/roles/${undiscRole.id}/publish`,
      headers: { cookie: c04.cookie, [CSRF_HEADER_NAME]: c04.csrf },
      payload: {
        expectedVersion: undiscRole.version,
        confirmedReviewed: true,
        acknowledgeUndisclosedFtePolicy: true,
      },
    });
    expect(pubOk.statusCode).toBe(200);
    const pubRole = pubOk.json<{ roles: Array<{ id: string; status: string; version: number }> }>().roles.find((r) => r.id === undiscRole.id)!;
    expect(pubRole.status).toBe('PUBLISHED_OPEN');

    // Stale expectedVersion -> 409 VERSION_CONFLICT
    const staleUpdate = await app.inject({
      method: 'PATCH',
      url: `/api/drives/${idA}/roles/${undiscRole.id}`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: { expectedVersion: pubRole.version - 1, title: 'Stale Write' },
    });
    expect(staleUpdate.statusCode).toBe(409);
    expect(staleUpdate.json<{ code: string }>().code).toBe('VERSION_CONFLICT');

    // 3. Verify unpaid Internship (0.00) & Internship+PPO & Internship+FTE rules via API
    const intZeroRes = await app.inject({
      method: 'POST',
      url: `/api/drives/${idA}/roles`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: {
        title: 'Unpaid Research Intern',
        description: 'Zero-stipend academic internship.',
        locations: ['New Delhi'],
        jobType: 'INTERNSHIP',
        ctcDisclosureStatus: 'NOT_SET',
        annualCtcInr: null,
        stipendDisclosureStatus: 'DISCLOSED',
        monthlyStipendInr: '0.00',
        cutoffAtUtc: FUTURE_ISO_1,
      },
    });
    expect(intZeroRes.statusCode).toBe(200);
    const intZeroRole = intZeroRes.json<{ roles: Array<{ id: string; version: number; title: string }> }>().roles.find((r) => r.title === 'Unpaid Research Intern')!;
    const pubZero = await app.inject({
      method: 'POST',
      url: `/api/drives/${idA}/roles/${intZeroRole.id}/publish`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: { expectedVersion: intZeroRole.version, confirmedReviewed: true },
    });
    expect(pubZero.statusCode).toBe(200);

    // 4. Deadline change invalidates unsent EMAIL reminder & keeps ACCEPTED_BY_PROVIDER
    await migDb.db.insert(logicalNotifications).values([
      {
        businessEventId: undiscRole.id,
        eventType: 'DEADLINE_REMINDER',
        eventRevision: 1,
        recipientUserId: s01UserId,
        channel: 'EMAIL',
        idempotencyKey: sha256(`unsent-dl-${undiscRole.id}`),
        payloadSha256: sha256('unsent'),
        subjectTemplateKey: 'reminder_v1',
        safeBodyPreview: 'Unsent reminder',
        status: 'PENDING_DISPATCH',
      },
      {
        businessEventId: undiscRole.id,
        eventType: 'DEADLINE_REMINDER',
        eventRevision: 1,
        recipientUserId: s11UserId,
        channel: 'EMAIL',
        idempotencyKey: sha256(`sent-dl-${undiscRole.id}`),
        payloadSha256: sha256('sent'),
        subjectTemplateKey: 'reminder_v1',
        safeBodyPreview: 'Already sent reminder',
        status: 'ACCEPTED_BY_PROVIDER',
        providerMessageId: 'msg-t51-sent-01',
      },
    ]);

    const dlRes = await app.inject({
      method: 'POST',
      url: `/api/drives/${idA}/roles/${undiscRole.id}/deadline`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: {
        expectedVersion: pubRole.version,
        newCutoffAtUtc: FUTURE_ISO_2,
        reason: 'Recruiter requested five-day extension.',
      },
    });
    expect(dlRes.statusCode).toBe(200);
    const dlHist = await migDb.db
      .select()
      .from(driveRoleDeadlineHistory)
      .where(eq(driveRoleDeadlineHistory.driveRoleId, undiscRole.id));
    expect(dlHist).toHaveLength(2);
    const [unsentAfterDl] = await migDb.db
      .select()
      .from(logicalNotifications)
      .where(eq(logicalNotifications.idempotencyKey, sha256(`unsent-dl-${undiscRole.id}`)));
    const [sentAfterDl] = await migDb.db
      .select()
      .from(logicalNotifications)
      .where(eq(logicalNotifications.idempotencyKey, sha256(`sent-dl-${undiscRole.id}`)));
    expect(unsentAfterDl?.status).toBe('CANCELLED_OBSOLETE');
    expect(sentAfterDl?.status).toBe('ACCEPTED_BY_PROVIDER');

    // 5. Selective Role Cancel preserves published results & verified offers (flagged!),
    //    cancels LOCKED_CLOSED app, unstarted round, participation & unsent email,
    //    and emits idempotent DRIVE_CANCELLATION notices.
    const [revRow] = await migDb.db.transaction(async (tx) => {
      const [r] = await tx
        .insert(rosterRevisions)
        .values({
          seasonId: season26Id,
          driveRoleId: undiscRole.id,
          revisionNo: 1,
          sourceRevision: 'T51-CANCEL-REV-1',
          sourcePreparedAt: new Date(),
          normalizedSetHash: sha256('26DEMO001'),
          approvedCount: 1,
          addedCount: 1,
          isFinalized: false,
          approvedByUserId: admId,
        })
        .returning();
      await tx.insert(rosterRevisionMembers).values({
        rosterRevisionId: r!.id,
        seasonId: season26Id,
        driveRoleId: undiscRole.id,
        seasonMembershipId: s01MemId,
        rollNumberSnapshot: '26DEMO001',
      });
      await tx.update(rosterRevisions).set({ isFinalized: true }).where(eq(rosterRevisions.id, r!.id));
      return [r!];
    });
    const [lockedApp] = await migDb.db
      .insert(applications)
      .values({
        seasonId: season26Id,
        driveId: idA,
        driveRoleId: undiscRole.id,
        seasonMembershipId: s01MemId,
        receiptCode: `APP-T51-LOCK-${crypto.randomBytes(2).toString('hex')}`,
        status: 'LOCKED_CLOSED',
        activeVersionNo: 1,
        submittedAt: new Date(),
      })
      .returning();
    await migDb.db.insert(applicationVersions).values({
      applicationId: lockedApp!.id,
      driveRoleId: undiscRole.id,
      versionNumber: 1,
      rosterRevisionId: revRow.id,
      submittedResumeUrl: 'https://demo.invalid/resumes/s01-a.pdf',
      snapshotRollNumber: '26DEMO001',
      snapshotFullName: 'S01 Demo Student',
      snapshotInstitutionalEmail: 's01@demo.invalid',
      snapshotBranch: 'CSE',
      snapshotCgpaLatest: '8.62',
      snapshotHasActiveBacklog: false,
      submittedAt: new Date(),
    });
    const [roundPub] = await migDb.db
      .insert(recruitmentRounds)
      .values({
        driveRoleId: undiscRole.id,
        roundCode: 'R1',
        orderIndex: 1,
        title: 'Published Screening',
        roundType: 'SCREENING',
        isFinal: false,
        status: 'PUBLISHED',
      })
      .returning();
    const [roundUnstarted] = await migDb.db
      .insert(recruitmentRounds)
      .values({
        driveRoleId: undiscRole.id,
        roundCode: 'R2',
        orderIndex: 2,
        title: 'Unstarted Interview',
        roundType: 'INTERMEDIATE',
        isFinal: true,
        status: 'CONFIGURED',
      })
      .returning();
    const [pubResult] = await migDb.db
      .insert(completedRoundResults)
      .values({
        roundId: roundPub!.id,
        driveRoleId: undiscRole.id,
        applicationId: lockedApp!.id,
        seasonMembershipId: s01MemId,
        outcome: 'QUALIFIED_FOR_NEXT',
        publishedByUserId: admId,
        publishedAt: new Date(),
      })
      .returning();
    const [partRow] = await migDb.db
      .insert(participationDecisions)
      .values({
        driveRoleId: undiscRole.id,
        roundId: roundUnstarted!.id,
        sourceRoundResultId: pubResult!.id,
        seasonMembershipId: s01MemId,
        participationStatus: 'CONFIRMED',
        respondedAt: new Date(),
      })
      .returning();
    const [offerRow] = await migDb.db
      .insert(verifiedOffers)
      .values({
        offerCode: `OFR-T51-${crypto.randomBytes(2).toString('hex')}`,
        seasonId: season26Id,
        seasonMembershipId: s01MemId,
        driveId: idA,
        driveRoleId: undiscRole.id,
        companyName: 'Orbit Labs T51',
        jobType: 'FTE',
        annualCtcInr: '1500000.00',
        evidenceRef: 'EV-T51-01',
        verifiedByUserId: admId,
        verifiedAt: new Date(),
        writebackIdempotencyKey: `WB-T51-${crypto.randomUUID()}`,
      })
      .returning();

    const dlVer = dlRes.json<{ roles: Array<{ id: string; version: number }> }>().roles.find((r) => r.id === undiscRole.id)!.version;
    const impactRes = await app.inject({
      method: 'GET',
      url: `/api/drives/${idA}/roles/${undiscRole.id}/cancellation-impact`,
      headers: { cookie: c02.cookie },
    });
    expect(impactRes.statusCode).toBe(200);
    expect(impactRes.json<{ lockedApplicationsToCancel: number; verifiedOffersPreservedAndFlagged: number; publishedRoundResultsPreserved: number }>()).toMatchObject({
      lockedApplicationsToCancel: 1,
      verifiedOffersPreservedAndFlagged: 1,
      publishedRoundResultsPreserved: 1,
    });

    const cancelRes = await app.inject({
      method: 'POST',
      url: `/api/drives/${idA}/roles/${undiscRole.id}/cancel`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: {
        expectedVersion: dlVer,
        reason: 'Role cancelled by recruiter; verify selective history preservation.',
        confirmedCascade: true,
      },
    });
    expect(cancelRes.statusCode).toBe(200);

    const [appAfter] = await migDb.db.select().from(applications).where(eq(applications.id, lockedApp!.id));
    const [roundAfter] = await migDb.db.select().from(recruitmentRounds).where(eq(recruitmentRounds.id, roundUnstarted!.id));
    const [partAfter] = await migDb.db.select().from(participationDecisions).where(eq(participationDecisions.id, partRow!.id));
    const [resAfter] = await migDb.db.select().from(completedRoundResults).where(eq(completedRoundResults.id, pubResult!.id));
    const [offerAfter] = await migDb.db.select().from(verifiedOffers).where(eq(verifiedOffers.id, offerRow!.id));
    const batches = await migDb.db.select().from(notificationBatches).where(eq(notificationBatches.driveRoleId, undiscRole.id));
    const roleRevs = await migDb.db.select().from(driveRoleRevisions).where(eq(driveRoleRevisions.driveRoleId, undiscRole.id));

    expect(appAfter?.status).toBe('CANCELLED_BY_DRIVE');
    expect(roundAfter?.status).toBe('CANCELLED');
    expect(partAfter?.participationStatus).toBe('CANCELLED_BY_DRIVE');
    expect(resAfter?.outcome).toBe('QUALIFIED_FOR_NEXT');
    expect(offerAfter?.driveCancelledReviewFlag).toBe(true);
    expect(batches).toHaveLength(1);
    expect(batches[0]?.batchType).toBe('DRIVE_CANCELLATION');
    expect(batches[0]?.recipientCount).toBe(1);
    expect(batches[0]?.inAppCount).toBe(1);
    expect(batches[0]?.emailCount).toBe(1);
    expect(roleRevs.length).toBeGreaterThanOrEqual(4); // CREATED, PUBLISHED, DEADLINE_CHANGED, CANCELLED

    // Second role in the same drive remains PUBLISHED_OPEN (selective role cancel)
    const zeroAfter = cancelRes.json<{ drive: { roles: Array<{ id: string; status: string }> } }>().drive.roles.find((r) => r.id === intZeroRole.id)!;
    expect(zeroAfter.status).toBe('PUBLISHED_OPEN');

    // Manual close on second role succeeds & blocks bare reopen without future deadline extension
    const closeRes = await app.inject({
      method: 'POST',
      url: `/api/drives/${idA}/roles/${intZeroRole.id}/close`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: {
        expectedVersion: pubZero.json<{ roles: Array<{ id: string; version: number }> }>().roles.find((r) => r.id === intZeroRole.id)!.version,
        reason: 'Manual intake close verified.',
      },
    });
    expect(closeRes.statusCode).toBe(200);
    expect(closeRes.json<{ roles: Array<{ id: string; status: string }> }>().roles.find((r) => r.id === intZeroRole.id)?.status).toBe('CLOSED');

    // Suppress unused warning on c02Id
    expect(c02Id).toBeTruthy();
    expect(c09Id).toBeTruthy();
  });

  it('supports direct PDF JD upload/replace/preview/download, rejects invalid/unsafe PDFs, enforces visibility & COI boundaries, equal coordinator management, concurrent conflict, common deadline & reopening', async () => {
    const c02 = await loginAs('USR-T51-C02', 'COORDINATOR');
    const c03 = await loginAs('USR-T51-C03', 'COORDINATOR'); // unassigned viewer
    const c04 = await loginAs('USR-T51-C04', 'COORDINATOR'); // equal co-manager
    const s11 = await loginAs('USR-T51-S11', 'COORDINATOR'); // student participant -> COI
    const adm = await loginAs('USR-ADM01', 'ADMIN');

    // Create drive for Section A-D verification
    const drvRes = await app.inject({
      method: 'POST',
      url: '/api/drives',
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: {
        seasonId: season26Id,
        companyName: 'Kestrel Test Robotics',
        recruiterContactEmail: 'hr@kestrel-test.invalid',
        allowMultipleRoles: true,
        idempotencyKey: `t51-rev-${crypto.randomUUID()}`,
      },
    });
    expect(drvRes.statusCode).toBe(200);
    const driveId = drvRes.json<{ drive: { id: string } }>().drive.id;

    // Equal coordinator (C02) assigns C04 as FULL_COORDINATOR
    const assignPeer = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/assignments`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: { userId: c04Id, scope: 'FULL_COORDINATOR' },
    });
    expect(assignPeer.statusCode).toBe(200);

    // Coordinator blocked from granting VIEW_ONLY
    const badScope = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/assignments`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: { userId: c05Id, scope: 'VIEW_ONLY' },
    });
    expect(badScope.statusCode).toBe(403);
    expect(badScope.json<{ code: string }>().code).toBe('COORDINATOR_SCOPE_RESTRICTED');

    // Equal peer C04 creates 2 roles
    const r1Res = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles`,
      headers: { cookie: c04.cookie, [CSRF_HEADER_NAME]: c04.csrf },
      payload: {
        title: 'Robotics Controls Engineer',
        description: 'Controls JD text.',
        locations: ['Bengaluru'],
        jobType: 'FTE',
        ctcDisclosureStatus: 'DISCLOSED',
        annualCtcInr: '1800000.00',
        cutoffAtUtc: FUTURE_ISO_1,
      },
    });
    expect(r1Res.statusCode).toBe(200);
    const r1 = r1Res.json<{ roles: Array<{ id: string; version: number; title: string }> }>().roles[0]!;
    const r2Res = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: {
        title: 'Firmware Intern',
        description: 'Internship JD text.',
        locations: ['Noida'],
        jobType: 'INTERNSHIP',
        stipendDisclosureStatus: 'DISCLOSED',
        monthlyStipendInr: '40000.00',
        cutoffAtUtc: FUTURE_ISO_1,
      },
    });
    expect(r2Res.statusCode).toBe(200);
    const r2 = r2Res.json<{ roles: Array<{ id: string; version: number; title: string }> }>().roles.find((r) => r.title === 'Firmware Intern')!;

    // Enroll S11 as student participant on r1 -> blocks assigning S11 as coordinator
    await migDb.db
      .insert(rosterEntries)
      .values({
        seasonId: season26Id,
        driveRoleId: r1.id,
        seasonMembershipId: s11MemId,
        status: 'ELIGIBLE_APPROVED',
        sourceRegisterRev: 1,
      })
      .onConflictDoNothing();
    const selfAssign = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/assignments`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf },
      payload: { userId: s11UserId, scope: 'FULL_COORDINATOR' },
    });
    expect(selfAssign.statusCode).toBe(422);
    expect(selfAssign.json<{ code: string }>().code).toBe('TARGET_IS_DRIVE_PARTICIPANT');

    // Concurrent edits by two equal coordinators (C02 & C04) -> exactly [200, 409]
    const [ed1, ed2] = await Promise.all([
      app.inject({
        method: 'PATCH',
        url: `/api/drives/${driveId}`,
        headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
        payload: { expectedVersion: 1, driveTitle: 'Edit by C02' },
      }),
      app.inject({
        method: 'PATCH',
        url: `/api/drives/${driveId}`,
        headers: { cookie: c04.cookie, [CSRF_HEADER_NAME]: c04.csrf },
        payload: { expectedVersion: 1, driveTitle: 'Edit by C04' },
      }),
    ]);
    expect([ed1.statusCode, ed2.statusCode].sort((a, b) => a - b)).toEqual([200, 409]);

    // Upload common STUDENT_VISIBLE PDF JD
    const commonPdf = buildSyntheticPdfBuffer('Kestrel Common JD v1', ['Drive-common brochure']);
    const upCommon = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/documents`,
      headers: {
        cookie: c02.cookie,
        [CSRF_HEADER_NAME]: c02.csrf,
        'content-type': 'application/pdf',
        'x-document-meta': encodeURIComponent(
          JSON.stringify({
            title: 'Kestrel Common JD',
            originalFilename: 'Kestrel-Common-v1.pdf',
            category: 'JD',
            visibility: 'STUDENT_VISIBLE',
            isDriveCommon: true,
            roleIds: [],
          }),
        ),
      },
      payload: commonPdf.buffer,
    });
    expect(upCommon.statusCode).toBe(200);
    const commonDoc = upCommon.json<{ documents: Array<{ id: string; version: number; activeVersionNo: number }> }>().documents[0]!;

    // Upload INTERNAL_ONLY PDF linked to both roles
    const internalPdf = buildSyntheticPdfBuffer('Internal Sheet', ['Confidential recruiter margins']);
    const upInternal = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/documents`,
      headers: {
        cookie: c04.cookie,
        [CSRF_HEADER_NAME]: c04.csrf,
        'content-type': 'application/pdf',
        'x-document-meta': encodeURIComponent(
          JSON.stringify({
            title: 'Internal Comp Sheet',
            originalFilename: '../evil/Internal_Sheet.pdf',
            category: 'COMPENSATION_SHEET',
            visibility: 'INTERNAL_ONLY',
            isDriveCommon: false,
            roleIds: [r1.id, r2.id],
          }),
        ),
      },
      payload: internalPdf.buffer,
    });
    expect(upInternal.statusCode).toBe(200);
    const internalDoc = upInternal.json<{
      documents: Array<{ id: string; title: string; versions: Array<{ originalFilename: string }> }>;
    }>().documents.find((d) => d.title === 'Internal Comp Sheet')!;
    expect(internalDoc.versions[0]?.originalFilename).toBe('Internal_Sheet.pdf');

    // Reject invalid magic bytes, missing %%EOF, /JavaScript, /Encrypt
    const badUploads = [
      { buf: Buffer.from('not-a-pdf-file-padded-to-be-longer-than-sixty-four-bytes-1234567890-abcdef'), expected: 415 },
      { buf: Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n' + 'x'.repeat(80)), expected: 400 },
      { buf: Buffer.from('%PDF-1.4\n1 0 obj << /JavaScript (alert(1)) >> endobj\n' + 'x'.repeat(80) + '\n%%EOF\n'), expected: 422 },
      { buf: Buffer.from('%PDF-1.4\n1 0 obj << /Encrypt 2 0 R >> endobj\n' + 'x'.repeat(80) + '\n%%EOF\n'), expected: 422 },
    ];
    for (const bad of badUploads) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/drives/${driveId}/documents`,
        headers: {
          cookie: c02.cookie,
          [CSRF_HEADER_NAME]: c02.csrf,
          'content-type': 'application/pdf',
          'x-document-meta': encodeURIComponent(
            JSON.stringify({
              title: 'Bad File',
              originalFilename: 'bad.pdf',
              category: 'JD',
              visibility: 'STUDENT_VISIBLE',
              isDriveCommon: true,
              roleIds: [],
            }),
          ),
        },
        payload: bad.buf,
      });
      expect(res.statusCode).toBe(bad.expected);
    }

    // Replace common PDF -> preserves v1 & v2
    const commonPdfV2 = buildSyntheticPdfBuffer('Kestrel Common JD v2', ['Updated packet']);
    const repRes = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/documents/${commonDoc.id}/replace`,
      headers: {
        cookie: c04.cookie,
        [CSRF_HEADER_NAME]: c04.csrf,
        'content-type': 'application/pdf',
        'x-document-meta': encodeURIComponent(
          JSON.stringify({
            expectedVersion: commonDoc.version,
            originalFilename: 'Kestrel-Common-v2.pdf',
            changeReason: 'Updated hiring schedule from recruiter.',
          }),
        ),
      },
      payload: commonPdfV2.buffer,
    });
    expect(repRes.statusCode).toBe(200);
    const repDoc = repRes.json<{ documents: Array<{ id: string; activeVersionNo: number; versions: unknown[] }> }>().documents.find((d) => d.id === commonDoc.id)!;
    expect(repDoc.activeVersionNo).toBe(2);
    expect(repDoc.versions).toHaveLength(2);

    // Unassigned coordinator (C03) and self-participant (S11):
    // - CAN view/download STUDENT_VISIBLE (200, exact bytes, inline/nosniff/no-store)
    // - CANNOT see INTERNAL_ONLY metadata in GET /api/drives/:id
    // - Receive 403 on INTERNAL_ONLY preview & download
    for (const viewer of [c03, s11]) {
      const viewDetail = await app.inject({
        method: 'GET',
        url: `/api/drives/${driveId}`,
        headers: { cookie: viewer.cookie },
      });
      expect(viewDetail.statusCode).toBe(200);
      const docTitles = viewDetail.json<{ documents: Array<{ title: string }> }>().documents.map((d) => d.title);
      expect(docTitles).toContain('Kestrel Common JD');
      expect(docTitles).not.toContain('Internal Comp Sheet');

      const okPrev = await app.inject({
        method: 'GET',
        url: `/api/drives/${driveId}/documents/${commonDoc.id}/versions/1/preview`,
        headers: { cookie: viewer.cookie },
      });
      expect(okPrev.statusCode).toBe(200);
      expect(okPrev.headers['content-type']).toBe('application/pdf');
      expect(okPrev.headers['x-content-type-options']).toBe('nosniff');
      expect(String(okPrev.headers['content-disposition'])).toContain('inline;');
      expect(String(okPrev.headers['cache-control'])).toContain('no-store');
      expect(okPrev.rawPayload.equals(commonPdf.buffer)).toBe(true);

      const okDl = await app.inject({
        method: 'GET',
        url: `/api/drives/${driveId}/documents/${commonDoc.id}/versions/2/download`,
        headers: { cookie: viewer.cookie },
      });
      expect(okDl.statusCode).toBe(200);
      expect(String(okDl.headers['content-disposition'])).toContain('attachment;');
      expect(okDl.rawPayload.equals(commonPdfV2.buffer)).toBe(true);

      const deniedInt = await app.inject({
        method: 'GET',
        url: `/api/drives/${driveId}/documents/${internalDoc.id}/versions/1/preview`,
        headers: { cookie: viewer.cookie },
      });
      expect(deniedInt.statusCode).toBe(403);
    }

    // Publish both roles, apply common deadline, test material edit revision categories, close & reopen r1
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/drives/${driveId}/roles/${r1.id}/publish`,
          headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
          payload: { expectedVersion: r1.version, confirmedReviewed: true },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/drives/${driveId}/roles/${r2.id}/publish`,
          headers: { cookie: c04.cookie, [CSRF_HEADER_NAME]: c04.csrf },
          payload: { expectedVersion: r2.version, confirmedReviewed: true },
        })
      ).statusCode,
    ).toBe(200);

    const freshAfterPub = await app.inject({
      method: 'GET',
      url: `/api/drives/${driveId}`,
      headers: { cookie: c02.cookie },
    });
    const pubRoles = freshAfterPub.json<{ roles: Array<{ id: string; version: number }> }>().roles;
    const expectedVersions = Object.fromEntries(pubRoles.map((r) => [r.id, r.version]));
    const commonDlRes = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/deadline/common`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: {
        newCutoffAtUtc: '2027-07-01T12:30:00.000Z',
        roleIds: pubRoles.map((r) => r.id),
        expectedVersions,
        reason: 'Aligned campus deadline for both roles.',
      },
    });
    expect(commonDlRes.statusCode).toBe(200);

    // Material edit on r1 -> logs changeCategories + isMaterialChange + active STUDENT_VISIBLE doc version ONLY (no INTERNAL_ONLY leak!)
    const r1VerNow = commonDlRes.json<{ roles: Array<{ id: string; version: number }> }>().roles.find((r) => r.id === r1.id)!.version;
    const matEdit = await app.inject({
      method: 'PATCH',
      url: `/api/drives/${driveId}/roles/${r1.id}`,
      headers: { cookie: c04.cookie, [CSRF_HEADER_NAME]: c04.csrf },
      payload: {
        expectedVersion: r1VerNow,
        annualCtcInr: '1950000.00',
        locations: ['Bengaluru', 'Hyderabad'],
        changeReason: 'Revised compensation and added Hyderabad location.',
      },
    });
    expect(matEdit.statusCode).toBe(200);
    const matJson = matEdit.json<{
      roles: Array<{ id: string; version: number }>;
      documents: Array<{ id: string; activeVersionNo: number; versions: Array<{ id: string; versionNo: number }> }>;
      roleRevisions: Record<string, Array<{ isMaterialChange: boolean; changeCategories: string[]; linkedDocumentVersionIds: string[] }>>;
    }>();
    const commonDocV2Id = matJson.documents
      .find((d) => d.id === commonDoc.id)!
      .versions.find((v) => v.versionNo === 2)!.id;
    const internalDocV1Id = matJson.documents
      .find((d) => d.id === internalDoc.id)!
      .versions.find((v) => v.versionNo === 1)!.id;
    const latestRev = matJson.roleRevisions[r1.id]?.[0];
    expect(latestRev?.isMaterialChange).toBe(true);
    expect(latestRev?.changeCategories).toContain('COMPENSATION');
    expect(latestRev?.changeCategories).toContain('LOCATION');
    expect(latestRev?.linkedDocumentVersionIds).toEqual([commonDocV2Id]);
    expect(latestRev?.linkedDocumentVersionIds).not.toContain(internalDocV1Id);

    // Close r1 then reopen by extending deadline to a future date -> PUBLISHED_OPEN / OPEN
    const r1VerClose = matJson.roles.find((r) => r.id === r1.id)!.version;
    const closedRes = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles/${r1.id}/close`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: { expectedVersion: r1VerClose, reason: 'Temporary pause prior to reopening.' },
    });
    expect(closedRes.statusCode).toBe(200);
    const closedVer = closedRes.json<{ roles: Array<{ id: string; version: number; applicationWindowStatus: string }> }>().roles.find((r) => r.id === r1.id)!;
    expect(closedVer.applicationWindowStatus).toBe('CLOSED_MANUALLY');

    const reopenRes = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles/${r1.id}/deadline`,
      headers: { cookie: c04.cookie, [CSRF_HEADER_NAME]: c04.csrf },
      payload: {
        expectedVersion: closedVer.version,
        newCutoffAtUtc: '2027-07-20T12:30:00.000Z',
        reason: 'Reopening applications after recruiter request.',
        reopenApplications: true,
      },
    });
    expect(reopenRes.statusCode).toBe(200);
    const reopenedRole = reopenRes.json<{ roles: Array<{ id: string; status: string; applicationWindowStatus: string }> }>().roles.find((r) => r.id === r1.id)!;
    expect(reopenedRole.status).toBe('PUBLISHED_OPEN');
    expect(reopenedRole.applicationWindowStatus).toBe('OPEN');

    // Equal coordinator revocation & anti-orphan guard
    const assignments = reopenRes.json<{ assignments: Array<{ id: string; userId: string; revokedAt: string | null }> }>().assignments;
    const c04Asgn = assignments.find((a) => a.userId === c04Id && !a.revokedAt)!;
    const c02Asgn = assignments.find((a) => a.userId === c02Id && !a.revokedAt)!;

    const revPeer = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/assignments/${c04Asgn.id}/revoke`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: { reason: 'Handing drive back to primary coordinator.' },
    });
    expect(revPeer.statusCode).toBe(200);
    const revRow = revPeer.json<{ assignments: Array<{ id: string; revokedByName: string | null; revokeReason: string | null }> }>().assignments.find((a) => a.id === c04Asgn.id)!;
    expect(revRow.revokedByName).toBe('T51 Primary Coordinator');
    expect(revRow.revokeReason).toContain('Handing drive back');

    const lastRev = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/assignments/${c02Asgn.id}/revoke`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: { reason: 'Attempt removing last active coordinator.' },
    });
    expect(lastRev.statusCode).toBe(409);
    expect(lastRev.json<{ code: string }>().code).toBe('LAST_COORDINATOR_REQUIRED');
  });

  it('closes Task 5.1 acceptance checks: historical/downgraded PDF auth, zero activity/revision leak, >10 MiB & CRLF filename hardening, expired window reopen preserving apps, zero auto-invite/eligibility bypass on publish, and full COI endpoint sweep', async () => {
    const c02 = await loginAs('USR-T51-C02', 'COORDINATOR');
    const c03 = await loginAs('USR-T51-C03', 'COORDINATOR'); // unassigned viewer
    const s11 = await loginAs('USR-T51-S11', 'COORDINATOR'); // dual-role self-participant
    const adm = await loginAs('USR-ADM01', 'ADMIN');

    // Create fresh isolated drive
    const drvRes = await app.inject({
      method: 'POST',
      url: '/api/drives',
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: {
        seasonId: season26Id,
        companyName: 'Cobalt Acceptance Systems',
        recruiterContactEmail: 'secret-hr@cobalt-acc.invalid',
        recruiterContactPhone: '+91-11-5550-0999',
        allowMultipleRoles: true,
        idempotencyKey: `t51-acc-${crypto.randomUUID()}`,
      },
    });
    expect(drvRes.statusCode).toBe(200);
    const driveId = drvRes.json<{ drive: { id: string } }>().drive.id;

    // Role 1: publish check — zero roster entries, revisions, notification batches, or logical notifications
    const r1Create = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: {
        title: 'Backend Verification Engineer',
        description: 'Synthetic JD for publish & expired-window reopen check.',
        locations: ['Delhi'],
        jobType: 'FTE',
        ctcDisclosureStatus: 'DISCLOSED',
        annualCtcInr: '1500000.00',
        cutoffAtUtc: FUTURE_ISO_1,
      },
    });
    expect(r1Create.statusCode).toBe(200);
    const role1 = r1Create.json<{ roles: Array<{ id: string; version: number }> }>().roles[0]!;

    const pubRes = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles/${role1.id}/publish`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: { expectedVersion: role1.version, confirmedReviewed: true },
    });
    expect(pubRes.statusCode).toBe(200);

    expect(await migDb.db.select().from(rosterEntries).where(eq(rosterEntries.driveRoleId, role1.id))).toHaveLength(0);
    expect(await migDb.db.select().from(rosterRevisions).where(eq(rosterRevisions.driveRoleId, role1.id))).toHaveLength(0);
    expect(await migDb.db.select().from(notificationBatches).where(eq(notificationBatches.driveRoleId, role1.id))).toHaveLength(0);
    expect(await migDb.db.select().from(logicalNotifications).where(eq(logicalNotifications.businessEventId, role1.id))).toHaveLength(0);

    // Upload >10 MiB PDF -> 413 PAYLOAD_TOO_LARGE
    const oversizeBuf = Buffer.alloc(10 * 1024 * 1024 + 128, 0x41);
    oversizeBuf.write('%PDF-1.4\n', 0, 'latin1');
    oversizeBuf.write('\n%%EOF\n', oversizeBuf.length - 8, 'latin1');
    const overRes = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/documents`,
      headers: {
        cookie: c02.cookie,
        [CSRF_HEADER_NAME]: c02.csrf,
        'content-type': 'application/pdf',
        'x-document-meta': encodeURIComponent(JSON.stringify({
          title: 'Oversized Packet',
          originalFilename: 'huge.pdf',
          category: 'JD',
          visibility: 'STUDENT_VISIBLE',
          isDriveCommon: true,
          roleIds: [],
        })),
      },
      payload: oversizeBuf,
    });
    expect(overRes.statusCode).toBe(413);

    // Reject CRLF/control character filename (prevents Content-Disposition header injection)
    const cleanPdf = buildSyntheticPdfBuffer('Cobalt JD v1', ['Initially visible, later downgraded']);
    const crlfRes = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/documents`,
      headers: {
        cookie: c02.cookie,
        [CSRF_HEADER_NAME]: c02.csrf,
        'content-type': 'application/pdf',
        'x-document-meta': encodeURIComponent(JSON.stringify({
          title: 'Injected Filename',
          originalFilename: 'evil\r\nX-Injected: 1.pdf',
          category: 'JD',
          visibility: 'STUDENT_VISIBLE',
          isDriveCommon: true,
          roleIds: [],
        })),
      },
      payload: cleanPdf.buffer,
    });
    expect(crlfRes.statusCode).toBe(400);
    expect(crlfRes.json<{ code: string }>().code).toBe('PDF_INVALID_FILENAME');

    // Upload STUDENT_VISIBLE v1, replace with v2 (logs roleRevision referencing v2 + title), then downgrade to INTERNAL_ONLY + archive!
    const secretTitle = 'Cobalt Confidential Escalation Note';
    const upV1 = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/documents`,
      headers: {
        cookie: c02.cookie,
        [CSRF_HEADER_NAME]: c02.csrf,
        'content-type': 'application/pdf',
        'x-document-meta': encodeURIComponent(JSON.stringify({
          title: secretTitle,
          originalFilename: 'cobalt-v1.pdf',
          category: 'JD',
          visibility: 'STUDENT_VISIBLE',
          isDriveCommon: true,
          roleIds: [],
          changeReason: `Uploaded ${secretTitle} v1`,
        })),
      },
      payload: cleanPdf.buffer,
    });
    expect(upV1.statusCode).toBe(200);
    const docV1 = upV1.json<{ documents: Array<{ id: string; version: number; versions: Array<{ id: string }> }> }>().documents[0]!;

    const pdfV2 = buildSyntheticPdfBuffer('Cobalt JD v2', ['Updated before internal downgrade']);
    const upV2 = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/documents/${docV1.id}/replace`,
      headers: {
        cookie: c02.cookie,
        [CSRF_HEADER_NAME]: c02.csrf,
        'content-type': 'application/pdf',
        'x-document-meta': encodeURIComponent(JSON.stringify({
          expectedVersion: docV1.version,
          originalFilename: 'cobalt-v2.pdf',
          changeReason: `Replaced ${secretTitle} with internal draft`,
        })),
      },
      payload: pdfV2.buffer,
    });
    expect(upV2.statusCode).toBe(200);
    const docV2 = upV2.json<{ documents: Array<{ id: string; version: number; versions: Array<{ id: string }> }> }>().documents[0]!;
    const allDocVerIds = docV2.versions.map((v) => v.id);

    // Downgrade to INTERNAL_ONLY then archive
    const downRes = await app.inject({
      method: 'PATCH',
      url: `/api/drives/${driveId}/documents/${docV2.id}`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: {
        expectedVersion: docV2.version,
        visibility: 'INTERNAL_ONLY',
        changeReason: `Downgraded ${secretTitle} to internal only`,
      },
    });
    expect(downRes.statusCode).toBe(200);
    const docDown = downRes.json<{ documents: Array<{ id: string; version: number }> }>().documents[0]!;

    const archRes = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/documents/${docDown.id}/archive`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: { expectedVersion: docDown.version, reason: `Archived ${secretTitle}` },
    });
    expect(archRes.statusCode).toBe(200);

    // Admin CAN still preview archived INTERNAL_ONLY historical v1 (200)
    const admHistV1 = await app.inject({
      method: 'GET',
      url: `/api/drives/${driveId}/documents/${docDown.id}/versions/1/preview`,
      headers: { cookie: adm.cookie },
    });
    expect(admHistV1.statusCode).toBe(200);

    // Enroll S11 as student participant AND S01 with an actual application on an EXPIRED PUBLISHED_OPEN window!
    const pastCutoff = new Date('2026-10-01T12:30:00.000Z');
    await migDb.db
      .insert(rosterEntries)
      .values([
        { seasonId: season26Id, driveRoleId: role1.id, seasonMembershipId: s11MemId, status: 'ELIGIBLE_APPROVED', sourceRegisterRev: 1 },
        { seasonId: season26Id, driveRoleId: role1.id, seasonMembershipId: s01MemId, status: 'ELIGIBLE_APPROVED', sourceRegisterRev: 1 },
      ])
      .onConflictDoNothing();
    const [expRev] = await migDb.db.transaction(async (tx) => {
      const [r] = await tx
        .insert(rosterRevisions)
        .values({
          seasonId: season26Id,
          driveRoleId: role1.id,
          revisionNo: 1,
          sourceRevision: 'T51-EXP-REV-1',
          sourcePreparedAt: new Date('2026-09-25T09:00:00.000Z'),
          normalizedSetHash: sha256('exp-s01-s11'),
          approvedCount: 1,
          addedCount: 1,
          isFinalized: false,
          approvedByUserId: admId,
        })
        .returning();
      await tx.insert(rosterRevisionMembers).values({
        rosterRevisionId: r!.id,
        seasonId: season26Id,
        driveRoleId: role1.id,
        seasonMembershipId: s01MemId,
        rollNumberSnapshot: '26DEMO001',
      });
      await tx.update(rosterRevisions).set({ isFinalized: true }).where(eq(rosterRevisions.id, r!.id));
      return [r!];
    });
    const [expApp] = await migDb.db
      .insert(applications)
      .values({
        seasonId: season26Id,
        driveId,
        driveRoleId: role1.id,
        seasonMembershipId: s01MemId,
        receiptCode: `APP-T51-EXP-${crypto.randomBytes(2).toString('hex')}`,
        status: 'SUBMITTED',
        activeVersionNo: 1,
        submittedAt: new Date('2026-09-29T10:00:00.000Z'),
      })
      .returning();
    await migDb.db.insert(applicationVersions).values({
      applicationId: expApp!.id,
      driveRoleId: role1.id,
      versionNumber: 1,
      rosterRevisionId: expRev.id,
      submittedResumeUrl: 'https://demo.invalid/resumes/s01-exp.pdf',
      snapshotRollNumber: '26DEMO001',
      snapshotFullName: 'S01 Demo Student',
      snapshotInstitutionalEmail: 's01@demo.invalid',
      snapshotBranch: 'CSE',
      snapshotCgpaLatest: '8.62',
      snapshotHasActiveBacklog: false,
      submittedAt: new Date('2026-09-29T10:00:00.000Z'),
    });
    // Force past cutoff directly as migrator to simulate an actually expired PUBLISHED_OPEN window
    await migDb.db.update(driveRoles).set({ cutoffAt: pastCutoff }).where(eq(driveRoles.id, role1.id));
    await migDb.db.insert(logicalNotifications).values([
      {
        businessEventId: role1.id,
        eventType: 'DEADLINE_REMINDER',
        eventRevision: 1,
        recipientUserId: s01UserId,
        channel: 'EMAIL',
        idempotencyKey: sha256(`exp-unsent-${role1.id}`),
        payloadSha256: sha256('exp-unsent'),
        subjectTemplateKey: 'reminder_v1',
        safeBodyPreview: 'Unsent expired reminder',
        status: 'PENDING_DISPATCH',
      },
      {
        businessEventId: role1.id,
        eventType: 'DEADLINE_REMINDER',
        eventRevision: 1,
        recipientUserId: s11UserId,
        channel: 'EMAIL',
        idempotencyKey: sha256(`exp-sent-${role1.id}`),
        payloadSha256: sha256('exp-sent'),
        subjectTemplateKey: 'reminder_v1',
        safeBodyPreview: 'Sent expired reminder',
        status: 'ACCEPTED_BY_PROVIDER',
        providerMessageId: 'msg-t51-exp-sent-01',
      },
    ]);

    // Verify historical/downgraded PDF auth + ZERO leak in documents, activity, OR roleRevisions for BOTH C03 and S11!
    for (const viewer of [c03, s11]) {
      for (const vNo of [1, 2]) {
        const denyPrev = await app.inject({
          method: 'GET',
          url: `/api/drives/${driveId}/documents/${docDown.id}/versions/${vNo}/preview`,
          headers: { cookie: viewer.cookie },
        });
        expect(denyPrev.statusCode).toBe(403);
        const denyDl = await app.inject({
          method: 'GET',
          url: `/api/drives/${driveId}/documents/${docDown.id}/versions/${vNo}/download`,
          headers: { cookie: viewer.cookie },
        });
        expect(denyDl.statusCode).toBe(403);
      }

      const detailRes = await app.inject({
        method: 'GET',
        url: `/api/drives/${driveId}`,
        headers: { cookie: viewer.cookie },
      });
      expect(detailRes.statusCode).toBe(200);
      const detail = detailRes.json<{
        confidentialContactsVisible: boolean;
        recruiterContactEmail: string | null;
        recruiterContactPhone: string | null;
        documents: unknown[];
        activity: Array<{ entityType: string; entityId: string; reason: string | null; action: string }>;
        roleRevisions: Record<string, Array<{ changeReason: string | null; linkedDocumentVersionIds: string[] }>>;
        cancellationNotifications: unknown[];
        roles: Array<{ id: string; applicationWindowStatus: string; existingApplicationsCount: number }>;
      }>();
      expect(detail.confidentialContactsVisible).toBe(false);
      expect(detail.recruiterContactEmail).toBeNull();
      expect(detail.recruiterContactPhone).toBeNull();
      expect(detail.documents).toHaveLength(0);
      const rawJson = JSON.stringify(detail);
      expect(rawJson).not.toContain(secretTitle);
      expect(rawJson).not.toContain(docDown.id);
      for (const vid of allDocVerIds) {
        expect(rawJson).not.toContain(vid);
      }
      expect(detail.activity.some((a) => a.entityType === 'drive_document' || a.action.includes('INTERNAL_DOCUMENT'))).toBe(false);
      if (viewer === s11) {
        expect(detail.cancellationNotifications).toEqual([]);
        expect(detail.roles[0]?.existingApplicationsCount).toBe(0);
      } else {
        expect(detail.roles[0]?.applicationWindowStatus).toBe('EXPIRED');
      }
    }

    // Full COI endpoint sweep for S11 (every mutating & impact endpoint returns 403)
    const coiChecks = [
      app.inject({ method: 'GET', url: `/api/drives/${driveId}/cancellation-impact`, headers: { cookie: s11.cookie } }),
      app.inject({ method: 'GET', url: `/api/drives/${driveId}/roles/${role1.id}/cancellation-impact`, headers: { cookie: s11.cookie } }),
      app.inject({ method: 'PATCH', url: `/api/drives/${driveId}`, headers: { cookie: s11.cookie, [CSRF_HEADER_NAME]: s11.csrf }, payload: { expectedVersion: 2, driveTitle: 'COI' } }),
      app.inject({ method: 'POST', url: `/api/drives/${driveId}/roles`, headers: { cookie: s11.cookie, [CSRF_HEADER_NAME]: s11.csrf }, payload: { title: 'COI Role', jobType: 'FTE' } }),
      app.inject({ method: 'POST', url: `/api/drives/${driveId}/roles/${role1.id}/deadline`, headers: { cookie: s11.cookie, [CSRF_HEADER_NAME]: s11.csrf }, payload: { expectedVersion: 2, newCutoffAtUtc: FUTURE_ISO_2, reason: 'Unauthorized COI reopen attempt.', reopenApplications: true } }),
      app.inject({ method: 'POST', url: `/api/drives/${driveId}/roles/${role1.id}/close`, headers: { cookie: s11.cookie, [CSRF_HEADER_NAME]: s11.csrf }, payload: { expectedVersion: 2, reason: 'Unauthorized COI close attempt.' } }),
      app.inject({ method: 'POST', url: `/api/drives/${driveId}/cancel`, headers: { cookie: s11.cookie, [CSRF_HEADER_NAME]: s11.csrf }, payload: { expectedVersion: 2, reason: 'Unauthorized COI cancel attempt.', confirmedCascade: true } }),
      app.inject({ method: 'POST', url: `/api/drives/${driveId}/assignments`, headers: { cookie: s11.cookie, [CSRF_HEADER_NAME]: s11.csrf }, payload: { userId: c03Id, scope: 'FULL_COORDINATOR' } }),
      app.inject({ method: 'PATCH', url: `/api/drives/${driveId}/documents/${docDown.id}`, headers: { cookie: s11.cookie, [CSRF_HEADER_NAME]: s11.csrf }, payload: { expectedVersion: docDown.version + 1, title: 'COI' } }),
      app.inject({ method: 'POST', url: `/api/drives/${driveId}/documents/${docDown.id}/archive`, headers: { cookie: s11.cookie, [CSRF_HEADER_NAME]: s11.csrf }, payload: { expectedVersion: docDown.version + 1, reason: 'COI archive attempt.' } }),
    ];
    for (const res of await Promise.all(coiChecks)) {
      expect(res.statusCode).toBe(403);
    }

    // Reopen the ACTUALLY EXPIRED PUBLISHED_OPEN window preserving existing app & recording deadline history!
    const beforeExp = (await app.inject({ method: 'GET', url: `/api/drives/${driveId}`, headers: { cookie: c02.cookie } }))
      .json<{ roles: Array<{ id: string; version: number; status: string; applicationWindowStatus: string; canReopenByDeadlineExtension: boolean; existingApplicationsCount: number }> }>()
      .roles[0]!;
    expect(beforeExp.status).toBe('PUBLISHED_OPEN');
    expect(beforeExp.applicationWindowStatus).toBe('EXPIRED');
    expect(beforeExp.canReopenByDeadlineExtension).toBe(true);
    expect(beforeExp.existingApplicationsCount).toBe(1);

    const reopenExp = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles/${role1.id}/deadline`,
      headers: { cookie: c02.cookie, [CSRF_HEADER_NAME]: c02.csrf },
      payload: {
        expectedVersion: beforeExp.version,
        newCutoffAtUtc: '2027-08-10T12:30:00.000Z',
        reason: 'Extending and reopening actually expired window for late applicants.',
        reopenApplications: true,
      },
    });
    expect(reopenExp.statusCode).toBe(200);
    const afterExpJson = reopenExp.json<{
      roles: Array<{ id: string; status: string; applicationWindowStatus: string; existingApplicationsCount: number; deadlineRevisionNo: number }>;
      deadlineHistory: Record<string, Array<{ revisionNo: number; previousCutoffAt: string | null; newCutoffAt: string }>>;
    }>();
    expect(afterExpJson.roles[0]?.status).toBe('PUBLISHED_OPEN');
    expect(afterExpJson.roles[0]?.applicationWindowStatus).toBe('OPEN');
    expect(afterExpJson.roles[0]?.existingApplicationsCount).toBe(1);
    expect(afterExpJson.roles[0]?.deadlineRevisionNo).toBe(2);
    expect(afterExpJson.deadlineHistory[role1.id]).toHaveLength(2);

    // Existing application row preserved untouched; unsent reminder cancelled; already-sent kept!
    const [appStillIntact] = await migDb.db.select().from(applications).where(eq(applications.id, expApp!.id));
    expect(appStillIntact?.status).toBe('SUBMITTED');
    const [expUnsentAfter] = await migDb.db.select().from(logicalNotifications).where(eq(logicalNotifications.idempotencyKey, sha256(`exp-unsent-${role1.id}`)));
    const [expSentAfter] = await migDb.db.select().from(logicalNotifications).where(eq(logicalNotifications.idempotencyKey, sha256(`exp-sent-${role1.id}`)));
    expect(expUnsentAfter?.status).toBe('CANCELLED_OBSOLETE');
    expect(expSentAfter?.status).toBe('ACCEPTED_BY_PROVIDER');
  });
});
