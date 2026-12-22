import 'reflect-metadata';
import zlib from 'node:zlib';
import fastifyCookie from '@fastify/cookie';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  CSRF_HEADER_NAME,
  DEFAULT_EXCEL_UPLOAD_LIMITS,
  SESSION_COOKIE_NAME_DEV,
  type EligibilityRunPreviewView,
  type RoleEligibilityWorkspaceView,
  type RosterRevisionComparisonView,
} from '@placemd/contracts';
import {
  and,
  applications,
  assertLiveTestDatabaseIdentity,
  buildSecurityTestDbSpecs,
  createDatabaseClient,
  driveAssignments,
  driveRoleRevisions,
  driveRoles,
  drives,
  eligibilityReviewEvents,
  eq,
  externalIdentities,
  logicalNotifications,
  notificationBatches,
  placementSeasons,
  rosterEntries,
  rosterRevisions,
  seasonMemberships,
  sql,
  studentProfiles,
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
import { EligibilityController } from '../../dist/eligibility/eligibility.controller.js';
import { EligibilityService } from '../../dist/eligibility/eligibility.service.js';
import { loadApiEnv } from '../../dist/env.js';
import {
  XLSX_MIME_TYPE,
  registerXlsxBodyParser,
} from '../../dist/excel/excel-limits.js';
import { parseEligibilityWorkbookDirect } from '../../dist/excel/ooxml-parser.js';
import { API_ENV_TOKEN, DB_CLIENT_TOKEN } from '../../dist/tokens.js';

function getCookie(headers: Record<string, string | string[] | undefined>): string {
  const raw = headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const hit = list.find((item) => item.startsWith(`${SESSION_COOKIE_NAME_DEV}=`));
  if (!hit) throw new Error('Missing dev session cookie');
  return `${SESSION_COOKIE_NAME_DEV}=${hit.slice(SESSION_COOKIE_NAME_DEV.length + 1).split(';')[0] ?? ''}`;
}

function xmlEsc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildXlsx(
  rows: Array<Array<{ v: string; type?: 'str' | 'num' | 'formula' }>>,
  meta?: Record<string, string>,
): Buffer {
  const colRef = (i: number) => {
    let n = i + 1;
    let out = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      out = String.fromCharCode(65 + rem) + out;
      n = Math.floor((n - 1) / 26);
    }
    return out;
  };
  const makeSheetXml = (data: Array<Array<{ v: string; type?: 'str' | 'num' | 'formula' }>>) =>
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>` +
    data
      .map(
        (r, rIdx) =>
          `<row r="${rIdx + 1}">` +
          r
            .map((c, cIdx) => {
              const ref = `${colRef(cIdx)}${rIdx + 1}`;
              if (c.type === 'num') return `<c r="${ref}" t="n"><v>${xmlEsc(c.v)}</v></c>`;
              if (c.type === 'formula') {
                return `<c r="${ref}" t="str"><f>${xmlEsc(c.v)}</f><v>26T52S01</v></c>`;
              }
              return `<c r="${ref}" t="inlineStr"><is><t>${xmlEsc(c.v)}</t></is></c>`;
            })
            .join('') +
          `</row>`,
      )
      .join('') +
    `</sheetData></worksheet>`;

  const files: Array<{ name: string; content: Buffer }> = [
    {
      name: '[Content_Types].xml',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?>` +
          `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
          `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
          `<Default Extension="xml" ContentType="application/xml"/>` +
          `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
          `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
          (meta
            ? `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
            : '') +
          `</Types>`,
      ),
    },
    {
      name: '_rels/.rels',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
          `</Relationships>`,
      ),
    },
    {
      name: 'xl/workbook.xml',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?>` +
          `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
          `<sheets>` +
          `<sheet name="ELIGIBLE_ROSTER" sheetId="1" r:id="rId1"/>` +
          (meta ? `<sheet name="_HANDOFF_META" sheetId="2" r:id="rId2"/>` : '') +
          `</sheets></workbook>`,
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
          (meta
            ? `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>`
            : '') +
          `</Relationships>`,
      ),
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      content: Buffer.from(makeSheetXml(rows)),
    },
  ];
  if (meta) {
    const metaRows: Array<Array<{ v: string }>> = [
      [{ v: 'key' }, { v: 'value' }],
      ...Object.entries(meta).map(([k, v]) => [{ v: k }, { v }]),
    ];
    files.push({
      name: 'xl/worksheets/sheet2.xml',
      content: Buffer.from(makeSheetXml(metaRows)),
    });
  }

  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const comp = zlib.deflateRawSync(f.content);
    const crc = crc32(f.content);
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(8, 8);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(comp.length, 18);
    lfh.writeUInt32LE(f.content.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    localParts.push(lfh, nameBuf, comp);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(8, 10);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(comp.length, 20);
    cdh.writeUInt32LE(f.content.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE(offset, 42);
    centralParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + comp.length;
  }
  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function hdr(rows: string[]): Array<{ v: string }> {
  return rows.map((v) => ({ v }));
}

describe('Task 5.2a Eligibility Roster Import & PlaceD Handoff HTTP + PG18 suite', () => {
  const migratorUrl = process.env.TEST_MIGRATOR_DATABASE_URL;
  const appUrl = process.env.TEST_APP_DATABASE_URL;
  if (!migratorUrl || !appUrl) {
    throw new Error('FAIL_CLOSED: TEST_MIGRATOR_DATABASE_URL and TEST_APP_DATABASE_URL required.');
  }

  const WEB_ORIGIN = 'http://127.0.0.1:5173';
  const FUTURE_ISO = '2027-07-01T12:30:00.000Z';

  let app: NestFastifyApplication;
  let appDb: DatabaseClient;
  let migDb: DatabaseClient;

  let season26Id = '';
  let otherSeasonId = '';
  let admId = '';
  let coordId = '';
  let viewOnlyCoordId = '';
  let dualS11Id = '';
  let s2MemId = '';
  let driveId = '';
  let roleId = '';
  let selfDriveId = '';
  let selfRoleId = '';
  let perfDriveId = '';
  let perfRoleId = '';

  const loginAs = async (
    canonicalCode: string,
    activeRoleContext: 'STUDENT' | 'COORDINATOR' | 'ADMIN',
  ) => {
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
  };

  const stageFile = async (
    auth: { cookie: string; csrf: string },
    targetDriveId: string,
    targetRoleId: string,
    meta: Record<string, unknown>,
    payload: Buffer,
  ) => {
    return app.inject({
      method: 'POST',
      url: `/api/drives/${targetDriveId}/roles/${targetRoleId}/eligibility/runs/stage`,
      headers: {
        cookie: auth.cookie,
        [CSRF_HEADER_NAME]: auth.csrf,
        origin: WEB_ORIGIN,
        'content-type': XLSX_MIME_TYPE,
        'x-eligibility-meta': encodeURIComponent(JSON.stringify(meta)),
      },
      payload,
    });
  };

  beforeAll(async () => {
    await assertLiveTestDatabaseIdentity(buildSecurityTestDbSpecs(process.env));
    appDb = createDatabaseClient(appUrl, { max: 8 });
    migDb = createDatabaseClient(migratorUrl, { max: 4 });

    const env = loadApiEnv({
      NODE_ENV: 'test',
      APP_MODE: 'demo',
      ENABLE_DEV_AUTH: 'true',
      WEB_ORIGIN,
      SESSION_CSRF_SECRET: 'test-t52a-csrf-secret-key-at-least-32-chars!!',
      APP_DATABASE_URL: appUrl,
    });

    class EligibilityTestModule {}
    Module({
      controllers: [AuthController, EligibilityController],
      providers: [
        { provide: API_ENV_TOKEN, useValue: env },
        { provide: DB_CLIENT_TOKEN, useValue: appDb },
        SessionService,
        AuthorizationService,
        AccessGuard,
        EligibilityService,
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    })(EligibilityTestModule);

    app = await NestFactory.create<NestFastifyApplication>(
      EligibilityTestModule,
      new FastifyAdapter({ trustProxy: false }),
      { logger: false },
    );
    app.setGlobalPrefix('api');
    await app.register(fastifyCookie);
    registerPrivateCachePolicy(app.getHttpAdapter().getInstance());
    registerXlsxBodyParser(app.getHttpAdapter().getInstance(), env.excelUploadLimits.maxFileBytes);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    const [s26] = await migDb.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2026-27'));
    season26Id = s26!.id;

    await migDb.db
      .insert(placementSeasons)
      .values({
        code: '2025-26-T52',
        name: 'T52 Previous Season',
        status: 'ARCHIVED',
        startsAt: new Date('2025-07-01T00:00:00.000Z'),
        endsAt: new Date('2026-06-30T23:59:59.000Z'),
      })
      .onConflictDoNothing({ target: placementSeasons.code });
    const [sOld] = await migDb.db
      .select()
      .from(placementSeasons)
      .where(eq(placementSeasons.code, '2025-26-T52'));
    otherSeasonId = sOld!.id;

    const loadUser = async (code: string) => {
      const [u] = await migDb.db.select().from(users).where(eq(users.canonicalCode, code));
      return u!;
    };
    admId = (await loadUser('USR-ADM01')).id;

    const ensureUser = async (code: string, name: string, email: string, roles: Array<'STUDENT' | 'COORDINATOR'>) => {
      await migDb.db
        .insert(users)
        .values({ canonicalCode: code, fullName: name, institutionalEmail: email, isSyntheticDemo: true, status: 'ACTIVE' })
        .onConflictDoNothing({ target: users.canonicalCode });
      const u = await loadUser(code);
      await migDb.db
        .insert(externalIdentities)
        .values({
          userId: u.id,
          idpIssuer: 'https://demo-idp.invalid',
          idpSubject: `sso-${code.toLowerCase()}`,
          hostedDomain: 'demo.invalid',
          emailVerified: true,
          boundByUserId: admId,
        })
        .onConflictDoNothing();
      for (const r of roles) {
        await migDb.db
          .insert(userRoleAssignments)
          .values({
            userId: u.id,
            seasonId: season26Id,
            role: r,
            canCreateDrives: r === 'COORDINATOR',
            assignedByUserId: admId,
          })
          .onConflictDoNothing();
      }
      return u.id;
    };

    coordId = await ensureUser('USR-T52-C01', 'T52 Lead Coordinator', 't52-c01@demo.invalid', ['COORDINATOR']);
    viewOnlyCoordId = await ensureUser('USR-T52-CVIEW', 'T52 View Only', 't52-cview@demo.invalid', ['COORDINATOR']);
    await ensureUser('USR-T52-CUNASS', 'T52 Unassigned Coord', 't52-cunass@demo.invalid', ['COORDINATOR']);
    dualS11Id = await ensureUser('USR-T52-S11', 'T52 Dual Student', 't52-s11@demo.invalid', ['STUDENT', 'COORDINATOR']);

    const ensureStudent = async (
      code: string,
      name: string,
      roll: string,
      branch: string,
      status: 'VERIFIED_ACTIVE' | 'PENDING_VERIFY' = 'VERIFIED_ACTIVE',
      targetSeasonId = season26Id,
      regRev = 1,
    ) => {
      await migDb.db
        .insert(users)
        .values({ canonicalCode: code, fullName: name, institutionalEmail: `${code.toLowerCase()}@demo.invalid`, isSyntheticDemo: true, status: 'ACTIVE' })
        .onConflictDoNothing({ target: users.canonicalCode });
      const u = await loadUser(code);
      await migDb.db
        .insert(seasonMemberships)
        .values({
          seasonId: targetSeasonId,
          userId: u.id,
          rollNumber: roll,
          programmeType: 'B_TECH',
          programmeBranch: branch,
          registrationStatus: status,
          registeredAt: new Date(),
        })
        .onConflictDoNothing();
      const [m] = await migDb.db
        .select()
        .from(seasonMemberships)
        .where(and(eq(seasonMemberships.seasonId, targetSeasonId), eq(seasonMemberships.userId, u.id)));
      await migDb.db
        .insert(studentProfiles)
        .values({ seasonMembershipId: m!.id, registerRevision: regRev })
        .onConflictDoNothing();
      return { userId: u.id, memId: m!.id };
    };

    // Dual-role coordinator ALSO has a verified student membership in 2026-27
    await migDb.db
      .insert(seasonMemberships)
      .values({
        seasonId: season26Id,
        userId: dualS11Id,
        rollNumber: '26T52S11',
        programmeType: 'B_TECH',
        programmeBranch: 'CSE',
        registrationStatus: 'VERIFIED_ACTIVE',
        registeredAt: new Date(),
      })
      .onConflictDoNothing();
    await migDb.db
      .select()
      .from(seasonMemberships)
      .where(and(eq(seasonMemberships.seasonId, season26Id), eq(seasonMemberships.userId, dualS11Id)));

    await ensureStudent('USR-T52-S01', 'Aarav T52', '26T52S01', 'CSE', 'VERIFIED_ACTIVE', season26Id, 2);
    s2MemId = (await ensureStudent('USR-T52-S02', 'Meera T52', '26T52S02', 'ECE', 'VERIFIED_ACTIVE', season26Id, 2)).memId;
    await ensureStudent('USR-T52-S03', 'Kabir T52', '26T52S03', 'ME', 'VERIFIED_ACTIVE', season26Id, 2);
    await ensureStudent('USR-T52-S04', 'Diya T52', '0026T52S04', 'CSE', 'VERIFIED_ACTIVE', season26Id, 2); // leading zeros!
    await ensureStudent('USR-T52-S05', 'Unverified T52', '26T52S05', 'ECE', 'PENDING_VERIFY');
    await ensureStudent('USR-T52-OLD', 'Old Season T52', '25T52OLD', 'CSE', 'VERIFIED_ACTIVE', otherSeasonId);

    // Primary test drive
    const [drv] = await migDb.db
      .insert(drives)
      .values({
        seasonId: season26Id,
        driveCode: 'DRV-T52-MAIN',
        companyName: 'Vector Labs T52',
        recruiterContactEmail: 'vector-t52@demo.invalid',
        status: 'PUBLISHED',
        createdByUserId: coordId,
      })
      .returning();
    driveId = drv!.id;
    const [rl] = await migDb.db
      .insert(driveRoles)
      .values({
        seasonId: season26Id,
        driveId,
        roleCode: 'ROLE-T52-ENG',
        title: 'Systems Engineer',
        description: 'Synthetic systems role for T52.',
        locations: ['Noida'],
        publishedAt: new Date(),
        jobType: 'FTE',
        status: 'PUBLISHED_OPEN',
        ctcDisclosureStatus: 'DISCLOSED',
        annualCtcInr: '1800000.00',
        cutoffAt: new Date(FUTURE_ISO),
      })
      .returning();
    roleId = rl!.id;

    await migDb.db.insert(driveAssignments).values([
      { seasonId: season26Id, driveId, userId: coordId, scope: 'FULL_COORDINATOR', status: 'ACTIVE', assignedByUserId: admId },
      { seasonId: season26Id, driveId, userId: viewOnlyCoordId, scope: 'VIEW_ONLY', status: 'ACTIVE', assignedByUserId: admId },
      {
        seasonId: season26Id,
        driveId,
        userId: dualS11Id,
        scope: 'FULL_COORDINATOR',
        status: 'LOCKED_CONFLICT_OF_INTEREST',
        lockReason: 'Dual-role student participant restriction',
        assignedByUserId: admId,
      },
    ]);

    // Seed an existing application & verified offer for s2 (who will later be omitted in FULL_REPLACEMENT!)
    await migDb.db.insert(applications).values({
      seasonId: season26Id,
      driveId,
      driveRoleId: roleId,
      seasonMembershipId: s2MemId,
      receiptCode: 'RCPT-T52-S02',
      status: 'LOCKED_CLOSED',
      activeVersionNo: 1,
      submittedAt: new Date(),
      lockedAt: new Date(),
    });
    await migDb.db.insert(verifiedOffers).values({
      offerCode: 'OFF-T52-S02',
      seasonId: season26Id,
      seasonMembershipId: s2MemId,
      driveId,
      driveRoleId: roleId,
      companyName: 'Vector Labs T52',
      jobType: 'FTE',
      annualCtcInr: '1800000.00',
      evidenceRef: 'synthetic://offer-s02',
      verifiedByUserId: admId,
      verifiedAt: new Date(),
      writebackIdempotencyKey: 'WB-T52-OFF-S02',
    });

    // Self-conflict drive where dualS11 is BOTH FULL_COORDINATOR and in roster
    const [sd] = await migDb.db
      .insert(drives)
      .values({
        seasonId: season26Id,
        driveCode: 'DRV-T52-SELF',
        companyName: 'Self Conflict Corp',
        recruiterContactEmail: 'self-t52@demo.invalid',
        status: 'PUBLISHED',
        createdByUserId: admId,
      })
      .returning();
    selfDriveId = sd!.id;
    const [sr] = await migDb.db
      .insert(driveRoles)
      .values({
        seasonId: season26Id,
        driveId: selfDriveId,
        roleCode: 'ROLE-T52-SELF',
        title: 'Analyst',
        description: 'Synthetic self-conflict role for T52.',
        locations: ['Noida'],
        publishedAt: new Date(),
        jobType: 'FTE',
        status: 'PUBLISHED_OPEN',
        ctcDisclosureStatus: 'DISCLOSED',
        annualCtcInr: '1200000.00',
        cutoffAt: new Date(FUTURE_ISO),
      })
      .returning();
    selfRoleId = sr!.id;
    await migDb.db.insert(driveAssignments).values([
      { seasonId: season26Id, driveId: selfDriveId, userId: dualS11Id, scope: 'FULL_COORDINATOR', status: 'ACTIVE', assignedByUserId: admId },
      { seasonId: season26Id, driveId: selfDriveId, userId: coordId, scope: 'FULL_COORDINATOR', status: 'ACTIVE', assignedByUserId: admId },
    ]);

    // Dedicated drive for 500-row large-cohort stage+confirm performance test
    const [pd] = await migDb.db
      .insert(drives)
      .values({
        seasonId: season26Id,
        driveCode: 'DRV-T52-PERF',
        companyName: 'Scale Bench Corp',
        recruiterContactEmail: 'scale-t52@demo.invalid',
        status: 'PUBLISHED',
        createdByUserId: coordId,
      })
      .returning();
    perfDriveId = pd!.id;
    const [pr] = await migDb.db
      .insert(driveRoles)
      .values({
        seasonId: season26Id,
        driveId: perfDriveId,
        roleCode: 'ROLE-T52-PERF',
        title: 'Scale Engineer',
        description: 'Synthetic scale role for T52.',
        locations: ['Noida'],
        publishedAt: new Date(),
        jobType: 'FTE',
        status: 'PUBLISHED_OPEN',
        ctcDisclosureStatus: 'DISCLOSED',
        annualCtcInr: '1500000.00',
        cutoffAt: new Date(FUTURE_ISO),
      })
      .returning();
    perfRoleId = pr!.id;
    await migDb.db.insert(driveAssignments).values({
      seasonId: season26Id,
      driveId: perfDriveId,
      userId: coordId,
      scope: 'FULL_COORDINATOR',
      status: 'ACTIVE',
      assignedByUserId: admId,
    });
  });

  afterAll(async () => {
    await app?.close();
    await appDb?.pool.end();
    await migDb?.pool.end();
  });

  it('serves hardened standardized .xlsx template and rejects unauthorized/COI/view-only downloads', async () => {
    const coord = await loginAs('USR-T52-C01', 'COORDINATOR');
    const viewOnly = await loginAs('USR-T52-CVIEW', 'COORDINATOR');
    const unassigned = await loginAs('USR-T52-CUNASS', 'COORDINATOR');
    const student = await loginAs('USR-T52-S11', 'STUDENT');

    const okRes = await app.inject({
      method: 'GET',
      url: `/api/drives/${driveId}/roles/${roleId}/eligibility/template`,
      headers: { cookie: coord.cookie },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.headers['content-type']).toBe(XLSX_MIME_TYPE);
    expect(okRes.headers['x-content-type-options']).toBe('nosniff');
    expect(okRes.headers['cache-control']).toContain('no-store');
    expect(okRes.headers['content-disposition']).toContain('attachment;');
    const parsed = await parseEligibilityWorkbookDirect(okRes.rawPayload, DEFAULT_EXCEL_UPLOAD_LIMITS);
    expect(parsed.meta.drive_role_id).toBe('ROLE-T52-ENG');

    for (const denied of [viewOnly, unassigned, student]) {
      const r = await app.inject({
        method: 'GET',
        url: `/api/drives/${driveId}/roles/${roleId}/eligibility/template`,
        headers: { cookie: denied.cookie },
      });
      expect(r.statusCode).toBe(403);
    }
  });

  it('detects every row-level blocking error, rejects approval, and exports neutralized validation report .xlsx', async () => {
    const coord = await loginAs('USR-T52-C01', 'COORDINATOR');
    const badSheet = buildXlsx(
      [
        hdr(['Roll Number', 'Full Name', 'Branch', 'Season', 'Drive ID', 'Role ID', 'Eligibility Verdict']),
        [{ v: 'CONCAT("26T52","S01")', type: 'formula' }, { v: 'Aarav T52' }, { v: 'CSE' }, { v: '2026-27' }, { v: 'DRV-T52-MAIN' }, { v: 'ROLE-T52-ENG' }, { v: 'ELIGIBLE' }],
        [{ v: '2600001', type: 'num' }, { v: 'Numeric' }, { v: 'CSE' }, { v: '2026-27' }, { v: 'DRV-T52-MAIN' }, { v: 'ROLE-T52-ENG' }, { v: 'ELIGIBLE' }],
        [{ v: '=cmd|"/C calc"!A0' }, { v: 'FormulaPrefix' }, { v: 'CSE' }, { v: '2026-27' }, { v: 'DRV-T52-MAIN' }, { v: 'ROLE-T52-ENG' }, { v: 'ELIGIBLE' }],
        [{ v: '26T52S01' }, { v: 'Aarav T52' }, { v: 'CSE' }, { v: '2026-27' }, { v: 'DRV-T52-MAIN' }, { v: 'ROLE-T52-ENG' }, { v: 'ELIGIBLE' }],
        [{ v: '26T52S01' }, { v: 'Aarav T52' }, { v: 'CSE' }, { v: '2026-27' }, { v: 'DRV-T52-MAIN' }, { v: 'ROLE-T52-ENG' }, { v: 'ELIGIBLE' }], // duplicate
        [{ v: '99UNKNOWN' }, { v: 'Ghost' }, { v: 'CSE' }, { v: '2026-27' }, { v: 'DRV-T52-MAIN' }, { v: 'ROLE-T52-ENG' }, { v: 'ELIGIBLE' }],
        [{ v: '25T52OLD' }, { v: 'Old Season T52' }, { v: 'CSE' }, { v: '2026-27' }, { v: 'DRV-T52-MAIN' }, { v: 'ROLE-T52-ENG' }, { v: 'ELIGIBLE' }], // other season
        [{ v: '26T52S02' }, { v: 'Wrong Name' }, { v: 'ECE' }, { v: '2026-27' }, { v: 'DRV-T52-MAIN' }, { v: 'ROLE-T52-ENG' }, { v: 'ELIGIBLE' }], // ambiguous name mismatch
        [{ v: '26T52S03' }, { v: 'Kabir T52' }, { v: 'ECE' }, { v: '2026-27' }, { v: 'DRV-T52-MAIN' }, { v: 'ROLE-T52-ENG' }, { v: 'ELIGIBLE' }], // branch mismatch
        [{ v: '26T52S05' }, { v: 'Unverified T52' }, { v: 'ECE' }, { v: '2026-27' }, { v: 'DRV-T52-MAIN' }, { v: 'ROLE-T52-ENG' }, { v: 'ELIGIBLE' }], // unverified
        [{ v: '26T52S04' }, { v: 'Diya T52' }, { v: 'CSE' }, { v: '2026-27' }, { v: 'DRV-T52-MAIN' }, { v: 'ROLE-T52-ENG' }, { v: 'MAYBE' }], // bad verdict
        [{ v: '0026T52S04' }, { v: 'Diya T52' }, { v: 'CSE' }, { v: '2026-27' }, { v: 'WRONG-DRV' }, { v: 'ROLE-T52-ENG' }, { v: 'ELIGIBLE' }], // wrong drive
      ],
      { schema_version: '1.0', season_id: '2026-27', drive_id: 'DRV-T52-MAIN', drive_role_id: 'ROLE-T52-ENG' },
    );

    const res = await stageFile(
      coord,
      driveId,
      roleId,
      { originalFilename: 'bad-errors.xlsx', sourceRevision: 'ERR-r1', importMode: 'FULL_REPLACEMENT' },
      badSheet,
    );
    expect(res.statusCode).toBe(200);
    const body = res.json<EligibilityRunPreviewView>();
    expect(body.run.status).toBe('REJECTED_ERRORS');
    expect(body.canApprove).toBe(false);
    expect(body.run.diff.blockingErrorCount).toBe(11);
    const outcomes = new Set(body.entries.map((e) => e.validationOutcome));
    expect(outcomes.has('MALFORMED_IDENTIFIER')).toBe(true);
    expect(outcomes.has('DUPLICATE_IN_FILE')).toBe(true);
    expect(outcomes.has('UNKNOWN_ROLL_NUMBER')).toBe(true);
    expect(outcomes.has('WRONG_SEASON')).toBe(true);
    expect(outcomes.has('AMBIGUOUS_MATCH')).toBe(true);
    expect(outcomes.has('UNREGISTERED_OR_UNVERIFIED')).toBe(true);
    expect(outcomes.has('WRONG_DRIVE')).toBe(true);

    // Downloadable validation report
    const repRes = await app.inject({
      method: 'GET',
      url: `/api/drives/${driveId}/roles/${roleId}/eligibility/runs/${body.run.id}/report`,
      headers: { cookie: coord.cookie },
    });
    expect(repRes.statusCode).toBe(200);
    expect(repRes.headers['content-type']).toBe(XLSX_MIME_TYPE);

    // Wrong _HANDOFF_META season / drive / role rejected immediately
    const wrongMeta = buildXlsx(
      [hdr(['Roll Number']), [{ v: '26T52S01' }]],
      { schema_version: '1.0', season_id: '2099-00', drive_id: 'DRV-T52-MAIN', drive_role_id: 'ROLE-T52-ENG' },
    );
    const wrongMetaRes = await stageFile(
      coord,
      driveId,
      roleId,
      { originalFilename: 'wrong-meta.xlsx', sourceRevision: 'WM-1' },
      wrongMeta,
    );
    expect(wrongMetaRes.statusCode).toBe(422);
    expect(wrongMetaRes.json<Record<string, unknown>>().code).toBe('WRONG_SEASON');

    // PlaceD producer without policy_revision rejected
    const noPolicyRes = await stageFile(
      coord,
      driveId,
      roleId,
      { originalFilename: 'placed-nopol.xlsx', sourceRevision: 'PL-1', producer: 'PLACED' },
      buildXlsx([hdr(['Roll Number']), [{ v: '26T52S01' }]]),
    );
    expect(noPolicyRes.statusCode).toBe(422);
    expect(noPolicyRes.json<Record<string, unknown>>().code).toBe('POLICY_REVISION_REQUIRED');
  });

  it('finalizes v1, rejects idempotent re-upload/tamper/race, flags FULL_REPLACEMENT omissions without rejecting applications/offers, and runs set-exact diff', async () => {
    const coord = await loginAs('USR-T52-C01', 'COORDINATOR');
    const unassigned = await loginAs('USR-T52-CUNASS', 'COORDINATOR');
    const viewOnly = await loginAs('USR-T52-CVIEW', 'COORDINATOR');

    // Stage v1: S01 + S02 ELIGIBLE, S04 (leading zeros!) ELIGIBLE, S03 NEEDS_REVIEW, S05 INELIGIBLE
    const beforeJobsRes = await migDb.db.execute<{ id: string }>(sql`SELECT id::text AS id FROM pgboss.job`);
    const beforeJobIds = new Set(beforeJobsRes.rows.map((r) => r.id));

    const v1Buf = buildXlsx([
      hdr(['Roll Number', 'Full Name', 'Branch', 'Eligibility Verdict', 'Reason Code']),
      [{ v: '26T52S01' }, { v: 'Aarav T52' }, { v: 'CSE' }, { v: 'ELIGIBLE' }, { v: '' }],
      [{ v: '26T52S02' }, { v: 'Meera T52' }, { v: 'ECE' }, { v: 'ELIGIBLE' }, { v: '' }],
      [{ v: '0026T52S04' }, { v: 'Diya T52' }, { v: 'CSE' }, { v: 'ELIGIBLE' }, { v: '' }],
      [{ v: '26T52S05' }, { v: 'Unverified T52' }, { v: 'ECE' }, { v: 'INELIGIBLE' }, { v: 'PENDING_DOC' }],
    ]);
    // Read current max register_revision across season so parallel suites bumping another student never break freshness
    const maxRevRes = await migDb.db.execute<{ mx: number }>(
      sql`SELECT COALESCE(MAX(register_revision), 0)::int AS mx FROM app.student_profiles`,
    );
    const liveMaxRegRev = maxRevRes.rows[0]?.mx ?? 2;

    const st1 = await stageFile(
      coord,
      driveId,
      roleId,
      {
        originalFilename: 'roster-v1.xlsx',
        sourceRevision: 'AllDB-r1',
        importMode: 'FULL_REPLACEMENT',
        academicRegisterRev: liveMaxRegRev,
        preparedAtUtc: new Date(Date.now() + 60_000).toISOString(),
      },
      v1Buf,
    );
    expect(st1.statusCode).toBe(200);
    const p1 = st1.json<EligibilityRunPreviewView>();
    expect(p1.canApprove).toBe(true);
    expect(p1.run.previewToken).toBeTruthy();
    expect(p1.run.diff.addedCount).toBe(3);
    expect(p1.run.diff.explicitIneligibleCount).toBe(1);

    // Tampered token rejected
    const badTok = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles/${roleId}/eligibility/runs/${p1.run.id}/confirm`,
      headers: { cookie: coord.cookie, [CSRF_HEADER_NAME]: coord.csrf, origin: WEB_ORIGIN },
      payload: {
        previewToken: 't'.repeat(32),
        fileSha256: p1.run.fileSha256,
        expectedRosterRevisionNo: 0,
        confirmReviewed: true,
      },
    });
    expect(badTok.statusCode).toBe(403);

    // Tampered file digest rejected
    const badHash = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles/${roleId}/eligibility/runs/${p1.run.id}/confirm`,
      headers: { cookie: coord.cookie, [CSRF_HEADER_NAME]: coord.csrf, origin: WEB_ORIGIN },
      payload: {
        previewToken: p1.run.previewToken,
        fileSha256: '0'.repeat(64),
        expectedRosterRevisionNo: 0,
        confirmReviewed: true,
      },
    });
    expect(badHash.statusCode).toBe(409);

    // Concurrent finalization: idempotent replay succeeds cleanly OR race fails cleanly (zero duplicate revision)
    const confirmPayload = {
      previewToken: p1.run.previewToken,
      fileSha256: p1.run.fileSha256,
      expectedRosterRevisionNo: 0,
      confirmReviewed: true,
    };
    const [c1, c2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/drives/${driveId}/roles/${roleId}/eligibility/runs/${p1.run.id}/confirm`,
        headers: { cookie: coord.cookie, [CSRF_HEADER_NAME]: coord.csrf, origin: WEB_ORIGIN },
        payload: confirmPayload,
      }),
      app.inject({
        method: 'POST',
        url: `/api/drives/${driveId}/roles/${roleId}/eligibility/runs/${p1.run.id}/confirm`,
        headers: { cookie: coord.cookie, [CSRF_HEADER_NAME]: coord.csrf, origin: WEB_ORIGIN },
        payload: confirmPayload,
      }),
    ]);
    expect(c1.statusCode).toBe(200);
    expect(c2.statusCode).toBe(200);
    const replays = [c1.json<{ idempotentReplay: boolean; revisionNo: number }>(), c2.json<{ idempotentReplay: boolean; revisionNo: number }>()];
    expect(replays.map((r) => r.revisionNo)).toEqual([1, 1]);
    expect(replays.filter((r) => !r.idempotentReplay)).toHaveLength(1);
    expect(replays.filter((r) => r.idempotentReplay)).toHaveLength(1);

    // Verify ZERO auto-notifications or pg-boss jobs emitted for this drive role!
    const batches = await migDb.db.select().from(notificationBatches).where(eq(notificationBatches.driveRoleId, roleId));
    const notices = await migDb.db
      .select()
      .from(logicalNotifications)
      .where(sql`${logicalNotifications.idempotencyKey} ILIKE '%T52%' OR ${logicalNotifications.batchId} IN (SELECT id FROM app.notification_batches WHERE drive_role_id = ${roleId})`);
    // A13: Assert zero NEW pg-boss jobs created by import/confirm (immune to retained completed jobs from db:integration)
    const afterJobsRes = await migDb.db.execute<{ id: string }>(sql`SELECT id::text AS id FROM pgboss.job`);
    const newJobIds = afterJobsRes.rows.map((r) => r.id).filter((id) => !beforeJobIds.has(id));
    expect(batches).toHaveLength(0);
    expect(notices).toHaveLength(0);
    expect(newJobIds).toHaveLength(0);

    // Unassigned & VIEW_ONLY read-only coordinators CANNOT see INELIGIBLE_INTERNAL rows!
    for (const reader of [unassigned, viewOnly]) {
      const wsRes = await app.inject({
        method: 'GET',
        url: `/api/drives/${driveId}/roles/${roleId}/eligibility`,
        headers: { cookie: reader.cookie },
      });
      expect(wsRes.statusCode).toBe(200);
      const ws = wsRes.json<RoleEligibilityWorkspaceView>();
      expect(ws.canManage).toBe(false);
      expect(ws.rosterEntries.some((e) => e.status === 'INELIGIBLE_INTERNAL')).toBe(false);
      expect(ws.counts.ineligibleInternal).toBe(0);
    }

    // Re-uploading identical approved eligible set yields NO_CHANGES_DETECTED
    const sameRes = await stageFile(
      coord,
      driveId,
      roleId,
      {
        originalFilename: 'roster-v1-dup.xlsx',
        sourceRevision: 'AllDB-r1-dup',
        importMode: 'FULL_REPLACEMENT',
        academicRegisterRev: liveMaxRegRev,
        preparedAtUtc: new Date(Date.now() + 65_000).toISOString(),
      },
      buildXlsx([
        hdr(['Roll Number']),
        [{ v: '26T52S01' }],
        [{ v: '26T52S02' }],
        [{ v: '0026T52S04' }],
      ]),
    );
    expect(sameRes.json<EligibilityRunPreviewView>().run.status).toBe('NO_CHANGES_DETECTED');

    // Stage stale-source v2 (swapped IDs! Count=3 still, S02 omitted -> flagged, S03 added!)
    const v2Stale = await stageFile(
      coord,
      driveId,
      roleId,
      {
        originalFilename: 'roster-v2-stale.xlsx',
        sourceRevision: 'AllDB-r2',
        importMode: 'FULL_REPLACEMENT',
        academicRegisterRev: 1, // OLDER than live registerRevision 2!
        preparedAtUtc: '2026-12-22T08:00:00.000Z', // OLDER than v1!
      },
      buildXlsx([
        hdr(['Roll Number', 'Eligibility Verdict']),
        [{ v: '26T52S01' }, { v: 'ELIGIBLE' }],
        [{ v: '26T52S03' }, { v: 'ELIGIBLE' }], // swapped in
        [{ v: '0026T52S04' }, { v: 'ELIGIBLE' }],
      ]),
    );
    const p2 = v2Stale.json<EligibilityRunPreviewView>();
    expect(p2.run.staleWarning).toBe(true);
    expect(p2.run.diff.omittedNeedsReviewCount).toBe(1);
    expect(p2.run.diff.addedCount).toBe(1);
    expect(p2.run.diff.validEligibleCount).toBe(3);

    // Without allowStaleOverride -> 409 STALE_SOURCE_ACK_REQUIRED
    const noAck = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles/${roleId}/eligibility/runs/${p2.run.id}/confirm`,
      headers: { cookie: coord.cookie, [CSRF_HEADER_NAME]: coord.csrf, origin: WEB_ORIGIN },
      payload: {
        previewToken: p2.run.previewToken,
        fileSha256: p2.run.fileSha256,
        expectedRosterRevisionNo: 1,
        confirmReviewed: true,
      },
    });
    expect(noAck.statusCode).toBe(409);
    expect(noAck.json<Record<string, unknown>>().code).toBe('STALE_SOURCE_ACK_REQUIRED');

    // Stage a separate competing preview to test STALE_PREVIEW after v2 commits
    const pRace = (
      await stageFile(
        coord,
        driveId,
        roleId,
        { originalFilename: 'competing.xlsx', sourceRevision: 'COMP-1', importMode: 'INCREMENTAL' },
        buildXlsx([hdr(['Roll Number']), [{ v: '26T52S03' }]]),
      )
    ).json<EligibilityRunPreviewView>();

    // Confirm v2 WITH stale override + reason
    const okV2 = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles/${roleId}/eligibility/runs/${p2.run.id}/confirm`,
      headers: { cookie: coord.cookie, [CSRF_HEADER_NAME]: coord.csrf, origin: WEB_ORIGIN },
      payload: {
        previewToken: p2.run.previewToken,
        fileSha256: p2.run.fileSha256,
        expectedRosterRevisionNo: 1,
        confirmReviewed: true,
        allowStaleOverride: true,
        staleOverrideReason: 'Verified snapshot authorized for T52 regression check.',
      },
    });
    expect(okV2.statusCode).toBe(200);
    expect(okV2.json<{ revisionNo: number }>().revisionNo).toBe(2);

    // Competing preview is now superseded/stale
    const staleRes = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles/${roleId}/eligibility/runs/${pRace.run.id}/confirm`,
      headers: { cookie: coord.cookie, [CSRF_HEADER_NAME]: coord.csrf, origin: WEB_ORIGIN },
      payload: {
        previewToken: pRace.run.previewToken,
        fileSha256: pRace.run.fileSha256,
        expectedRosterRevisionNo: 1,
        confirmReviewed: true,
      },
    });
    expect(staleRes.statusCode).toBe(409);

    // Verify S02 is FLAGGED (NOT rejected!), and existing application + verified offer stay intact!
    const [s2Entry] = await migDb.db
      .select()
      .from(rosterEntries)
      .where(and(eq(rosterEntries.driveRoleId, roleId), eq(rosterEntries.seasonMembershipId, s2MemId)));
    expect(s2Entry!.status).toBe('ELIGIBLE_FLAGGED_FOR_REVIEW');
    expect(s2Entry!.staleSyncPending).toBe(true);
    const [s2App] = await migDb.db
      .select()
      .from(applications)
      .where(and(eq(applications.driveRoleId, roleId), eq(applications.seasonMembershipId, s2MemId)));
    expect(s2App!.status).toBe('LOCKED_CLOSED');
    const [s2Offer] = await migDb.db
      .select()
      .from(verifiedOffers)
      .where(eq(verifiedOffers.seasonMembershipId, s2MemId));
    expect(s2Offer!.offerCode).toBe('OFF-T52-S02');

    // Set-exact revision comparison detects swapped IDs AND separates omitted vs excluded vs held!
    const cmpRes = await app.inject({
      method: 'GET',
      url: `/api/drives/${driveId}/roles/${roleId}/eligibility/revisions/2/compare?base=1`,
      headers: { cookie: coord.cookie },
    });
    expect(cmpRes.statusCode).toBe(200);
    const cmp = cmpRes.json<RosterRevisionComparisonView>();
    expect(cmp.addedRolls).toEqual(['26T52S03']);
    expect(cmp.omittedFlaggedRolls).toEqual(['26T52S02']);
    expect(cmp.explicitlyExcludedRolls).toEqual([]);
    expect(cmp.heldForReviewRolls).toEqual([]);
    expect(cmp.removedFromSetRolls).toEqual(['26T52S02']);
    expect(cmp.unchangedCount).toBe(2);
    expect(cmp.totalTargetMembers).toBe(3);

    // INCREMENTAL mode retains S01, S03 (unlisted & kept!), adds S02, AND explicitly marks S04 NEEDS_REVIEW!
    const incStage = (
      await stageFile(
        coord,
        driveId,
        roleId,
        {
          originalFilename: 'inc-v3.xlsx',
          sourceRevision: 'INC-r3',
          importMode: 'INCREMENTAL',
          producer: 'PLACED',
          policyRevision: 'PLACED-MANUAL-1',
          academicRegisterRev: liveMaxRegRev + 10,
          preparedAtUtc: new Date(Date.now() + 90_000).toISOString(),
        },
        buildXlsx([
          hdr(['Roll Number', 'Eligibility Verdict']),
          [{ v: '26T52S02' }, { v: 'ELIGIBLE' }],
          [{ v: '0026T52S04' }, { v: 'NEEDS_REVIEW' }],
        ]),
      )
    ).json<EligibilityRunPreviewView>();
    expect(incStage.run.isVerifiedPlaceDHandoff).toBe(false);
    expect(incStage.run.metadataTrustLabel).toBe('Self-reported PlaceD label (unverified)');
    expect(incStage.run.diff.currentlyEligibleCount).toBe(3);
    expect(incStage.run.diff.newlyEligibleCount).toBe(1);
    expect(incStage.run.diff.retainedInFileCount).toBe(0);
    expect(incStage.run.diff.retainedUnlistedCount).toBe(2); // S01 & S03 unlisted & kept!
    expect(incStage.run.diff.retainedTotalCount).toBe(2);
    expect(incStage.run.diff.explicitlyExcludedFromApprovedCount).toBe(1); // S04 moved from approved -> NEEDS_REVIEW
    expect(incStage.run.diff.totalEligibleAfterApproval).toBe(3);
    expect(incStage.run.diff.projectedApprovedRosterCount).toBe(3);
    const incConfirm = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles/${roleId}/eligibility/runs/${incStage.run.id}/confirm`,
      headers: { cookie: coord.cookie, [CSRF_HEADER_NAME]: coord.csrf, origin: WEB_ORIGIN },
      payload: {
        previewToken: incStage.run.previewToken,
        fileSha256: incStage.run.fileSha256,
        expectedRosterRevisionNo: 2,
        confirmReviewed: true,
        allowStaleOverride: incStage.run.staleWarning,
        staleOverrideReason: incStage.run.staleWarning
          ? 'Revalidating omitted student S02 using updated incremental extract.'
          : null,
      },
    });
    expect(incConfirm.statusCode).toBe(200);
    const [rev3] = await migDb.db
      .select()
      .from(rosterRevisions)
      .where(and(eq(rosterRevisions.driveRoleId, roleId), eq(rosterRevisions.revisionNo, 3)));
    expect(rev3!.approvedCount).toBe(3);

    // Verify v2 -> v3 comparison classifies S04 strictly as heldForReviewRolls (NOT omitted!)
    const cmp3 = (
      await app.inject({
        method: 'GET',
        url: `/api/drives/${driveId}/roles/${roleId}/eligibility/revisions/3/compare?base=2`,
        headers: { cookie: coord.cookie },
      })
    ).json<RosterRevisionComparisonView>();
    expect(cmp3.addedRolls).toEqual(['26T52S02']);
    expect(cmp3.heldForReviewRolls).toEqual(['0026T52S04']);
    expect(cmp3.omittedFlaggedRolls).toEqual([]);
    expect(cmp3.explicitlyExcludedRolls).toEqual([]);

    // FULL_REPLACEMENT v4 regression: previously approved S01 (INELIGIBLE) and S02 (NEEDS_REVIEW) must NOT emit OMITTED_FROM_NEW_LIST;
    // ONLY genuinely omitted S03 may be flagged as OMITTED_FROM_NEW_LIST!
    const fullV4Stage = (
      await stageFile(
        coord,
        driveId,
        roleId,
        {
          originalFilename: 'full-v4-explicit-vs-omitted.xlsx',
          sourceRevision: 'FULL-r4',
          importMode: 'FULL_REPLACEMENT',
          academicRegisterRev: liveMaxRegRev + 10,
          preparedAtUtc: new Date(Date.now() + 120_000).toISOString(),
        },
        buildXlsx([
          hdr(['Roll Number', 'Eligibility Verdict', 'Reason Code']),
          [{ v: '26T52S01' }, { v: 'INELIGIBLE' }, { v: 'OFFER_LIMIT_REVIEW' }],
          [{ v: '26T52S02' }, { v: 'NEEDS_REVIEW' }, { v: 'BACKLOG_CHECK' }],
          [{ v: '0026T52S04' }, { v: 'ELIGIBLE' }, { v: '' }],
        ]),
      )
    ).json<EligibilityRunPreviewView>();
    expect(fullV4Stage.run.diff.currentlyEligibleCount).toBe(3); // S01, S02, S03
    expect(fullV4Stage.run.diff.newlyEligibleCount).toBe(1); // S04 restored
    expect(fullV4Stage.run.diff.explicitlyExcludedCount).toBe(1); // S01
    expect(fullV4Stage.run.diff.unresolvedCount).toBe(1); // S02
    expect(fullV4Stage.run.diff.explicitlyExcludedFromApprovedCount).toBe(2); // S01 + S02
    expect(fullV4Stage.run.diff.omittedNeedsReviewCount).toBe(1); // ONLY S03!
    expect(fullV4Stage.run.diff.totalEligibleAfterApproval).toBe(1); // S04
    const s1Rows = fullV4Stage.entries.filter((e) => e.normalizedRollNumber === '26T52S01');
    const s2Rows = fullV4Stage.entries.filter((e) => e.normalizedRollNumber === '26T52S02');
    const s3Rows = fullV4Stage.entries.filter((e) => e.normalizedRollNumber === '26T52S03');
    expect(s1Rows).toHaveLength(1);
    expect(s1Rows[0]!.validationOutcome).toBe('MATCHED_ELIGIBLE');
    expect(s1Rows[0]!.verdict).toBe('INELIGIBLE');
    expect(s2Rows).toHaveLength(1);
    expect(s2Rows[0]!.validationOutcome).toBe('MATCHED_ELIGIBLE');
    expect(s2Rows[0]!.verdict).toBe('NEEDS_REVIEW');
    expect(s3Rows).toHaveLength(1);
    expect(s3Rows[0]!.validationOutcome).toBe('OMITTED_FROM_NEW_LIST');

    const v4Confirm = await app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles/${roleId}/eligibility/runs/${fullV4Stage.run.id}/confirm`,
      headers: { cookie: coord.cookie, [CSRF_HEADER_NAME]: coord.csrf, origin: WEB_ORIGIN },
      payload: {
        previewToken: fullV4Stage.run.previewToken,
        fileSha256: fullV4Stage.run.fileSha256,
        expectedRosterRevisionNo: 3,
        confirmReviewed: true,
      },
    });
    expect(v4Confirm.statusCode).toBe(200);
    const v4Ws = v4Confirm.json<{ workspace: RoleEligibilityWorkspaceView }>().workspace;
    expect(v4Ws.rosterEntries.find((r) => r.rollNumber === '26T52S01')?.status).toBe('INELIGIBLE_INTERNAL');
    expect(v4Ws.rosterEntries.find((r) => r.rollNumber === '26T52S02')?.status).toBe('NEEDS_REVIEW');
    expect(v4Ws.rosterEntries.find((r) => r.rollNumber === '26T52S03')?.status).toBe('ELIGIBLE_FLAGGED_FOR_REVIEW');
    expect(v4Ws.rosterEntries.find((r) => r.rollNumber === '0026T52S04')?.status).toBe('ELIGIBLE_APPROVED');

    // Verify S02's application & verified offer still intact after v4!
    const [s2AppAfterV4] = await migDb.db
      .select()
      .from(applications)
      .where(and(eq(applications.driveRoleId, roleId), eq(applications.seasonMembershipId, s2MemId)));
    expect(s2AppAfterV4!.status).toBe('LOCKED_CLOSED');
    const [s2OfferAfterV4] = await migDb.db
      .select()
      .from(verifiedOffers)
      .where(eq(verifiedOffers.seasonMembershipId, s2MemId));
    expect(s2OfferAfterV4!.offerCode).toBe('OFF-T52-S02');

    const cmp4 = (
      await app.inject({
        method: 'GET',
        url: `/api/drives/${driveId}/roles/${roleId}/eligibility/revisions/4/compare?base=3`,
        headers: { cookie: coord.cookie },
      })
    ).json<RosterRevisionComparisonView>();
    expect(cmp4.addedRolls).toEqual(['0026T52S04']);
    expect(cmp4.explicitlyExcludedRolls).toEqual(['26T52S01']);
    expect(cmp4.heldForReviewRolls).toEqual(['26T52S02']);
    expect(cmp4.omittedFlaggedRolls).toEqual(['26T52S03']);
    expect(cmp4.unchangedCount).toBe(0);

    const revEvents = await migDb.db
      .select()
      .from(eligibilityReviewEvents)
      .where(eq(eligibilityReviewEvents.driveRoleId, roleId));
    expect(revEvents.length).toBeGreaterThanOrEqual(5);
  }, 20_000);

  it('enforces dual-role COI lock and anti-self-impact across BOTH included and omitted rows', async () => {
    const dualCoord = await loginAs('USR-T52-S11', 'COORDINATOR');
    const otherCoord = await loginAs('USR-T52-C01', 'COORDINATOR');

    // Before dualS11 is in the roster, staging a file that INCLUDES dualS11 is BLOCKED!
    const selfInc = (
      await stageFile(
        dualCoord,
        selfDriveId,
        selfRoleId,
        { originalFilename: 'self-inc.xlsx', sourceRevision: 'SELF-1', importMode: 'FULL_REPLACEMENT' },
        buildXlsx([hdr(['Roll Number']), [{ v: '26T52S11' }], [{ v: '26T52S01' }]]),
      )
    ).json<EligibilityRunPreviewView>();
    expect(selfInc.selfConflictBlocked).toBe(true);
    expect(selfInc.canApprove).toBe(false);
    expect(selfInc.entries.some((e) => e.validationOutcome === 'SELF_CONFLICT_BLOCKED')).toBe(true);

    // Other coordinator approves v1 WITH dualS11
    const legitimate = (
      await stageFile(
        otherCoord,
        selfDriveId,
        selfRoleId,
        { originalFilename: 'legit-self.xlsx', sourceRevision: 'LEGIT-1', importMode: 'FULL_REPLACEMENT' },
        buildXlsx([hdr(['Roll Number']), [{ v: '26T52S11' }], [{ v: '26T52S01' }]]),
      )
    ).json<EligibilityRunPreviewView>();
    const okRes = await app.inject({
      method: 'POST',
      url: `/api/drives/${selfDriveId}/roles/${selfRoleId}/eligibility/runs/${legitimate.run.id}/confirm`,
      headers: { cookie: otherCoord.cookie, [CSRF_HEADER_NAME]: otherCoord.csrf, origin: WEB_ORIGIN },
      payload: {
        previewToken: legitimate.run.previewToken,
        fileSha256: legitimate.run.fileSha256,
        expectedRosterRevisionNo: 0,
        confirmReviewed: true,
      },
    });
    expect(okRes.statusCode).toBe(200);

    // Also stage a real pending run by otherCoord so self-participant denial covers preview/report/confirm/discard
    const peerStaged = (
      await stageFile(
        otherCoord,
        selfDriveId,
        selfRoleId,
        { originalFilename: 'peer-staged.xlsx', sourceRevision: 'PEER-2', importMode: 'FULL_REPLACEMENT' },
        buildXlsx([hdr(['Roll Number']), [{ v: '26T52S11' }], [{ v: '26T52S01' }], [{ v: '26T52S03' }]]),
      )
    ).json<EligibilityRunPreviewView>();

    // Now dualS11 is a self-participant on a drive WITH real peer roster, Rev v1, AND a staged run!
    const wsRes = await app.inject({
      method: 'GET',
      url: `/api/drives/${selfDriveId}/roles/${selfRoleId}/eligibility`,
      headers: { cookie: dualCoord.cookie },
    });
    expect(wsRes.statusCode).toBe(200);
    const ws = wsRes.json<RoleEligibilityWorkspaceView>();
    expect(ws.peerDataHiddenForSelfConflict).toBe(true);
    expect(ws.activeRosterRevisionNo).toBeNull();
    expect(ws.counts).toBeNull();
    expect(ws.rosterEntries).toHaveLength(0);
    expect(ws.totalRosterEntries).toBe(0);
    expect(ws.revisions).toHaveLength(0);
    expect(ws.stagedRuns).toHaveLength(0);

    // Every single mutation/history/report/compare endpoint MUST return 403 CONFLICT_OF_INTEREST_DRIVE_LOCK
    const blockedChecks = await Promise.all([
      app.inject({ method: 'GET', url: `/api/drives/${selfDriveId}/roles/${selfRoleId}/eligibility/template`, headers: { cookie: dualCoord.cookie } }),
      stageFile(dualCoord, selfDriveId, selfRoleId, { originalFilename: 'self-omit.xlsx', sourceRevision: 'SELF-OMIT', importMode: 'FULL_REPLACEMENT' }, buildXlsx([hdr(['Roll Number']), [{ v: '26T52S01' }]])),
      app.inject({ method: 'GET', url: `/api/drives/${selfDriveId}/roles/${selfRoleId}/eligibility/runs/${peerStaged.run.id}/preview`, headers: { cookie: dualCoord.cookie } }),
      app.inject({ method: 'GET', url: `/api/drives/${selfDriveId}/roles/${selfRoleId}/eligibility/runs/${peerStaged.run.id}/report`, headers: { cookie: dualCoord.cookie } }),
      app.inject({ method: 'POST', url: `/api/drives/${selfDriveId}/roles/${selfRoleId}/eligibility/runs/${peerStaged.run.id}/confirm`, headers: { cookie: dualCoord.cookie, [CSRF_HEADER_NAME]: dualCoord.csrf, origin: WEB_ORIGIN }, payload: { previewToken: peerStaged.run.previewToken, fileSha256: peerStaged.run.fileSha256, expectedRosterRevisionNo: 1, confirmReviewed: true } }),
      app.inject({ method: 'POST', url: `/api/drives/${selfDriveId}/roles/${selfRoleId}/eligibility/runs/${peerStaged.run.id}/discard`, headers: { cookie: dualCoord.cookie, [CSRF_HEADER_NAME]: dualCoord.csrf, origin: WEB_ORIGIN }, payload: { reason: 'Attempted COI discard.' } }),
      app.inject({ method: 'GET', url: `/api/drives/${selfDriveId}/roles/${selfRoleId}/eligibility/revisions/1/compare`, headers: { cookie: dualCoord.cookie } }),
    ]);
    for (const r of blockedChecks) {
      expect(r.statusCode).toBe(403);
      expect(r.json<Record<string, unknown>>().code).toBe('CONFLICT_OF_INTEREST_DRIVE_LOCK');
    }
  });

  it('blocks post-stage register drift, offer drift (even with allowStaleOverride), actor revocation, and concurrent two-coordinator finalization', async () => {
    const coord1 = await loginAs('USR-T52-C01', 'COORDINATOR');

    // Create a second independent coordinator + drive for isolation
    await migDb.db
      .insert(users)
      .values({ canonicalCode: 'USR-T52-C02', fullName: 'T52 Peer Coordinator', institutionalEmail: 't52-c02@demo.invalid', isSyntheticDemo: true, status: 'ACTIVE' })
      .onConflictDoNothing({ target: users.canonicalCode });
    const [c2User] = await migDb.db.select().from(users).where(eq(users.canonicalCode, 'USR-T52-C02'));
    await migDb.db.insert(externalIdentities).values({
      userId: c2User!.id, idpIssuer: 'https://demo-idp.invalid', idpSubject: 'sso-usr-t52-c02', hostedDomain: 'demo.invalid', emailVerified: true, boundByUserId: admId,
    }).onConflictDoNothing();
    await migDb.db.insert(userRoleAssignments).values({
      userId: c2User!.id, seasonId: season26Id, role: 'COORDINATOR', canCreateDrives: true, assignedByUserId: admId,
    }).onConflictDoNothing();
    const coord2 = await loginAs('USR-T52-C02', 'COORDINATOR');

    const [isoDrive] = await migDb.db.insert(drives).values({
      seasonId: season26Id, driveCode: 'DRV-T52-DRIFT', companyName: 'Drift Guard Corp', recruiterContactEmail: 'drift@demo.invalid', status: 'PUBLISHED', createdByUserId: coordId,
    }).returning();
    const [isoRole] = await migDb.db.insert(driveRoles).values({
      seasonId: season26Id, driveId: isoDrive!.id, roleCode: 'ROLE-T52-DRIFT', title: 'QA Engineer', description: 'Drift check role.', locations: ['Noida'], publishedAt: new Date(), jobType: 'FTE', status: 'PUBLISHED_OPEN', ctcDisclosureStatus: 'DISCLOSED', annualCtcInr: '1400000.00', cutoffAt: new Date(FUTURE_ISO),
    }).returning();
    const [c2Assign] = await migDb.db.insert(driveAssignments).values([
      { seasonId: season26Id, driveId: isoDrive!.id, userId: coordId, scope: 'FULL_COORDINATOR', status: 'ACTIVE', assignedByUserId: admId },
      { seasonId: season26Id, driveId: isoDrive!.id, userId: c2User!.id, scope: 'FULL_COORDINATOR', status: 'ACTIVE', assignedByUserId: admId },
    ]).returning();
    void c2Assign;

    // 1. Concurrent finalization by TWO distinct coordinators -> strictly [200, 409]!
    const runA = (
      await stageFile(coord1, isoDrive!.id, isoRole!.id, { originalFilename: 'c1.xlsx', sourceRevision: 'C1-r1', importMode: 'FULL_REPLACEMENT' }, buildXlsx([hdr(['Roll Number']), [{ v: '26T52S01' }]]))
    ).json<EligibilityRunPreviewView>();
    const runB = (
      await stageFile(coord2, isoDrive!.id, isoRole!.id, { originalFilename: 'c2.xlsx', sourceRevision: 'C2-r1', importMode: 'FULL_REPLACEMENT' }, buildXlsx([hdr(['Roll Number']), [{ v: '26T52S03' }]]))
    ).json<EligibilityRunPreviewView>();

    const [resA, resB] = await Promise.all([
      app.inject({ method: 'POST', url: `/api/drives/${isoDrive!.id}/roles/${isoRole!.id}/eligibility/runs/${runA.run.id}/confirm`, headers: { cookie: coord1.cookie, [CSRF_HEADER_NAME]: coord1.csrf, origin: WEB_ORIGIN }, payload: { previewToken: runA.run.previewToken, fileSha256: runA.run.fileSha256, expectedRosterRevisionNo: 0, confirmReviewed: true } }),
      app.inject({ method: 'POST', url: `/api/drives/${isoDrive!.id}/roles/${isoRole!.id}/eligibility/runs/${runB.run.id}/confirm`, headers: { cookie: coord2.cookie, [CSRF_HEADER_NAME]: coord2.csrf, origin: WEB_ORIGIN }, payload: { previewToken: runB.run.previewToken, fileSha256: runB.run.fileSha256, expectedRosterRevisionNo: 0, confirmReviewed: true } }),
    ]);
    expect([resA.statusCode, resB.statusCode].sort()).toEqual([200, 409]);

    // 2. Post-stage academic register drift CANNOT be bypassed even with allowStaleOverride: true!
    const [s3Mem] = await migDb.db.select().from(seasonMemberships).where(and(eq(seasonMemberships.seasonId, season26Id), eq(seasonMemberships.rollNumber, '26T52S03')));
    const driftStage = (
      await stageFile(coord1, isoDrive!.id, isoRole!.id, { originalFilename: 'reg-drift.xlsx', sourceRevision: 'RD-1', importMode: 'FULL_REPLACEMENT', academicRegisterRev: 2 }, buildXlsx([hdr(['Roll Number']), [{ v: '26T52S01' }], [{ v: '26T52S03' }]]))
    ).json<EligibilityRunPreviewView>();
    await migDb.db.update(studentProfiles).set({ registerRevision: 9, lastSyncedAt: new Date(Date.now() + 2000) }).where(eq(studentProfiles.seasonMembershipId, s3Mem!.id));
    const regDriftConfirm = await app.inject({
      method: 'POST',
      url: `/api/drives/${isoDrive!.id}/roles/${isoRole!.id}/eligibility/runs/${driftStage.run.id}/confirm`,
      headers: { cookie: coord1.cookie, [CSRF_HEADER_NAME]: coord1.csrf, origin: WEB_ORIGIN },
      payload: { previewToken: driftStage.run.previewToken, fileSha256: driftStage.run.fileSha256, expectedRosterRevisionNo: 1, confirmReviewed: true, allowStaleOverride: true, staleOverrideReason: 'Attempting bypass of mandatory register drift.' },
    });
    expect(regDriftConfirm.statusCode).toBe(409);
    expect(regDriftConfirm.json<Record<string, unknown>>().code).toBe('STALE_REGISTER_DRIFT');

    // 3. Post-stage verified offer drift CANNOT be bypassed even with allowStaleOverride: true!
    await migDb.db.update(studentProfiles).set({ lastSyncedAt: null }).where(eq(studentProfiles.seasonMembershipId, s3Mem!.id));
    const [s1Mem] = await migDb.db.select().from(seasonMemberships).where(and(eq(seasonMemberships.seasonId, season26Id), eq(seasonMemberships.rollNumber, '26T52S01')));
    const offerStage = (
      await stageFile(coord1, isoDrive!.id, isoRole!.id, { originalFilename: 'off-drift.xlsx', sourceRevision: 'OD-1', importMode: 'FULL_REPLACEMENT', academicRegisterRev: 9 }, buildXlsx([hdr(['Roll Number']), [{ v: '26T52S01' }], [{ v: '26T52S02' }]]))
    ).json<EligibilityRunPreviewView>();
    await migDb.db.insert(verifiedOffers).values({
      offerCode: 'OFF-T52-DRIFT-S1', seasonId: season26Id, seasonMembershipId: s1Mem!.id, companyName: 'New Offer Co', jobType: 'FTE', annualCtcInr: '2200000.00', evidenceRef: 'synthetic://drift', verifiedByUserId: admId, verifiedAt: new Date(Date.now() + 2000), updatedAt: new Date(Date.now() + 2000), writebackIdempotencyKey: 'WB-T52-DRIFT-1',
    });
    const offerDriftConfirm = await app.inject({
      method: 'POST',
      url: `/api/drives/${isoDrive!.id}/roles/${isoRole!.id}/eligibility/runs/${offerStage.run.id}/confirm`,
      headers: { cookie: coord1.cookie, [CSRF_HEADER_NAME]: coord1.csrf, origin: WEB_ORIGIN },
      payload: { previewToken: offerStage.run.previewToken, fileSha256: offerStage.run.fileSha256, expectedRosterRevisionNo: 1, confirmReviewed: true, allowStaleOverride: true, staleOverrideReason: 'Attempting bypass of mandatory offer drift.' },
    });
    expect(offerDriftConfirm.statusCode).toBe(409);
    expect(offerDriftConfirm.json<Record<string, unknown>>().code).toBe('STALE_OFFER_DRIFT');

    // 4. Role criteria/compensation change between stage and confirm invalidates preview even with allowStaleOverride!
    const critStage = (
      await stageFile(coord1, isoDrive!.id, isoRole!.id, { originalFilename: 'crit-drift.xlsx', sourceRevision: 'CD-1', importMode: 'FULL_REPLACEMENT', academicRegisterRev: 9 }, buildXlsx([hdr(['Roll Number']), [{ v: '26T52S01' }], [{ v: '26T52S02' }]]))
    ).json<EligibilityRunPreviewView>();
    await migDb.db.insert(driveRoleRevisions).values({
      driveRoleId: isoRole!.id,
      revisionNo: 2,
      changeType: 'UPDATED',
      changeReason: 'Raised minimum CGPA criteria after roster preview',
      changeCategories: ['ELIGIBILITY'],
      isMaterialChange: true,
      requiresReconfirmation: true,
      linkedDocumentVersionIds: [],
      snapshotJson: { title: 'QA Engineer', eligibilitySummaryText: 'Updated CGPA >= 8.0' },
      changedByUserId: coordId,
      actingRoleContext: 'COORDINATOR',
      changedAt: new Date(Date.now() + 3000),
    });
    const critPreview = (
      await app.inject({
        method: 'GET',
        url: `/api/drives/${isoDrive!.id}/roles/${isoRole!.id}/eligibility/runs/${critStage.run.id}/preview`,
        headers: { cookie: coord1.cookie },
      })
    ).json<EligibilityRunPreviewView>();
    expect(critPreview.canApprove).toBe(false);
    expect(critPreview.isStaleRelativeToCurrentRoster).toBe(true);
    const critDriftConfirm = await app.inject({
      method: 'POST',
      url: `/api/drives/${isoDrive!.id}/roles/${isoRole!.id}/eligibility/runs/${critStage.run.id}/confirm`,
      headers: { cookie: coord1.cookie, [CSRF_HEADER_NAME]: coord1.csrf, origin: WEB_ORIGIN },
      payload: { previewToken: critStage.run.previewToken, fileSha256: critStage.run.fileSha256, expectedRosterRevisionNo: 1, confirmReviewed: true, allowStaleOverride: true, staleOverrideReason: 'Attempting bypass of material role criteria drift.' },
    });
    expect(critDriftConfirm.statusCode).toBe(409);
    expect(critDriftConfirm.json<Record<string, unknown>>().code).toBe('STALE_ROLE_CRITERIA_DRIFT');

    // 5. Assignment revocation between stage and confirm immediately blocks confirmation (403)!
    const revStage = (
      await stageFile(coord2, isoDrive!.id, isoRole!.id, { originalFilename: 'rev-c2.xlsx', sourceRevision: 'RC2-1', importMode: 'FULL_REPLACEMENT' }, buildXlsx([hdr(['Roll Number']), [{ v: '26T52S01' }], [{ v: '26T52S02' }]]))
    ).json<EligibilityRunPreviewView>();
    await migDb.db.update(driveAssignments).set({ revokedAt: new Date(), revokedByUserId: admId, revokeReason: 'Test mid-flight revocation' }).where(and(eq(driveAssignments.driveId, isoDrive!.id), eq(driveAssignments.userId, c2User!.id)));
    const revokedConfirm = await app.inject({
      method: 'POST',
      url: `/api/drives/${isoDrive!.id}/roles/${isoRole!.id}/eligibility/runs/${revStage.run.id}/confirm`,
      headers: { cookie: coord2.cookie, [CSRF_HEADER_NAME]: coord2.csrf, origin: WEB_ORIGIN },
      payload: { previewToken: revStage.run.previewToken, fileSha256: revStage.run.fileSha256, expectedRosterRevisionNo: 1, confirmReviewed: true },
    });
    expect(revokedConfirm.statusCode).toBe(403);
    expect(revokedConfirm.json<Record<string, unknown>>().code).toBe('UNASSIGNED_DRIVE_FORBIDDEN');
  }, 20_000);

  it('stages and finalizes a 500-student cohort end-to-end inside bounded time', async () => {
    const coord = await loginAs('USR-T52-C01', 'COORDINATOR');
    const perfRows: Array<Array<{ v: string }>> = [hdr(['Roll Number', 'Eligibility Verdict'])];
    const userInserts = Array.from({ length: 500 }, (_, i) => {
      const num = String(i + 1).padStart(4, '0');
      const code = `USR-P52-${num}`;
      return {
        canonicalCode: code,
        fullName: `Perf Student ${num}`,
        institutionalEmail: `p52-${num}@demo.invalid`,
        isSyntheticDemo: true,
        status: 'ACTIVE' as const,
      };
    });
    const insertedUsers = await migDb.db.insert(users).values(userInserts).returning({ id: users.id, code: users.canonicalCode });
    await migDb.db.insert(seasonMemberships).values(
      insertedUsers.map((u, i) => ({
        seasonId: season26Id,
        userId: u.id,
        rollNumber: `26P52${String(i + 1).padStart(4, '0')}`,
        programmeType: 'B_TECH' as const,
        programmeBranch: i % 2 === 0 ? 'CSE' : 'ECE',
        registrationStatus: 'VERIFIED_ACTIVE' as const,
        registeredAt: new Date(),
      })),
    );
    for (let i = 1; i <= 500; i += 1) {
      perfRows.push([{ v: `26P52${String(i).padStart(4, '0')}` }, { v: 'ELIGIBLE' }]);
    }

    const buf = buildXlsx(perfRows);
    const t0 = performance.now();
    const staged = await stageFile(
      coord,
      perfDriveId,
      perfRoleId,
      { originalFilename: 'perf-500.xlsx', sourceRevision: 'PERF-1', importMode: 'FULL_REPLACEMENT' },
      buf,
    );
    expect(staged.statusCode).toBe(200);
    const sp = staged.json<EligibilityRunPreviewView>();
    expect(sp.run.diff.validEligibleCount).toBe(500);
    const confirmed = await app.inject({
      method: 'POST',
      url: `/api/drives/${perfDriveId}/roles/${perfRoleId}/eligibility/runs/${sp.run.id}/confirm`,
      headers: { cookie: coord.cookie, [CSRF_HEADER_NAME]: coord.csrf, origin: WEB_ORIGIN },
      payload: {
        previewToken: sp.run.previewToken,
        fileSha256: sp.run.fileSha256,
        expectedRosterRevisionNo: 0,
        confirmReviewed: true,
      },
    });
    const elapsedMs = Math.round(performance.now() - t0);
    expect(confirmed.statusCode).toBe(200);
    const [rev] = await migDb.db
      .select()
      .from(rosterRevisions)
      .where(and(eq(rosterRevisions.driveRoleId, perfRoleId), eq(rosterRevisions.revisionNo, 1)));
    expect(rev!.approvedCount).toBe(500);
    const memCount = await migDb.db.execute<{ cnt: string }>(
      sql`SELECT count(*)::text AS cnt FROM app.roster_revision_members WHERE roster_revision_id = ${rev!.id}`,
    );
    expect(Number(memCount.rows[0]?.cnt)).toBe(500);
    // Verify server-side sorting & pagination on 500-row cohort
    const page2 = (
      await app.inject({
        method: 'GET',
        url: `/api/drives/${perfDriveId}/roles/${perfRoleId}/eligibility?page=2&pageSize=10&sortBy=rollNumber&sortDir=desc`,
        headers: { cookie: coord.cookie },
      })
    ).json<RoleEligibilityWorkspaceView>();
    expect(page2.totalRosterEntries).toBe(500);
    expect(page2.rosterEntries).toHaveLength(10);
    expect(page2.rosterEntries[0]!.rollNumber).toBe('26P520490');
    process.stdout.write(`[eligibility-http] 500-row stage+confirm completed in ${elapsedMs}ms\n`);
    expect(elapsedMs).toBeLessThan(15_000);
  });
});
