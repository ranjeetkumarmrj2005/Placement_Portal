import 'reflect-metadata';
import fastifyCookie from '@fastify/cookie';
import { Controller, Get, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import {
  CSRF_HEADER_NAME,
  SESSION_COOKIE_NAME_DEV,
  SESSION_COOKIE_NAME_SECURE,
} from '@placemd/contracts';
import {
  and,
  assertLiveTestDatabaseIdentity,
  auditEvents,
  buildSecurityTestDbSpecs,
  createDatabaseClient,
  driveAssignments,
  driveRoles,
  drives,
  eq,
  placementSeasons,
  rosterEntries,
  rosterRevisionMembers,
  rosterRevisions,
  seasonMemberships,
  sessions,
  sql,
  userRoleAssignments,
  users,
  type DatabaseClient,
} from '@placemd/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AccessController } from '../../dist/auth/access.controller.js';
import { AccessGuard } from '../../dist/auth/access.guard.js';
import { registerPrivateCachePolicy } from '../../dist/auth/cache-policy.js';
import { AuthController } from '../../dist/auth/auth.controller.js';
import { AuthorizationService } from '../../dist/auth/authorization.service.js';
import { ApiExceptionFilter } from '../../dist/auth/errors.js';
import { SessionService, sha256Hex } from '../../dist/auth/session.service.js';
import { loadApiEnv } from '../../dist/env.js';
import { HealthController } from '../../dist/health.controller.js';
import { API_ENV_TOKEN, DB_CLIENT_TOKEN } from '../../dist/tokens.js';

class UndecoratedTestController {
  getSecret() {
    return { leaked: true };
  }
}
Controller('test-undecorated')(UndecoratedTestController);
Get('secret')(
  UndecoratedTestController.prototype,
  'getSecret',
  Object.getOwnPropertyDescriptor(UndecoratedTestController.prototype, 'getSecret')!,
);

function getSetCookieValue(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): { rawHeader: string; value: string } {
  const raw = headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const hit = list.find((item) => item.startsWith(`${name}=`));
  if (!hit) throw new Error(`Missing Set-Cookie header for ${name}`);
  const value = hit.slice(name.length + 1).split(';')[0] ?? '';
  return { rawHeader: hit, value };
}

describe('Task 4.1 HTTP-level & live PostgreSQL 18 security verification', () => {
  const migratorUrl = process.env.TEST_MIGRATOR_DATABASE_URL;
  const appUrl = process.env.TEST_APP_DATABASE_URL;

  if (!migratorUrl || !appUrl) {
    throw new Error(
      'FAIL_CLOSED: TEST_MIGRATOR_DATABASE_URL and TEST_APP_DATABASE_URL are required for access-http.integration.test.ts.',
    );
  }

  let app: NestFastifyApplication;
  let disabledDevApp: NestFastifyApplication;
  let appDb: DatabaseClient;
  let migDb: DatabaseClient;
  let authz: AuthorizationService;

  let season26Id = '';
  let season27Id = '';
  let driveAsterId = '';
  let driveUnassignedId = '';
  let drive27Id = '';
  let s01Id = '';
  let s02Id = '';
  let s11Id = '';
  let c02Id = '';
  let adm01Id = '';
  let c02RoleGrantId = '';
  let admRoleGrantId = '';

  const WEB_ORIGIN = 'http://127.0.0.1:5173';

  beforeAll(async () => {
    await assertLiveTestDatabaseIdentity(buildSecurityTestDbSpecs(process.env));
    appDb = createDatabaseClient(appUrl, { max: 4 });
    migDb = createDatabaseClient(migratorUrl, { max: 2 });

    const env = loadApiEnv({
      NODE_ENV: 'test',
      APP_MODE: 'demo',
      ENABLE_DEV_AUTH: 'true',
      WEB_ORIGIN,
      SESSION_CSRF_SECRET: 'test-csrf-secret-key-at-least-32-chars!!',
      APP_DATABASE_URL: appUrl,
    });

    class TestApiModule {}
    Module({
      controllers: [
        HealthController,
        AuthController,
        AccessController,
        UndecoratedTestController,
      ],
      providers: [
        { provide: API_ENV_TOKEN, useValue: env },
        { provide: DB_CLIENT_TOKEN, useValue: appDb },
        SessionService,
        AuthorizationService,
        AccessGuard,
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    })(TestApiModule);

    app = await NestFactory.create<NestFastifyApplication>(
      TestApiModule,
      new FastifyAdapter({ trustProxy: false }),
      { logger: false },
    );
    app.setGlobalPrefix('api');
    await app.register(fastifyCookie);
    registerPrivateCachePolicy(app.getHttpAdapter().getInstance());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    authz = app.get(AuthorizationService);

    // Secondary app instance with ENABLE_DEV_AUTH=false proving endpoint fails closed
    const disabledEnv = loadApiEnv({
      NODE_ENV: 'test',
      APP_MODE: 'demo',
      ENABLE_DEV_AUTH: 'false',
      WEB_ORIGIN,
      SESSION_CSRF_SECRET: 'test-csrf-secret-key-at-least-32-chars!!',
      APP_DATABASE_URL: appUrl,
    });
    class DisabledDevModule {}
    Module({
      controllers: [AuthController],
      providers: [
        { provide: API_ENV_TOKEN, useValue: disabledEnv },
        { provide: DB_CLIENT_TOKEN, useValue: appDb },
        SessionService,
        AuthorizationService,
        AccessGuard,
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    })(DisabledDevModule);

    disabledDevApp = await NestFactory.create<NestFastifyApplication>(
      DisabledDevModule,
      new FastifyAdapter({ trustProxy: false }),
      { logger: false },
    );
    disabledDevApp.setGlobalPrefix('api');
    await disabledDevApp.register(fastifyCookie);
    registerPrivateCachePolicy(disabledDevApp.getHttpAdapter().getInstance());
    await disabledDevApp.init();
    await disabledDevApp.getHttpAdapter().getInstance().ready();

    // Load seeded canonical IDs & prepare isolated fixtures via migrator
    const [s26] = await migDb.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2026-27'));
    if (!s26) throw new Error('Seed season 2026-27 missing on placemd_test.');
    season26Id = s26.id;

    const allUsers = await migDb.db.select().from(users);
    const byCode = new Map(allUsers.map((u) => [u.canonicalCode, u.id]));
    s01Id = byCode.get('USR-S01')!;
    s02Id = byCode.get('USR-S02')!;
    s11Id = byCode.get('USR-S11')!;
    c02Id = byCode.get('USR-C02')!;
    adm01Id = byCode.get('USR-ADM01')!;

    const [aster] = await migDb.db
      .select()
      .from(drives)
      .where(eq(drives.driveCode, 'DRV-DEMO-01'));
    driveAsterId = aster!.id;
    const [asterRole] = await migDb.db
      .select()
      .from(driveRoles)
      .where(eq(driveRoles.roleCode, 'ROLE-DEMO-SWE-01'));

    // Secondary season 2027-28 + unassigned drives for cross-season / cross-drive tests
    await migDb.db
      .insert(placementSeasons)
      .values({
        code: '2027-28',
        name: 'Synthetic Cross-Season Fixture',
        status: 'DRAFT',
        startsAt: new Date('2027-07-01T00:00:00.000Z'),
        endsAt: new Date('2028-06-30T23:59:59.000Z'),
      })
      .onConflictDoNothing({ target: placementSeasons.code });
    const [s27] = await migDb.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2027-28'));
    season27Id = s27!.id;

    await migDb.db
      .insert(drives)
      .values({
        driveCode: 'DRV-SEC-UNASSIGNED',
        seasonId: season26Id,
        companyName: 'Unassigned Corp',
        status: 'DRAFT',
        createdByUserId: adm01Id,
      })
      .onConflictDoNothing({ target: drives.driveCode });
    const [drvUn] = await migDb.db
      .select()
      .from(drives)
      .where(eq(drives.driveCode, 'DRV-SEC-UNASSIGNED'));
    driveUnassignedId = drvUn!.id;

    await migDb.db
      .insert(drives)
      .values({
        driveCode: 'DRV-SEC-2027',
        seasonId: season27Id,
        companyName: 'Next Season Corp',
        status: 'DRAFT',
        createdByUserId: adm01Id,
      })
      .onConflictDoNothing({ target: drives.driveCode });
    const [drv27] = await migDb.db
      .select()
      .from(drives)
      .where(eq(drives.driveCode, 'DRV-SEC-2027'));
    drive27Id = drv27!.id;

    // Assign USR-S11 to Aster Labs AND place S11 on a roster revision -> triggers Q13 COI lock!
    await migDb.db
      .insert(driveAssignments)
      .values({
        driveId: driveAsterId,
        userId: s11Id,
        scope: 'FULL_COORDINATOR',
        status: 'ACTIVE',
        assignedByUserId: adm01Id,
      })
      .onConflictDoNothing();

    const [s11Mem] = await migDb.db
      .select()
      .from(seasonMemberships)
      .where(
        and(
          eq(seasonMemberships.seasonId, season26Id),
          eq(seasonMemberships.userId, s11Id),
        ),
      );
    const [s01Mem] = await migDb.db
      .select()
      .from(seasonMemberships)
      .where(
        and(
          eq(seasonMemberships.seasonId, season26Id),
          eq(seasonMemberships.userId, s01Id),
        ),
      );

    // Ensure one finalized roster revision contains S01 and S11 for resource/COI tests
    const existingRev = await migDb.db
      .select()
      .from(rosterRevisions)
      .where(
        and(
          eq(rosterRevisions.driveRoleId, asterRole!.id),
          eq(rosterRevisions.revisionNo, 99),
        ),
      );
    let revId = existingRev[0]?.id;
    if (!revId) {
      await migDb.db.transaction(async (tx) => {
        const [rev] = await tx
          .insert(rosterRevisions)
          .values({
            seasonId: season26Id,
            driveRoleId: asterRole!.id,
            revisionNo: 99,
            sourceRevision: 'TASK41-SEC-FIXTURE-R1',
            sourcePreparedAt: new Date('2026-10-08T09:00:00.000Z'),
            academicRegisterRevAtApproval: 1,
            normalizedSetHash: 'a'.repeat(64),
            approvedCount: 2,
            addedCount: 2,
            omittedFlaggedCount: 0,
            approvedByUserId: adm01Id,
            isFinalized: false,
          })
          .returning();
        revId = rev!.id;
        await tx.insert(rosterRevisionMembers).values([
          {
            rosterRevisionId: revId,
            seasonId: season26Id,
            driveRoleId: asterRole!.id,
            seasonMembershipId: s01Mem!.id,
            rollNumberSnapshot: s01Mem!.rollNumber,
          },
          {
            rosterRevisionId: revId,
            seasonId: season26Id,
            driveRoleId: asterRole!.id,
            seasonMembershipId: s11Mem!.id,
            rollNumberSnapshot: s11Mem!.rollNumber,
          },
        ]);
        await tx
          .update(rosterRevisions)
          .set({ isFinalized: true })
          .where(eq(rosterRevisions.id, revId));
      });
    }

    for (const mem of [s01Mem!, s11Mem!]) {
      await migDb.db
        .insert(rosterEntries)
        .values({
          seasonId: season26Id,
          driveRoleId: asterRole!.id,
          seasonMembershipId: mem.id,
          latestRosterRevisionId: revId!,
          sourceRegisterRev: 1,
          status: 'ELIGIBLE_APPROVED',
        })
        .onConflictDoNothing();
    }

    const [c02Grant] = await migDb.db
      .select()
      .from(userRoleAssignments)
      .where(
        and(
          eq(userRoleAssignments.userId, c02Id),
          eq(userRoleAssignments.role, 'COORDINATOR'),
          sql`${userRoleAssignments.revokedAt} IS NULL`,
        ),
      );
    c02RoleGrantId = c02Grant!.id;

    const [admGrant] = await migDb.db
      .select()
      .from(userRoleAssignments)
      .where(
        and(
          eq(userRoleAssignments.userId, adm01Id),
          eq(userRoleAssignments.role, 'ADMIN'),
        ),
      );
    admRoleGrantId = admGrant!.id;
  });

  afterAll(async () => {
    await app?.close();
    await disabledDevApp?.close();
    await appDb?.pool.end();
    await migDb?.pool.end();
  });

  async function loginAs(
    body: Record<string, unknown>,
  ): Promise<{ cookie: string; csrf: string; setCookieRaw: string; json: Record<string, unknown> }> {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      headers: { origin: WEB_ORIGIN },
      payload: body,
    });
    expect(res.statusCode).toBe(200);
    const { rawHeader, value } = getSetCookieValue(res.headers, SESSION_COOKIE_NAME_DEV);
    const json = res.json<Record<string, unknown>>();
    return {
      cookie: `${SESSION_COOKIE_NAME_DEV}=${value}`,
      csrf: String(json.csrfToken),
      setCookieRaw: rawHeader,
      json,
    };
  }

  it('keeps public health/OIDC probes honest and blocks unauthenticated + spoofed requests', async () => {
    const live = await app.inject({ method: 'GET', url: '/api/health/live' });
    expect(live.statusCode).toBe(200);

    const oidc = await app.inject({ method: 'GET', url: '/api/auth/oidc/status' });
    expect(oidc.statusCode).toBe(200);
    expect(oidc.json()).toMatchObject({ configured: false, policyRef: 'Q09' });

    const unauth = await app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: {
        'x-user-id': adm01Id,
        'x-role': 'ADMIN',
        'x-drive-id': driveAsterId,
      },
    });
    expect(unauth.statusCode).toBe(401);
    expect(unauth.json()).toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });

    // Dev auth rejects unauthorized Origin AND Referer headers
    const badLoginOrigin = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      headers: { origin: 'https://evil.example' },
      payload: { canonicalCode: 'USR-S01' },
    });
    expect(badLoginOrigin.statusCode).toBe(403);
    expect(badLoginOrigin.json()).toMatchObject({ code: 'CSRF_ORIGIN_INVALID' });

    const badLoginReferer = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      headers: { referer: 'https://evil.example/phish' },
      payload: { canonicalCode: 'USR-S01' },
    });
    expect(badLoginReferer.statusCode).toBe(403);
    expect(badLoginReferer.json()).toMatchObject({ code: 'CSRF_ORIGIN_INVALID' });

    // Dev auth disabled instance rejects even valid synthetic payload
    const devOff = await disabledDevApp.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      payload: { canonicalCode: 'USR-ADM01' },
    });
    expect(devOff.statusCode).toBe(404);
    expect(devOff.json()).toMatchObject({ code: 'DEV_AUTH_DISABLED' });
  });

  it('emits __Host- Secure HttpOnly SameSite=Lax cookie when COOKIE_SECURE=true', async () => {
    const secureEnv = loadApiEnv({
      NODE_ENV: 'test',
      APP_MODE: 'demo',
      ENABLE_DEV_AUTH: 'true',
      COOKIE_SECURE: 'true',
      WEB_ORIGIN,
      SESSION_CSRF_SECRET: 'secure-test-csrf-secret-key-32-chars!!',
      APP_DATABASE_URL: appUrl,
    });
    class SecureCookieModule {}
    Module({
      controllers: [AuthController],
      providers: [
        { provide: API_ENV_TOKEN, useValue: secureEnv },
        { provide: DB_CLIENT_TOKEN, useValue: appDb },
        SessionService,
        AuthorizationService,
        AccessGuard,
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    })(SecureCookieModule);
    const secureApp = await NestFactory.create<NestFastifyApplication>(
      SecureCookieModule,
      new FastifyAdapter({ trustProxy: false }),
      { logger: false },
    );
    secureApp.setGlobalPrefix('api');
    await secureApp.register(fastifyCookie);
    registerPrivateCachePolicy(secureApp.getHttpAdapter().getInstance());
    await secureApp.init();
    await secureApp.getHttpAdapter().getInstance().ready();
    try {
      const res = await secureApp.inject({
        method: 'POST',
        url: '/api/auth/dev/login',
        headers: { origin: WEB_ORIGIN },
        payload: { canonicalCode: 'USR-S01' },
      });
      expect(res.statusCode).toBe(200);
      const { rawHeader } = getSetCookieValue(res.headers, SESSION_COOKIE_NAME_SECURE);
      expect(rawHeader).toMatch(/HttpOnly/i);
      expect(rawHeader).toMatch(/Secure/i);
      expect(rawHeader).toMatch(/SameSite=Lax/i);
      expect(rawHeader).toMatch(/Path=\//i);
    } finally {
      await secureApp.close();
    }
  });

  it('enforces (idp_issuer, idp_subject) binding, HttpOnly cookie, and hashed DB token storage', async () => {
    // Valid sub with WRONG issuer MUST fail (never binds on sub alone)
    const badIss = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      payload: { idpIssuer: 'https://evil-idp.invalid', idpSubject: 'sso-sub-s01' },
    });
    expect(badIss.statusCode).toBe(401);

    const s01 = await loginAs({
      idpIssuer: 'https://demo-idp.invalid',
      idpSubject: 'sso-sub-s01',
    });
    expect(s01.setCookieRaw).toMatch(/HttpOnly/i);
    expect(s01.setCookieRaw).toMatch(/SameSite=Lax/i);

    const rawToken = s01.cookie.split('=')[1]!;
    const digest = sha256Hex(rawToken);
    const [stored] = await migDb.db
      .select({ tokenSha256: sessions.tokenSha256 })
      .from(sessions)
      .where(eq(sessions.tokenSha256, digest));
    expect(stored?.tokenSha256).toBe(digest);
    expect(stored?.tokenSha256).not.toBe(rawToken);
  });

  it('enforces Student own/cross-student/cross-season/role-escalation/CSRF/logout rules', async () => {
    const s01 = await loginAs({ canonicalCode: 'USR-S01' });
    const s02 = await loginAs({ canonicalCode: 'USR-S02' });

    // Authorized own record in 2026-27
    const ownOk = await app.inject({
      method: 'GET',
      url: `/api/access/seasons/${season26Id}/students/${s01Id}/record`,
      headers: { cookie: s01.cookie },
    });
    expect(ownOk.statusCode).toBe(200);
    expect(ownOk.json()).toMatchObject({ rollNumber: '26DEMO001' });

    // Cross-student denied
    const crossStudent = await app.inject({
      method: 'GET',
      url: `/api/access/seasons/${season26Id}/students/${s02Id}/record`,
      headers: { cookie: s01.cookie },
    });
    expect(crossStudent.statusCode).toBe(403);
    expect(crossStudent.json()).toMatchObject({ code: 'CROSS_STUDENT_ACCESS_FORBIDDEN' });

    // Cross-season denied
    const crossSeason = await app.inject({
      method: 'GET',
      url: `/api/access/seasons/${season27Id}/students/${s01Id}/record`,
      headers: { cookie: s01.cookie },
    });
    expect(crossSeason.statusCode).toBe(403);
    expect(crossSeason.json()).toMatchObject({ code: 'CROSS_SEASON_ACCESS_FORBIDDEN' });

    // Unauthorized role access (drive, approval-check, admin audit)
    const driveDenied = await app.inject({
      method: 'GET',
      url: `/api/access/drives/${driveAsterId}`,
      headers: { cookie: s01.cookie },
    });
    expect(driveDenied.statusCode).toBe(403);

    const approvalDenied = await app.inject({
      method: 'POST',
      url: `/api/access/seasons/${season26Id}/students/${s02Id}/approval-check`,
      headers: { cookie: s01.cookie, [CSRF_HEADER_NAME]: s01.csrf, origin: WEB_ORIGIN },
    });
    expect(approvalDenied.statusCode).toBe(403);

    const auditDenied = await app.inject({
      method: 'GET',
      url: '/api/admin/audit-events',
      headers: { cookie: s01.cookie },
    });
    expect(auditDenied.statusCode).toBe(403);

    // CSRF missing, wrong-session CSRF, and forged Origin
    const noCsrf = await app.inject({
      method: 'POST',
      url: '/api/auth/context',
      headers: { cookie: s01.cookie, origin: WEB_ORIGIN },
      payload: { role: 'STUDENT' },
    });
    expect(noCsrf.statusCode).toBe(403);
    expect(noCsrf.json()).toMatchObject({ code: 'CSRF_TOKEN_INVALID' });

    const stolenCsrf = await app.inject({
      method: 'POST',
      url: '/api/auth/context',
      headers: { cookie: s01.cookie, [CSRF_HEADER_NAME]: s02.csrf, origin: WEB_ORIGIN },
      payload: { role: 'STUDENT' },
    });
    expect(stolenCsrf.statusCode).toBe(403);
    expect(stolenCsrf.json()).toMatchObject({ code: 'CSRF_TOKEN_INVALID' });

    const badOrigin = await app.inject({
      method: 'POST',
      url: '/api/auth/context',
      headers: {
        cookie: s01.cookie,
        [CSRF_HEADER_NAME]: s01.csrf,
        origin: 'https://evil.example',
      },
      payload: { role: 'STUDENT' },
    });
    expect(badOrigin.statusCode).toBe(403);
    expect(badOrigin.json()).toMatchObject({ code: 'CSRF_ORIGIN_INVALID' });

    // Role escalation denied
    const esc = await app.inject({
      method: 'POST',
      url: '/api/auth/context',
      headers: { cookie: s01.cookie, [CSRF_HEADER_NAME]: s01.csrf, origin: WEB_ORIGIN },
      payload: { role: 'ADMIN' },
    });
    expect(esc.statusCode).toBe(403);
    expect(esc.json()).toMatchObject({ code: 'ROLE_ESCALATION_FORBIDDEN' });

    // Logout revokes session immediately
    const out = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie: s01.cookie, [CSRF_HEADER_NAME]: s01.csrf, origin: WEB_ORIGIN },
    });
    expect(out.statusCode).toBe(200);
    const afterOut = await app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: { cookie: s01.cookie },
    });
    expect(afterOut.statusCode).toBe(401);
  });

  it('enforces dual-role separation, self-approval ban, Q13 COI drive lock, and bulk self-impact check', async () => {
    const s11 = await loginAs({ canonicalCode: 'USR-S11' });
    // Defaults conservatively to STUDENT context
    expect(s11.json.activeRoleContext).toBe('STUDENT');

    // In STUDENT context, cannot inspect S01 or manage drives
    expect(
      (await app.inject({
        method: 'GET',
        url: `/api/access/seasons/${season26Id}/students/${s01Id}/record`,
        headers: { cookie: s11.cookie },
      })).statusCode,
    ).toBe(403);

    // Switch to COORDINATOR context cleanly -> MUST rotate session token & CSRF token
    const switched = await app.inject({
      method: 'POST',
      url: '/api/auth/context',
      headers: { cookie: s11.cookie, [CSRF_HEADER_NAME]: s11.csrf, origin: WEB_ORIGIN },
      payload: { role: 'COORDINATOR', seasonId: season26Id },
    });
    expect(switched.statusCode).toBe(200);
    expect(switched.json()).toMatchObject({ activeRoleContext: 'COORDINATOR' });

    const rotatedCookieParsed = getSetCookieValue(switched.headers, SESSION_COOKIE_NAME_DEV);
    const rotatedCookie = `${SESSION_COOKIE_NAME_DEV}=${rotatedCookieParsed.value}`;
    const rotatedCsrf = String(switched.json<Record<string, unknown>>().csrfToken);
    expect(rotatedCookie).not.toBe(s11.cookie);
    expect(rotatedCsrf).not.toBe(s11.csrf);

    // Previous session token MUST be invalidated immediately
    const oldCookieReuse = await app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: { cookie: s11.cookie },
    });
    expect(oldCookieReuse.statusCode).toBe(401);

    // Obsolete CSRF token paired with NEW cookie MUST fail
    const oldCsrfWithNewCookie = await app.inject({
      method: 'POST',
      url: `/api/access/seasons/${season26Id}/students/${s01Id}/approval-check`,
      headers: { cookie: rotatedCookie, [CSRF_HEADER_NAME]: s11.csrf, origin: WEB_ORIGIN },
    });
    expect(oldCsrfWithNewCookie.statusCode).toBe(403);
    expect(oldCsrfWithNewCookie.json()).toMatchObject({ code: 'CSRF_TOKEN_INVALID' });

    // Self-approval HARD BAN even in rotated COORDINATOR context
    const selfApprove = await app.inject({
      method: 'POST',
      url: `/api/access/seasons/${season26Id}/students/${s11Id}/approval-check`,
      headers: {
        cookie: rotatedCookie,
        [CSRF_HEADER_NAME]: rotatedCsrf,
        origin: WEB_ORIGIN,
        'x-user-id': adm01Id,
      },
      payload: { actorUserId: adm01Id },
    });
    expect(selfApprove.statusCode).toBe(403);
    expect(selfApprove.json()).toMatchObject({ code: 'SELF_ACTION_FORBIDDEN' });

    // Non-self check passes with rotated cookie + rotated CSRF
    const otherApprove = await app.inject({
      method: 'POST',
      url: `/api/access/seasons/${season26Id}/students/${s01Id}/approval-check`,
      headers: { cookie: rotatedCookie, [CSRF_HEADER_NAME]: rotatedCsrf, origin: WEB_ORIGIN },
    });
    expect(otherApprove.statusCode).toBe(200);

    // Q13 COI drive lock: S11 participates on Aster Labs roster -> blocked!
    const coiDrive = await app.inject({
      method: 'GET',
      url: `/api/access/drives/${driveAsterId}`,
      headers: { cookie: rotatedCookie },
    });
    expect(coiDrive.statusCode).toBe(403);
    expect(coiDrive.json()).toMatchObject({ code: 'CONFLICT_OF_INTEREST_DRIVE_LOCK' });

    // Concurrent context-switch race: exactly ONE succeeds (200), the other fails (409/401)
    const [raceA, raceB] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/auth/context',
        headers: { cookie: rotatedCookie, [CSRF_HEADER_NAME]: rotatedCsrf, origin: WEB_ORIGIN },
        payload: { role: 'STUDENT', seasonId: season26Id },
      }),
      app.inject({
        method: 'POST',
        url: '/api/auth/context',
        headers: { cookie: rotatedCookie, [CSRF_HEADER_NAME]: rotatedCsrf, origin: WEB_ORIGIN },
        payload: { role: 'STUDENT', seasonId: season26Id },
      }),
    ]);
    const raceCodes = [raceA.statusCode, raceB.statusCode].sort((a, b) => a - b);
    expect(raceCodes[0]).toBe(200);
    expect([401, 409]).toContain(raceCodes[1]);

    // Bulk union check blocks when actor appears in omitted/included affected set
    await expect(
      authz.assertBulkNoSelfImpact(
        {
          userId: s11Id,
          canonicalCode: 'USR-S11',
          fullName: 'S11',
          institutionalEmail: 's11@demo.invalid',
          isSyntheticDemo: true,
          sessionId: '00000000-0000-0000-0000-000000000000',
          sessionTokenSha256: '0'.repeat(64),
          activeRoleContext: 'COORDINATOR',
          availableRoles: [],
          csrfToken: '0'.repeat(64),
          expiresAt: new Date(Date.now() + 60_000),
        },
        [s01Id, s11Id],
        { entityType: 'roster_revision', entityId: 'bulk-test', seasonId: season26Id },
      ),
    ).rejects.toMatchObject({ status: 403, code: 'SELF_ACTION_FORBIDDEN' });
  });

  it('enforces assigned-drive, cross-drive, cross-season, expired session, undecorated route, and live role revocation', async () => {
    const c02 = await loginAs({ canonicalCode: 'USR-C02', activeRoleContext: 'COORDINATOR' });
    const adm = await loginAs({ canonicalCode: 'USR-ADM01', activeRoleContext: 'ADMIN' });

    // Authorized assigned drive & covered student record
    expect(
      (await app.inject({
        method: 'GET',
        url: `/api/access/drives/${driveAsterId}`,
        headers: { cookie: c02.cookie },
      })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({
        method: 'GET',
        url: `/api/access/seasons/${season26Id}/students/${s01Id}/record`,
        headers: { cookie: c02.cookie },
      })).statusCode,
    ).toBe(200);

    // Unassigned drive & non-existent UUID return identical 403 (no existence leak)
    const unAssigned = await app.inject({
      method: 'GET',
      url: `/api/access/drives/${driveUnassignedId}`,
      headers: { cookie: c02.cookie },
    });
    const fakeUuid = await app.inject({
      method: 'GET',
      url: '/api/access/drives/99999999-9999-4999-8999-999999999999',
      headers: { cookie: c02.cookie },
    });
    expect(unAssigned.statusCode).toBe(403);
    expect(fakeUuid.statusCode).toBe(403);
    expect(unAssigned.json().code).toBe(fakeUuid.json().code);

    // Cross-season coordinator drive denied
    expect(
      (await app.inject({
        method: 'GET',
        url: `/api/access/drives/${drive27Id}`,
        headers: { cookie: c02.cookie },
      })).statusCode,
    ).toBe(403);

    // Undecorated route fails closed even for Admin!
    const undec = await app.inject({
      method: 'GET',
      url: '/api/test-undecorated/secret',
      headers: { cookie: adm.cookie },
    });
    expect(undec.statusCode).toBe(403);
    expect(undec.json()).toMatchObject({ code: 'MISSING_ACCESS_POLICY' });

    // Admin self-revocation blocked
    const selfRevoke = await app.inject({
      method: 'POST',
      url: `/api/admin/role-assignments/${admRoleGrantId}/revoke`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: { reason: 'Testing self-revocation block.' },
    });
    expect(selfRevoke.statusCode).toBe(403);
    expect(selfRevoke.json()).toMatchObject({ code: 'SELF_ACTION_FORBIDDEN' });

    // Expired session rejected via PostgreSQL clock_timestamp()
    const expiredUser = await loginAs({ canonicalCode: 'USR-S02' });
    const expiredDigest = sha256Hex(expiredUser.cookie.split('=')[1]!);
    await migDb.db
      .update(sessions)
      .set({
        createdAt: sql`clock_timestamp() - interval '2 hours'`,
        expiresAt: sql`clock_timestamp() - interval '1 minute'`,
      })
      .where(eq(sessions.tokenSha256, expiredDigest));
    expect(
      (await app.inject({
        method: 'GET',
        url: '/api/auth/session',
        headers: { cookie: expiredUser.cookie },
      })).statusCode,
    ).toBe(401);

    // Revoking C02's coordinator grant immediately kills active session
    const revRes = await app.inject({
      method: 'POST',
      url: `/api/admin/role-assignments/${c02RoleGrantId}/revoke`,
      headers: { cookie: adm.cookie, [CSRF_HEADER_NAME]: adm.csrf, origin: WEB_ORIGIN },
      payload: { reason: 'Task 4.1 revocation verification.' },
    });
    expect(revRes.statusCode).toBe(200);
    expect(
      (await app.inject({
        method: 'GET',
        url: `/api/access/drives/${driveAsterId}`,
        headers: { cookie: c02.cookie },
      })).statusCode,
    ).toBe(401);

    // A manually-live session row referencing the revoked grant still fails 403 ROLE_GRANT_REVOKED
    const syntheticRaw = 'live-token-for-revoked-grant-1234567890';
    await migDb.db.insert(sessions).values({
      userId: c02Id,
      tokenSha256: sha256Hex(syntheticRaw),
      activeRoleContext: 'COORDINATOR',
      expiresAt: sql`clock_timestamp() + interval '1 hour'`,
    });
    const revokedGrantRes = await app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: { cookie: `${SESSION_COOKIE_NAME_DEV}=${syntheticRaw}` },
    });
    expect(revokedGrantRes.statusCode).toBe(403);
    expect(revokedGrantRes.json()).toMatchObject({ code: 'ROLE_GRANT_REVOKED' });

    // Audit history accessible by Admin and records security denials
    const auditRes = await app.inject({
      method: 'GET',
      url: '/api/admin/audit-events?limit=50',
      headers: { cookie: adm.cookie },
    });
    expect(auditRes.statusCode).toBe(200);
    const actions = new Set(auditRes.json<Array<{ action: string }>>().map((a) => a.action));
    expect(actions.has('SELF_ACTION_DENIED')).toBe(true);
    expect(actions.has('ROLE_ESCALATION_DENIED')).toBe(true);
    expect(actions.has('CROSS_STUDENT_ACCESS_DENIED')).toBe(true);
    expect(actions.has('COI_DRIVE_ACCESS_DENIED')).toBe(true);
    expect(actions.has('ROLE_GRANT_REVOKED')).toBe(true);

    // Runtime portal_app STILL cannot UPDATE or DELETE audit_events
    await expect(
      appDb.db.update(auditEvents).set({ reason: 'tamper' }).where(sql`true`),
    ).rejects.toThrow();
    await expect(
      appDb.db.delete(auditEvents).where(sql`true`),
    ).rejects.toThrow();
  });

  it('applies private, no-store & merged Vary: Cookie across authenticated success and error API responses (PM-02)', async () => {
    const adm = await (async () => {
      const r = await app.inject({
        method: 'POST',
        url: '/api/auth/dev/login',
        headers: { origin: WEB_ORIGIN },
        payload: { canonicalCode: 'USR-ADM01', activeRoleContext: 'ADMIN' },
      });
      expect(r.statusCode).toBe(200);
      expect(r.headers['cache-control']).toBe('private, no-store, max-age=0');
      expect(r.headers['pragma']).toBe('no-cache');
      expect(r.headers['expires']).toBe('0');
      expect(String(r.headers['vary'] ?? '').toLowerCase()).toContain('cookie');
      return {
        cookie: `${SESSION_COOKIE_NAME_DEV}=${getSetCookieValue(r.headers, SESSION_COOKIE_NAME_DEV).value}`,
        csrf: String(r.json<Record<string, unknown>>().csrfToken),
      };
    })();

    const checks = [
      { method: 'GET' as const, url: '/api/auth/session', headers: { cookie: adm.cookie }, expectedStatus: 200 },
      { method: 'GET' as const, url: '/api/admin/audit-events?limit=5', headers: { cookie: adm.cookie }, expectedStatus: 200 },
      { method: 'GET' as const, url: `/api/access/drives/${driveAsterId}`, headers: { cookie: adm.cookie }, expectedStatus: 200 },
      { method: 'GET' as const, url: `/api/access/seasons/${season26Id}/students/${s01Id}/record`, headers: { cookie: adm.cookie }, expectedStatus: 200 },
      // Error responses MUST also carry private, no-store + Vary: Cookie
      { method: 'GET' as const, url: '/api/auth/session', headers: {}, expectedStatus: 401 },
      { method: 'GET' as const, url: '/api/admin/audit-events', headers: {}, expectedStatus: 401 },
    ];

    for (const c of checks) {
      const res = await app.inject({ method: c.method, url: c.url, headers: c.headers });
      expect(res.statusCode).toBe(c.expectedStatus);
      expect(res.headers['cache-control']).toBe('private, no-store, max-age=0');
      expect(res.headers['pragma']).toBe('no-cache');
      expect(res.headers['expires']).toBe('0');
      expect(String(res.headers['vary'] ?? '').toLowerCase()).toContain('cookie');
    }

    // Public health & OIDC status endpoints remain exempt from private no-store override
    const health = await app.inject({ method: 'GET', url: '/api/health/live' });
    expect(health.statusCode).toBe(200);
    expect(health.headers['cache-control']).toBeUndefined();
    const oidc = await app.inject({ method: 'GET', url: '/api/auth/oidc/status' });
    expect(oidc.statusCode).toBe(200);
    expect(oidc.headers['cache-control']).toBeUndefined();
  });

  it('persists exactly one sanitized denial audit event per request ID after tx rollback & handles unknown FK refs safely (PM-03)', async () => {
    const admLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      headers: { origin: WEB_ORIGIN },
      payload: { canonicalCode: 'USR-ADM01', activeRoleContext: 'ADMIN' },
    });
    const admCookie = `${SESSION_COOKIE_NAME_DEV}=${getSetCookieValue(admLogin.headers, SESSION_COOKIE_NAME_DEV).value}`;
    const admCsrf = String(admLogin.json<Record<string, unknown>>().csrfToken);

    const [admGrant] = await migDb.db
      .select()
      .from(userRoleAssignments)
      .where(and(eq(userRoleAssignments.userId, adm01Id), eq(userRoleAssignments.role, 'ADMIN')));

    // 1. Rolled-back self-revocation denial MUST leave exactly 1 SELF_ACTION_DENIED row & grant untouched
    const selfRevRes = await app.inject({
      method: 'POST',
      url: `/api/admin/role-assignments/${admGrant!.id}/revoke`,
      headers: { cookie: admCookie, [CSRF_HEADER_NAME]: admCsrf, origin: WEB_ORIGIN },
      payload: { reason: 'PM-03 self-revocation persistence check.' },
    });
    expect(selfRevRes.statusCode).toBe(403);
    const selfRevReqId = String(selfRevRes.json<{ requestId: string }>().requestId);
    const selfRevRows = await migDb.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.requestId, selfRevReqId));
    expect(selfRevRows).toHaveLength(1);
    expect(selfRevRows[0]).toMatchObject({
      action: 'SELF_ACTION_DENIED',
      actorUserId: adm01Id,
      targetStudentUserId: adm01Id,
    });
    const [grantAfter] = await migDb.db
      .select()
      .from(userRoleAssignments)
      .where(eq(userRoleAssignments.id, admGrant!.id));
    expect(grantAfter?.revokedAt).toBeNull();

    // 2. Rolled-back role escalation during sign-in MUST leave exactly 1 ROLE_ESCALATION_DENIED row
    const escRes = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      headers: { origin: WEB_ORIGIN },
      payload: { canonicalCode: 'USR-S01', activeRoleContext: 'ADMIN' },
    });
    expect(escRes.statusCode).toBe(403);
    const escReqId = String(escRes.json<{ requestId: string }>().requestId);
    const escRows = await migDb.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.requestId, escReqId));
    expect(escRows).toHaveLength(1);
    expect(escRows[0]).toMatchObject({
      action: 'ROLE_ESCALATION_DENIED',
      actorUserId: s01Id,
    });

    // 3. Coordinator accessing unknown/non-existent drive UUID returns identical 403 & persists exactly 1 denial row
    const coordLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      headers: { origin: WEB_ORIGIN },
      payload: { canonicalCode: 'USR-S11', activeRoleContext: 'COORDINATOR' },
    });
    expect(coordLogin.statusCode).toBe(200);
    const coordCookie = `${SESSION_COOKIE_NAME_DEV}=${getSetCookieValue(coordLogin.headers, SESSION_COOKIE_NAME_DEV).value}`;
    const bogusDriveId = '00000000-0000-4000-8000-000000009999';
    const driveRes = await app.inject({
      method: 'GET',
      url: `/api/access/drives/${bogusDriveId}`,
      headers: { cookie: coordCookie },
    });
    expect(driveRes.statusCode).toBe(403);
    expect(driveRes.json()).toMatchObject({ code: 'UNASSIGNED_DRIVE_FORBIDDEN' });
    const driveReqId = String(driveRes.json<{ requestId: string }>().requestId);
    const driveRows = await migDb.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.requestId, driveReqId));
    expect(driveRows).toHaveLength(1);
    expect(driveRows[0]).toMatchObject({
      action: 'UNASSIGNED_DRIVE_DENIED',
      effectiveDriveId: null,
    });

    // 4. Unknown FK targets passed to writeDenialAuditSafely trigger 23503 retry with unresolved_refs=true
    const { writeDenialAuditSafely } = await import('../../dist/auth/denial-audit.js');
    const fkReqId = `req-pm03-fk-${Date.now()}`;
    const persisted = await writeDenialAuditSafely(appDb.db, {
      seasonId: '00000000-0000-4000-8000-000000009991',
      actorUserId: s01Id,
      actingRoleContext: 'STUDENT',
      effectiveDriveId: bogusDriveId,
      targetStudentUserId: '00000000-0000-4000-8000-000000009992',
      entityType: 'drive',
      entityId: bogusDriveId,
      action: 'CROSS_DRIVE_ACCESS_DENIED',
      reason: 'PM-03 live FK 23503 fallback test.',
      requestId: fkReqId,
    });
    expect(persisted).toBe(true);
    const fkRows = await migDb.db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.requestId, fkReqId));
    expect(fkRows).toHaveLength(1);
    expect(fkRows[0]).toMatchObject({
      seasonId: null,
      effectiveDriveId: null,
      targetStudentUserId: null,
      metadataRedacted: { unresolved_refs: true },
    });
  });

  it('serializes sensitive writes against role-grant revocation in both orderings without deadlocks (PM-07)', async () => {
    const suffix = Date.now().toString(36);
    const [testAdm] = await migDb.db
      .insert(users)
      .values({
        canonicalCode: `USR-PM07-${suffix}`,
        fullName: 'PM07 Test Admin',
        institutionalEmail: `pm07-${suffix}@demo.invalid`,
        isSyntheticDemo: true,
        status: 'ACTIVE',
      })
      .returning();
    const [grant] = await migDb.db
      .insert(userRoleAssignments)
      .values({
        userId: testAdm!.id,
        seasonId: null,
        role: 'ADMIN',
        canCreateDrives: false,
        assignedByUserId: adm01Id,
      })
      .returning();

    const pool1 = createDatabaseClient(appUrl, { max: 2 });
    const pool2 = createDatabaseClient(appUrl, { max: 2 });
    const observer = createDatabaseClient(migratorUrl, { max: 1 });
    try {
      const waitForBlocked = async (pid: number) => {
        for (let i = 0; i < 80; i++) {
          const r = await observer.pool.query(
            `SELECT 1 FROM pg_locks WHERE pid = $1 AND NOT granted`,
            [pid],
          );
          if (r.rows.length > 0) return;
          await new Promise((res) => setTimeout(res, 25));
        }
        throw new Error(`PID ${pid} never entered lock wait`);
      };

      // Ordering 1: Revocation acquires FOR UPDATE first -> sensitive FOR SHARE waits, then sees 0 rows post-commit
      const cRev1 = await pool1.pool.connect();
      const cOp1 = await pool2.pool.connect();
      try {
        const opPid = (await cOp1.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
        await cRev1.query('BEGIN');
        await cRev1.query(
          `SELECT id FROM app.user_role_assignments WHERE id = $1 FOR UPDATE`,
          [grant!.id],
        );

        await cOp1.query('BEGIN');
        const opPromise = cOp1.query(
          `SELECT id FROM app.user_role_assignments
           WHERE user_id = $1 AND season_id IS NULL AND role = 'ADMIN' AND revoked_at IS NULL
           FOR SHARE LIMIT 1`,
          [testAdm!.id],
        );
        await waitForBlocked(opPid);

        await cRev1.query(
          `UPDATE app.user_role_assignments SET revoked_at = clock_timestamp(), revoke_reason = 'PM07 order 1' WHERE id = $1`,
          [grant!.id],
        );
        await cRev1.query('COMMIT');

        const opRows = await opPromise;
        await cOp1.query('ROLLBACK');
        expect(opRows.rows).toHaveLength(0);
      } finally {
        cRev1.release();
        cOp1.release();
      }

      // Ordering 2: Fresh grant; sensitive op acquires FOR SHARE first -> revocation FOR UPDATE waits cleanly until op commits
      const [grant2] = await migDb.db
        .insert(userRoleAssignments)
        .values({
          userId: testAdm!.id,
          seasonId: null,
          role: 'ADMIN',
          canCreateDrives: false,
          assignedByUserId: adm01Id,
        })
        .returning();
      const cOp2 = await pool1.pool.connect();
      const cRev2 = await pool2.pool.connect();
      try {
        const revPid = (await cRev2.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]!.pid;
        await cOp2.query('BEGIN');
        const shareRes = await cOp2.query(
          `SELECT id FROM app.user_role_assignments
           WHERE user_id = $1 AND season_id IS NULL AND role = 'ADMIN' AND revoked_at IS NULL
           FOR SHARE LIMIT 1`,
          [testAdm!.id],
        );
        expect(shareRes.rows).toHaveLength(1);

        await cRev2.query('BEGIN');
        const revPromise = cRev2.query(
          `SELECT id FROM app.user_role_assignments WHERE id = $1 FOR UPDATE`,
          [grant2!.id],
        );
        await waitForBlocked(revPid);

        // Authorized op completes cleanly before revocation commits
        await cOp2.query('COMMIT');
        await revPromise;
        await cRev2.query(
          `UPDATE app.user_role_assignments SET revoked_at = clock_timestamp(), revoke_reason = 'PM07 order 2' WHERE id = $1`,
          [grant2!.id],
        );
        await cRev2.query('COMMIT');

        const [after2] = await migDb.db
          .select()
          .from(userRoleAssignments)
          .where(eq(userRoleAssignments.id, grant2!.id));
        expect(after2?.revokedAt).not.toBeNull();
      } finally {
        cOp2.release();
        cRev2.release();
      }
    } finally {
      await Promise.all([pool1.pool.end(), pool2.pool.end(), observer.pool.end()]);
    }
  });
});
