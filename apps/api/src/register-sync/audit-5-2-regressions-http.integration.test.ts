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
  type RegisterSyncPreviewView,
  type RosterRevisionComparisonView,
} from '@placemd/contracts';
import {
  academicCorrectionRequests,
  academicSemesterRecords,
  and,
  assertLiveTestDatabaseIdentity,
  buildSecurityTestDbSpecs,
  createDatabaseClient,
  driveAssignments,
  driveRoles,
  drives,
  eligibilityHandoffEntries,
  eligibilityReviewEvents,
  eq,
  placementSeasons,
  registerSyncBatches,
  registerSyncEntries,
  rosterEntries,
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
import { registerPrivateCachePolicy } from '../../dist/auth/cache-policy.js';
import { ApiExceptionFilter } from '../../dist/auth/errors.js';
import { SessionService } from '../../dist/auth/session.service.js';
import { EligibilityController } from '../../dist/eligibility/eligibility.controller.js';
import { EligibilityService } from '../../dist/eligibility/eligibility.service.js';
import { loadApiEnv } from '../../dist/env.js';
import { registerXlsxBodyParser } from '../../dist/excel/excel-limits.js';
import { extractSafeOoxmlEntries } from '../../dist/excel/zip-preflight.js';
import { RecordsController } from '../../dist/records/records.controller.js';
import { RecordsService } from '../../dist/records/records.service.js';
import { RegisterSyncController } from '../../dist/register-sync/register-sync.controller.js';
import { RegisterSyncService } from '../../dist/register-sync/register-sync.service.js';
import { API_ENV_TOKEN, DB_CLIENT_TOKEN } from '../../dist/tokens.js';

const WEB_ORIGIN = 'http://127.0.0.1:5173';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function getCookie(headers: Record<string, unknown>, name: string): string {
  const raw = headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw ? [String(raw)] : [];
  const hit = list.find((c) => c.startsWith(`${name}=`));
  if (!hit) throw new Error(`Missing cookie ${name}`);
  return `${name}=${hit.slice(name.length + 1).split(';')[0]}`;
}

function xmlEsc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function colRef(i: number): string {
  let n = i + 1;
  let out = '';
  while (n > 0) {
    out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}
type CellSpec = string | { col: number; v: string };
function buildSparseXlsx(rows: CellSpec[][], meta?: Record<string, string>, sheetName = 'SHEET1'): Buffer {
  const makeSheet = (data: CellSpec[][]) =>
    `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>` +
    data
      .map(
        (r, rIdx) =>
          `<row r="${rIdx + 1}">` +
          r
            .map((c, cIdx) => {
              const col = typeof c === 'string' ? cIdx : c.col;
              const val = typeof c === 'string' ? c : c.v;
              return `<c r="${colRef(col)}${rIdx + 1}" t="inlineStr"><is><t>${xmlEsc(val)}</t></is></c>`;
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
        `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>${meta ? `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` : ''}</Types>`,
      ),
    },
    {
      name: '_rels/.rels',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      ),
    },
    {
      name: 'xl/workbook.xml',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEsc(sheetName)}" sheetId="1" r:id="rId1"/>${meta ? `<sheet name="_HANDOFF_META" sheetId="2" r:id="rId2"/>` : ''}</sheets></workbook>`,
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>${meta ? `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>` : ''}</Relationships>`,
      ),
    },
    { name: 'xl/worksheets/sheet1.xml', content: Buffer.from(makeSheet(rows)) },
  ];
  if (meta) {
    files.push({
      name: 'xl/worksheets/sheet2.xml',
      content: Buffer.from(makeSheet([['key', 'value'], ...Object.entries(meta)])),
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

describe('Task 5.2 Independent Audit Regression Suite (A01–A16)', () => {
  let app: NestFastifyApplication;
  let migDb: DatabaseClient;
  let appDb: DatabaseClient;
  let seasonId: string;
  let otherSeasonId: string;
  let driveId: string;
  let roleId: string;
  let role2Id: string;
  let adminUserId: string;
  let coordUserId: string;
  const members: Record<string, { memId: string; userId: string; roll: string }> = {};

  async function loginAs(canonicalCode: string, activeRoleContext: 'ADMIN' | 'COORDINATOR' | 'STUDENT') {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      headers: { origin: WEB_ORIGIN },
      payload: { canonicalCode, activeRoleContext },
    });
    expect(res.statusCode).toBe(200);
    return {
      cookie: getCookie(res.headers as Record<string, unknown>, SESSION_COOKIE_NAME_DEV),
      csrf: res.json<{ csrfToken: string }>().csrfToken,
    };
  }

  async function stageElig(
    caller: { cookie: string; csrf: string },
    targetRoleId: string,
    meta: Record<string, unknown>,
    buf: Buffer,
  ) {
    return app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles/${targetRoleId}/eligibility/runs/stage`,
      headers: {
        cookie: caller.cookie,
        [CSRF_HEADER_NAME]: caller.csrf,
        origin: WEB_ORIGIN,
        'content-type': XLSX_MIME,
        'x-eligibility-meta': encodeURIComponent(JSON.stringify(meta)),
      },
      payload: buf,
    });
  }

  async function confirmElig(
    caller: { cookie: string; csrf: string },
    targetRoleId: string,
    preview: EligibilityRunPreviewView,
    extra: Record<string, unknown> = {},
  ) {
    return app.inject({
      method: 'POST',
      url: `/api/drives/${driveId}/roles/${targetRoleId}/eligibility/runs/${preview.run.id}/confirm`,
      headers: { cookie: caller.cookie, [CSRF_HEADER_NAME]: caller.csrf, origin: WEB_ORIGIN },
      payload: {
        expectedRosterRevisionNo: preview.currentRosterRevisionNo,
        previewToken: preview.run.previewToken,
        fileSha256: preview.run.fileSha256,
        confirmReviewed: true,
        ...extra,
      },
    });
  }

  async function stageRs(
    caller: { cookie: string; csrf: string },
    meta: Record<string, unknown>,
    buf: Buffer,
  ) {
    return app.inject({
      method: 'POST',
      url: '/api/admin/register-sync/batches/stage',
      headers: {
        cookie: caller.cookie,
        [CSRF_HEADER_NAME]: caller.csrf,
        origin: WEB_ORIGIN,
        'content-type': XLSX_MIME,
        'x-register-sync-meta': encodeURIComponent(JSON.stringify(meta)),
      },
      payload: buf,
    });
  }

  async function confirmRs(
    caller: { cookie: string; csrf: string },
    preview: RegisterSyncPreviewView,
    extra: Record<string, unknown> = {},
  ) {
    return app.inject({
      method: 'POST',
      url: `/api/admin/register-sync/batches/${preview.batch.id}/confirm`,
      headers: { cookie: caller.cookie, [CSRF_HEADER_NAME]: caller.csrf, origin: WEB_ORIGIN },
      payload: {
        seasonId,
        expectedBaseRevision: preview.batch.expectedBaseRevision,
        previewToken: preview.batch.previewToken,
        fileSha256: preview.batch.fileSha256,
        confirmReviewed: true,
        ...extra,
      },
    });
  }

  beforeAll(async () => {
    await assertLiveTestDatabaseIdentity(buildSecurityTestDbSpecs(process.env));
    const migUrl = process.env.TEST_MIGRATOR_DATABASE_URL!;
    const appUrl = process.env.TEST_APP_DATABASE_URL!;
    migDb = createDatabaseClient(migUrl, { max: 4 });
    appDb = createDatabaseClient(appUrl, { max: 12 });

    const env = loadApiEnv({
      NODE_ENV: 'test',
      APP_MODE: 'demo',
      ENABLE_DEV_AUTH: 'true',
      WEB_ORIGIN,
      SESSION_CSRF_SECRET: 'test-audit-52-csrf-secret-key-at-least-32-chars!!',
      APP_DATABASE_URL: appUrl,
    });

    class Audit52TestModule {}
    Module({
      controllers: [AuthController, EligibilityController, RegisterSyncController, RecordsController],
      providers: [
        { provide: API_ENV_TOKEN, useValue: env },
        { provide: DB_CLIENT_TOKEN, useValue: appDb },
        SessionService,
        AuthorizationService,
        AccessGuard,
        EligibilityService,
        RegisterSyncService,
        RecordsService,
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    })(Audit52TestModule);

    app = await NestFactory.create<NestFastifyApplication>(
      Audit52TestModule,
      new FastifyAdapter({ trustProxy: false }),
      { logger: false },
    );
    app.setGlobalPrefix('api');
    await app.register(fastifyCookie);
    registerPrivateCachePolicy(app.getHttpAdapter().getInstance());
    registerXlsxBodyParser(app.getHttpAdapter().getInstance(), env.excelUploadLimits.maxFileBytes);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    // Isolated synthetic season & cohort strictly for A01–A16 audit regressions
    const [s] = await migDb.db.insert(placementSeasons).values({
      code: '2026-27-AU52', name: 'Audit 5.2 Regression Season', status: 'OPEN',
      startsAt: new Date('2026-07-01T00:00:00Z'), endsAt: new Date('2027-06-30T23:59:59Z'),
    }).returning();
    seasonId = s!.id;

    const [so] = await migDb.db.insert(placementSeasons).values({
      code: '2025-26-AU52O', name: 'Audit 5.2 Other Season', status: 'ARCHIVED',
      startsAt: new Date('2025-07-01T00:00:00Z'), endsAt: new Date('2026-06-30T23:59:59Z'),
    }).returning();
    otherSeasonId = so!.id;

    const [adm] = await migDb.db.select().from(users).where(eq(users.canonicalCode, 'USR-ADM01'));
    adminUserId = adm!.id;

    const [coord] = await migDb.db.insert(users).values({
      canonicalCode: 'USR-AU52-C1', fullName: 'Audit Coord', institutionalEmail: 'au52-c1@demo.invalid', isSyntheticDemo: true, status: 'ACTIVE',
    }).returning();
    coordUserId = coord!.id;
    await migDb.db.insert(userRoleAssignments).values({
      userId: coordUserId, role: 'COORDINATOR', seasonId, canCreateDrives: true, grantedByUserId: adminUserId,
    });
    const [unass] = await migDb.db.insert(users).values({
      canonicalCode: 'USR-AU52-UN', fullName: 'Audit Unassigned', institutionalEmail: 'au52-un@demo.invalid', isSyntheticDemo: true, status: 'ACTIVE',
    }).returning();
    await migDb.db.insert(userRoleAssignments).values({
      userId: unass!.id, role: 'COORDINATOR', seasonId, canCreateDrives: false, grantedByUserId: adminUserId,
    });

    const [drv] = await migDb.db.insert(drives).values({
      driveCode: 'DRV-AU52', seasonId, companyName: 'AuditCo', driveTitle: 'Audit Hiring',
      recruiterContactEmail: 'hr-auditco@demo.invalid',
      allowMultipleRoles: true, status: 'PUBLISHED', createdByUserId: coordUserId,
    }).returning();
    driveId = drv!.id;
    await migDb.db.insert(driveAssignments).values({
      driveId, userId: coordUserId, scope: 'FULL_COORDINATOR', status: 'ACTIVE', assignedByUserId: adminUserId,
    });
    const [r1] = await migDb.db.insert(driveRoles).values({
      driveId, seasonId, roleCode: 'ROLE-AU52-1', title: 'Systems Eng', description: 'Systems role', locations: ['Delhi'], publishedAt: new Date(), jobType: 'FTE',
      ctcDisclosureStatus: 'DISCLOSED', annualCtcInr: '1200000.00', status: 'PUBLISHED_OPEN',
      cutoffAt: new Date(Date.now() + 86_400_000 * 10),
    }).returning();
    roleId = r1!.id;
    const [r2] = await migDb.db.insert(driveRoles).values({
      driveId, seasonId, roleCode: 'ROLE-AU52-2', title: 'Data Eng', description: 'Data role', locations: ['Delhi'], publishedAt: new Date(), jobType: 'FTE',
      ctcDisclosureStatus: 'DISCLOSED', annualCtcInr: '1400000.00', status: 'PUBLISHED_OPEN',
      cutoffAt: new Date(Date.now() + 86_400_000 * 10),
    }).returning();
    role2Id = r2!.id;

    // 10 synthetic students AU01..AU10 (AU09 high revision 9 for A05, AU10 initially no profile!)
    for (let i = 1; i <= 10; i += 1) {
      const code = `AU${String(i).padStart(2, '0')}`;
      const roll = `26AU52${String(i).padStart(2, '0')}`;
      const [u] = await migDb.db.insert(users).values({
        canonicalCode: `USR-${code}`, fullName: `Audit Student ${code}`, institutionalEmail: `${code.toLowerCase()}@demo.invalid`, isSyntheticDemo: true, status: 'ACTIVE',
      }).returning();
      const [m] = await migDb.db.insert(seasonMemberships).values({
        seasonId, userId: u!.id, rollNumber: roll, programmeType: 'B_TECH', programmeBranch: 'CSE',
        registrationStatus: 'VERIFIED_ACTIVE', registeredAt: new Date(),
      }).returning();
      members[code] = { memId: m!.id, userId: u!.id, roll };
      if (i !== 10) {
        await migDb.db.insert(studentProfiles).values({
          seasonMembershipId: m!.id,
          hasActiveBacklog: i === 2 ? false : false,
          tenthScore: '90.00',
          tenthScoreScale: 'PERCENTAGE',
          registerRevision: i === 9 ? 9 : 1,
          lastSyncedAt: new Date('2026-12-01T00:00:00Z'),
        });
      }
      await migDb.db.insert(userRoleAssignments).values({
        userId: u!.id, role: 'STUDENT', seasonId, canCreateDrives: false, grantedByUserId: adminUserId,
      });
    }
    // Separate member in otherSeasonId for A12 FK test
    const [uo] = await migDb.db.insert(users).values({
      canonicalCode: 'USR-AU-OTHER', fullName: 'Other Season', institutionalEmail: 'au-other@demo.invalid', isSyntheticDemo: true, status: 'ACTIVE',
    }).returning();
    const [mo] = await migDb.db.insert(seasonMemberships).values({
      seasonId: otherSeasonId, userId: uo!.id, rollNumber: '25AU5299', programmeType: 'B_TECH', programmeBranch: 'ECE',
      registrationStatus: 'VERIFIED_ACTIVE', registeredAt: new Date(),
    }).returning();
    members.OTHER = { memId: mo!.id, userId: uo!.id, roll: '25AU5299' };
  });

  afterAll(async () => {
    await app?.close();
    await appDb?.pool.end();
    await migDb?.pool.end();
  });

  it('A01 & A14 (HTTP): rejects duplicate headers and faithfully reads sparse col 130 INELIGIBLE', async () => {
    const coord = await loginAs('USR-AU52-C1', 'COORDINATOR');
    const admin = await loginAs('USR-ADM01', 'ADMIN');

    const dupElig = buildSparseXlsx([
      ['Roll Number', 'Verdict', 'Eligibility Verdict'],
      [members.AU01!.roll, 'ELIGIBLE', 'INELIGIBLE'],
    ]);
    const r1 = await stageElig(coord, roleId, { originalFilename: 'dup.xlsx', sourceRevision: 'AU-DUP', importMode: 'INCREMENTAL' }, dupElig);
    expect(r1.statusCode).toBe(422);
    expect(r1.json<{ code: string }>().code).toBe('EXCEL_DUPLICATE_HEADER');

    const dupRs = buildSparseXlsx([
      ['Roll Number', 'Backlog', 'Active Backlog'],
      [members.AU01!.roll, 'No', 'Yes'],
    ]);
    const r2 = await stageRs(admin, { seasonId, originalFilename: 'dup-rs.xlsx', sourceRevision: 'AU-DUP-RS' }, dupRs);
    expect(r2.statusCode).toBe(422);
    expect(r2.json<{ code: string }>().code).toBe('EXCEL_DUPLICATE_HEADER');

    // Sparse column 130 (0-based 129) must parse INELIGIBLE, NEVER default to ELIGIBLE!
    const wide = buildSparseXlsx([
      [{ col: 0, v: 'Roll Number' }, { col: 129, v: 'Verdict' }],
      [{ col: 0, v: members.AU01!.roll }, { col: 129, v: 'INELIGIBLE' }],
    ]);
    const r3 = await stageElig(coord, roleId, { originalFilename: 'wide130.xlsx', sourceRevision: 'AU-W130', importMode: 'INCREMENTAL' }, wide);
    expect(r3.statusCode).toBe(200);
    const wp = r3.json<EligibilityRunPreviewView>();
    expect(wp.entries[0]!.verdict).toBe('INELIGIBLE');
    expect(wp.run.diff.addedCount).toBe(0);
  });

  it('A02: blocks known older academic source without explicit stale-source override & reason', async () => {
    const admin = await loginAs('USR-ADM01', 'ADMIN');
    const freshBuf = buildSparseXlsx([
      ['Roll Number', 'Active Backlog'],
      [members.AU04!.roll, 'Yes'],
    ]);
    const s1 = await stageRs(admin, {
      seasonId, originalFilename: 'a02-fresh.xlsx', sourceRevision: 'A02-FRESH',
      academicRegisterRev: 9, preparedAtUtc: '2026-12-20T10:00:00.000Z',
    }, freshBuf);
    expect(s1.statusCode).toBe(200);
    expect((await confirmRs(admin, s1.json<RegisterSyncPreviewView>())).statusCode).toBe(200);

    // Now stage known older source (rev 0, preparedAt 2020-01-01) flipping Yes -> No
    const oldBuf = buildSparseXlsx([
      ['Roll Number', 'Active Backlog'],
      [members.AU04!.roll, 'No'],
    ]);
    const s2 = await stageRs(admin, {
      seasonId, originalFilename: 'a02-old.xlsx', sourceRevision: 'A02-OLD',
      academicRegisterRev: 0, preparedAtUtc: '2020-01-01T00:00:00.000Z',
    }, oldBuf);
    const p2 = s2.json<RegisterSyncPreviewView>();
    expect(p2.batch.staleWarning).toBe(true);
    expect(p2.batch.externalSourceRegressed).toBe(true);

    // Ordinary confirmation MUST fail 409 STALE_SOURCE_ACK_REQUIRED!
    const denied = await confirmRs(admin, p2);
    expect(denied.statusCode).toBe(409);
    expect(denied.json<{ code: string }>().code).toBe('STALE_SOURCE_ACK_REQUIRED');
    const [pAfterDenial] = await migDb.db.select().from(studentProfiles).where(eq(studentProfiles.seasonMembershipId, members.AU04!.memId));
    expect(pAfterDenial!.hasActiveBacklog).toBe(true);

    // Explicit reasoned stale override succeeds and records provenance!
    const okOverride = await confirmRs(admin, p2, {
      allowStaleOverride: true,
      staleOverrideReason: 'Verified manual ERP extract correction confirmed with exam branch.',
    });
    expect(okOverride.statusCode).toBe(200);
    const applied = okOverride.json<{ batch: RegisterSyncPreviewView['batch'] }>().batch;
    expect(applied.staleOverrideApplied).toBe(true);
    expect(applied.externalSourceRegressed).toBe(true);
  });

  it('A15, A04 & A07: honors workbook INCREMENTAL mode, preserves approved history breakdown, and redacts read-only compare', async () => {
    const coord = await loginAs('USR-AU52-C1', 'COORDINATOR');
    const unass = await loginAs('USR-AU52-UN', 'COORDINATOR');

    // Approve AU01 + AU02 as rev 1
    const r1Buf = buildSparseXlsx([
      ['Roll Number', 'Eligibility Verdict'],
      [members.AU01!.roll, 'ELIGIBLE'],
      [members.AU02!.roll, 'ELIGIBLE'],
    ]);
    const st1 = (await stageElig(coord, roleId, { originalFilename: 'r1.xlsx', sourceRevision: 'AU-R1', importMode: 'FULL_REPLACEMENT', academicRegisterRev: 9, preparedAtUtc: '2026-12-20T12:00:00.000Z' }, r1Buf)).json<EligibilityRunPreviewView>();
    expect((await confirmElig(coord, roleId, st1)).statusCode).toBe(200);

    // A15: omit importMode from request while _HANDOFF_META declares INCREMENTAL -> must honor INCREMENTAL (0 omission flags!)
    const incMetaBuf = buildSparseXlsx(
      [['Roll Number', 'Eligibility Verdict'], [members.AU03!.roll, 'ELIGIBLE'], [members.AU01!.roll, 'INELIGIBLE']],
      { schema_version: '1.0', import_mode: 'INCREMENTAL' },
    );
    const mismatch = await stageElig(coord, roleId, { originalFilename: 'inc.xlsx', sourceRevision: 'AU-INC-BAD', importMode: 'FULL_REPLACEMENT' }, incMetaBuf);
    expect(mismatch.statusCode).toBe(409);
    expect(mismatch.json<{ code: string }>().code).toBe('IMPORT_MODE_MISMATCH');

    const st2Res = await stageElig(coord, roleId, { originalFilename: 'inc.xlsx', sourceRevision: 'AU-INC-OK', academicRegisterRev: 9, preparedAtUtc: '2026-12-20T12:05:00.000Z' }, incMetaBuf);
    expect(st2Res.statusCode).toBe(200);
    const st2 = st2Res.json<EligibilityRunPreviewView>();
    expect(st2.run.importMode).toBe('INCREMENTAL');
    expect(st2.run.diff.currentlyEligibleCount).toBe(2);
    expect(st2.run.diff.retainedUnlistedCount).toBe(1);
    expect(st2.run.diff.explicitlyExcludedFromApprovedCount).toBe(1);
    expect(st2.run.diff.totalEligibleAfterApproval).toBe(2);
    expect((await confirmElig(coord, roleId, st2)).statusCode).toBe(200);

    // Approve Rev 3 adding AU07 so live counts move past Rev 2
    const r3Buf = buildSparseXlsx([['Roll Number', 'Eligibility Verdict'], [members.AU07!.roll, 'ELIGIBLE']]);
    const st3 = (await stageElig(coord, roleId, { originalFilename: 'r3.xlsx', sourceRevision: 'AU-R3', importMode: 'INCREMENTAL', academicRegisterRev: 9, preparedAtUtc: '2026-12-20T12:10:00.000Z' }, r3Buf)).json<EligibilityRunPreviewView>();
    expect((await confirmElig(coord, roleId, st3)).statusCode).toBe(200);

    // A04: Reopen Rev 2 run preview -> baseline/unlisted/excluded/projected MUST stay immutable!
    const reopened = (await app.inject({
      method: 'GET',
      url: `/api/drives/${driveId}/roles/${roleId}/eligibility/runs/${st2.run.id}/preview`,
      headers: { cookie: coord.cookie },
    })).json<EligibilityRunPreviewView>();
    expect(reopened.run.diff.currentlyEligibleCount).toBe(2);
    expect(reopened.run.diff.retainedUnlistedCount).toBe(1);
    expect(reopened.run.diff.explicitlyExcludedFromApprovedCount).toBe(1);
    expect(reopened.run.diff.totalEligibleAfterApproval).toBe(2);

    // A07: Assigned manager sees explicitlyExcludedRolls; unassigned reader gets neutral removedFromSetRolls ONLY!
    const mgrCmp = (await app.inject({
      method: 'GET',
      url: `/api/drives/${driveId}/roles/${roleId}/eligibility/revisions/2/compare?base=1`,
      headers: { cookie: coord.cookie },
    })).json<RosterRevisionComparisonView>();
    expect(mgrCmp.internalClassificationsRedacted).toBe(false);
    expect(mgrCmp.explicitlyExcludedRolls).toEqual([members.AU01!.roll]);

    const unassCmp = (await app.inject({
      method: 'GET',
      url: `/api/drives/${driveId}/roles/${roleId}/eligibility/revisions/2/compare?base=1`,
      headers: { cookie: unass.cookie },
    })).json<RosterRevisionComparisonView>();
    expect(unassCmp.internalClassificationsRedacted).toBe(true);
    expect(unassCmp.explicitlyExcludedRolls).toEqual([]);
    expect(unassCmp.heldForReviewRolls).toEqual([]);
    expect(unassCmp.omittedFlaggedRolls).toEqual([]);
    expect(unassCmp.removedFromSetRolls).toEqual([members.AU01!.roll]);
  });

  it('A03: preserves unresolved academic review flag on unprovenanced reapproval and clears only on verified fresh source', async () => {
    const admin = await loginAs('USR-ADM01', 'ADMIN');
    const coord = await loginAs('USR-AU52-C1', 'COORDINATOR');

    // Approve AU02 on role2
    const init = (await stageElig(coord, role2Id, { originalFilename: 'r2-init.xlsx', sourceRevision: 'R2-1', importMode: 'FULL_REPLACEMENT', academicRegisterRev: 9, preparedAtUtc: '2026-12-20T13:00:00.000Z' }, buildSparseXlsx([['Roll Number', 'Eligibility Verdict'], [members.AU02!.roll, 'ELIGIBLE']]))).json<EligibilityRunPreviewView>();
    expect((await confirmElig(coord, role2Id, init)).statusCode).toBe(200);

    // Sync AU02 backlog -> flags role2 AU02 stale_sync_pending=true
    const syncRes = (await stageRs(admin, {
      seasonId, originalFilename: 'a03-sync.xlsx', sourceRevision: 'A03-SYNC',
      academicRegisterRev: 10, preparedAtUtc: '2026-12-20T14:00:00.000Z',
    }, buildSparseXlsx([['Roll Number', 'Active Backlog'], [members.AU02!.roll, 'Yes']]))).json<RegisterSyncPreviewView>();
    expect((await confirmRs(admin, syncRes)).statusCode).toBe(200);

    const [flagged] = await migDb.db.select().from(rosterEntries).where(and(eq(rosterEntries.driveRoleId, role2Id), eq(rosterEntries.seasonMembershipId, members.AU02!.memId)));
    expect(flagged!.staleSyncPending).toBe(true);
    expect(flagged!.staleReasonTypes).toContain('ACADEMIC_SYNC');

    // Reapprove with OLDER timestamp and omitted academicRegisterRev -> hold MUST be preserved!
    const oldReapprove = (await stageElig(coord, role2Id, {
      originalFilename: 'r2-old.xlsx', sourceRevision: 'R2-OLD', importMode: 'FULL_REPLACEMENT',
      preparedAtUtc: '2026-12-20T13:59:59.000Z',
    }, buildSparseXlsx([['Roll Number', 'Eligibility Verdict'], [members.AU02!.roll, 'ELIGIBLE'], [members.AU08!.roll, 'ELIGIBLE']]))).json<EligibilityRunPreviewView>();
    expect(oldReapprove.run.staleWarning).toBe(true);
    expect((await confirmElig(coord, role2Id, oldReapprove, { allowStaleOverride: true, staleOverrideReason: 'Testing hold preservation when source lacks freshness.' })).statusCode).toBe(200);

    const [stillFlagged] = await migDb.db.select().from(rosterEntries).where(and(eq(rosterEntries.driveRoleId, role2Id), eq(rosterEntries.seasonMembershipId, members.AU02!.memId)));
    expect(stillFlagged!.status).toBe('ELIGIBLE_APPROVED');
    expect(stillFlagged!.staleSyncPending).toBe(true);

    // Reapprove with FRESH provenance (asOf > lastSyncedAt AND academicRegisterRev >= AU02 rev) -> clears hold with audit!
    const freshReapprove = (await stageElig(coord, role2Id, {
      originalFilename: 'r2-fresh.xlsx', sourceRevision: 'R2-FRESH', importMode: 'FULL_REPLACEMENT',
      academicRegisterRev: 10, preparedAtUtc: new Date(Date.now() + 60_000).toISOString(),
    }, buildSparseXlsx([['Roll Number', 'Eligibility Verdict'], [members.AU02!.roll, 'ELIGIBLE'], [members.AU08!.roll, 'ELIGIBLE']]))).json<EligibilityRunPreviewView>();
    expect(freshReapprove.run.status).toBe('STAGED_PREVIEW');
    expect(freshReapprove.run.previewToken).toBeTruthy();
    expect((await confirmElig(coord, role2Id, freshReapprove, {
      allowStaleOverride: freshReapprove.run.staleWarning,
      staleOverrideReason: 'Revalidating held student AU02 with fresh verified register rev 10 source.',
    })).statusCode).toBe(200);

    const [cleared] = await migDb.db.select().from(rosterEntries).where(and(eq(rosterEntries.driveRoleId, role2Id), eq(rosterEntries.seasonMembershipId, members.AU02!.memId)));
    expect(cleared!.staleSyncPending).toBe(false);
    const evs = await migDb.db.select().from(eligibilityReviewEvents).where(and(eq(eligibilityReviewEvents.driveRoleId, role2Id), eq(eligibilityReviewEvents.seasonMembershipId, members.AU02!.memId)));
    expect(evs.some((ev) => ev.action === 'HOLD_PRESERVED_UNVERIFIED_SOURCE')).toBe(true);
    expect(evs.some((ev) => ev.action === 'STALE_HOLD_CLEARED_BY_REVALIDATED_IMPORT')).toBe(true);
  });

  it('A05 & A06: detects lower-revision unchanged-match drift and blocks changed affected drives', async () => {
    const admin = await loginAs('USR-ADM01', 'ADMIN');
    const coord = await loginAs('USR-AU52-C1', 'COORDINATOR');

    // Stage AU05 changed (No->Yes) + AU06 matching No (both lower rev than AU09=9!)
    const buf = buildSparseXlsx([
      ['Roll Number', 'Active Backlog'],
      [members.AU05!.roll, 'Yes'],
      [members.AU06!.roll, 'No'],
    ]);
    const st = (await stageRs(admin, {
      seasonId, originalFilename: 'a05.xlsx', sourceRevision: 'A05-1',
      academicRegisterRev: 10, preparedAtUtc: new Date(Date.now() + 120_000).toISOString(),
    }, buf)).json<RegisterSyncPreviewView>();
    expect(st.canConfirm).toBe(true);

    // Advance AU06 (previously MATCHED_UNCHANGED) 1 -> 2 while season MAX stays >= 9
    await migDb.db.update(studentProfiles).set({ registerRevision: 2, hasActiveBacklog: true }).where(eq(studentProfiles.seasonMembershipId, members.AU06!.memId));

    const refreshed = (await app.inject({
      method: 'GET',
      url: `/api/admin/register-sync/batches/${st.batch.id}/preview`,
      headers: { cookie: admin.cookie },
    })).json<RegisterSyncPreviewView>();
    expect(refreshed.isStaleRelativeToLiveRegister).toBe(true);
    expect(refreshed.canConfirm).toBe(false);
    expect(refreshed.staleRowsSummary.some((s) => s.includes(members.AU06!.roll))).toBe(true);

    const confirmDenied = await confirmRs(admin, st);
    expect(confirmDenied.statusCode).toBe(409);
    expect(confirmDenied.json<{ code: string }>().code).toBe('STALE_PREVIEW');

    // A06: Stage AU06 change with 0 active drives, then approve AU06 on role2 -> MUST throw AFFECTED_DRIVES_CHANGED!
    const st6 = (await stageRs(admin, {
      seasonId, originalFilename: 'a06.xlsx', sourceRevision: 'A06-1',
      academicRegisterRev: 11, preparedAtUtc: new Date(Date.now() + 180_000).toISOString(),
    }, buildSparseXlsx([['Roll Number', 'Active Backlog'], [members.AU06!.roll, 'No']]))).json<RegisterSyncPreviewView>();
    expect(st6.batch.counts.affectedDrivesCount).toBe(0);

    const add6 = (await stageElig(coord, role2Id, {
      originalFilename: 'a06-r2.xlsx', sourceRevision: 'A06-R2', importMode: 'INCREMENTAL',
      academicRegisterRev: 11, preparedAtUtc: new Date(Date.now() + 180_000).toISOString(),
    }, buildSparseXlsx([['Roll Number', 'Eligibility Verdict'], [members.AU06!.roll, 'ELIGIBLE']]))).json<EligibilityRunPreviewView>();
    expect((await confirmElig(coord, role2Id, add6)).statusCode).toBe(200);

    const c6 = await confirmRs(admin, st6);
    expect(c6.statusCode).toBe(409);
    expect(c6.json<{ code: string }>().code).toBe('AFFECTED_DRIVES_CHANGED');
  });

  it('A08 & A10: deterministically serializes E.confirmRun vs S.confirmBatch in BOTH commit orders and R vs S without deadlocks', async () => {
    const admin = await loginAs('USR-ADM01', 'ADMIN');
    const coord = await loginAs('USR-AU52-C1', 'COORDINATOR');

    // Helper: deterministically make `first` acquire the season lock while `second` queues on it
    const runOrdered = async <T1, T2>(
      first: () => Promise<T1>,
      second: () => Promise<T2>,
    ): Promise<[T1, T2]> => {
      const p1 = first();
      await new Promise((r) => setTimeout(r, 80));
      const p2 = second();
      return Promise.all([p1, p2]);
    };

    // Order 1: S commits BEFORE E -> S wins (200), E MUST throw STALE_REGISTER_DRIFT (409), AU08 flagged stale_sync_pending=true!
    const sP1 = (await stageRs(admin, {
      seasonId, originalFilename: 'a08-s1.xlsx', sourceRevision: 'A08-S1',
      academicRegisterRev: 12, preparedAtUtc: new Date(Date.now() + 240_000).toISOString(),
    }, buildSparseXlsx([['Roll Number', 'Active Backlog'], [members.AU08!.roll, 'Yes']]))).json<RegisterSyncPreviewView>();
    const eP1 = (await stageElig(coord, role2Id, {
      originalFilename: 'a08-e1.xlsx', sourceRevision: 'A08-E1', importMode: 'INCREMENTAL',
      academicRegisterRev: 12, preparedAtUtc: new Date(Date.now() + 240_000).toISOString(),
    }, buildSparseXlsx([['Roll Number', 'Eligibility Verdict'], [members.AU08!.roll, 'ELIGIBLE'], [members.AU10!.roll, 'ELIGIBLE']]))).json<EligibilityRunPreviewView>();

    const [rs1, el1] = await runOrdered(
      () => confirmRs(admin, sP1),
      () => confirmElig(coord, role2Id, eP1),
    );
    expect(rs1.statusCode).toBe(200);
    expect(el1.statusCode).toBe(409);
    expect(el1.json<{ code: string }>().code).toBe('STALE_REGISTER_DRIFT');
    const [au08After1] = await migDb.db.select().from(rosterEntries).where(and(eq(rosterEntries.driveRoleId, role2Id), eq(rosterEntries.seasonMembershipId, members.AU08!.memId)));
    expect(au08After1!.staleSyncPending).toBe(true);

    // Order 2: E commits BEFORE S (adding AU10 to role2 while S updates AU08 & AU10) -> E wins (200), S MUST throw AFFECTED_DRIVES_CHANGED (409)!
    // Omit academicRegisterRev on eP2 so AU08's unresolved hold from Order 1 MUST remain preserved.
    const sP2 = (await stageRs(admin, {
      seasonId, originalFilename: 'a08-s2.xlsx', sourceRevision: 'A08-S2',
      academicRegisterRev: 13, preparedAtUtc: new Date(Date.now() + 260_000).toISOString(),
    }, buildSparseXlsx([['Roll Number', 'Active Backlog'], [members.AU08!.roll, 'No'], [members.AU10!.roll, 'Yes']]))).json<RegisterSyncPreviewView>();
    const eP2 = (await stageElig(coord, role2Id, {
      originalFilename: 'a08-e2.xlsx', sourceRevision: 'A08-E2', importMode: 'INCREMENTAL',
      preparedAtUtc: new Date(Date.now() + 260_000).toISOString(),
    }, buildSparseXlsx([['Roll Number', 'Eligibility Verdict'], [members.AU08!.roll, 'ELIGIBLE'], [members.AU10!.roll, 'ELIGIBLE']]))).json<EligibilityRunPreviewView>();

    const [el2, rs2] = await runOrdered(
      () => confirmElig(coord, role2Id, eP2, {
        allowStaleOverride: eP2.run.staleWarning,
        staleOverrideReason: 'Testing A08 Order 2 lock serialization with unresolved hold on AU08.',
      }),
      () => confirmRs(admin, sP2),
    );
    expect(el2.statusCode).toBe(200);
    expect(rs2.statusCode).toBe(409);
    expect(rs2.json<{ code: string }>().code).toBe('AFFECTED_DRIVES_CHANGED');
    // AU08 hold MUST remain intact!
    const [au08After2] = await migDb.db.select().from(rosterEntries).where(and(eq(rosterEntries.driveRoleId, role2Id), eq(rosterEntries.seasonMembershipId, members.AU08!.memId)));
    expect(au08After2!.staleSyncPending).toBe(true);

    // A10: Concurrent correction submission + register sync on same student AU05 -> zero deadlocks, clean serialized result!
    const student = await loginAs('USR-AU05', 'STUDENT');
    const rsA10 = (await stageRs(admin, {
      seasonId, originalFilename: 'a10-s.xlsx', sourceRevision: 'A10-S',
      academicRegisterRev: 14, preparedAtUtc: new Date(Date.now() + 300_000).toISOString(),
    }, buildSparseXlsx([['Roll Number', 'Active Backlog'], [members.AU05!.roll, 'Yes']]))).json<RegisterSyncPreviewView>();
    const [corrRes, syncRes] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/records/seasons/${seasonId}/corrections`,
        headers: { cookie: student.cookie, [CSRF_HEADER_NAME]: student.csrf, origin: WEB_ORIGIN },
        payload: {
          fieldName: 'has_active_backlog',
          proposedValue: 'true',
          reason: 'Exam office updated backlog status on transcript.',
          evidenceRef: 'Exam Office Transcript Ref #AU05-2026',
          idempotencyKey: 'au05-a10-race-0001',
        },
      }),
      confirmRs(admin, rsA10),
    ]);
    // Either sync wins first (corrRes -> 400 NO_CHANGE_REQUESTED) or correction wins first (syncRes -> 409 conflict).
    expect(corrRes.statusCode === 200 && syncRes.statusCode === 200).toBe(false);
    if (syncRes.statusCode === 200) {
      expect(corrRes.statusCode).toBe(400);
      expect(corrRes.json<{ code: string }>().code).toBe('NO_CHANGE_REQUESTED');
    } else {
      expect(corrRes.statusCode).toBe(200);
      expect(syncRes.statusCode).toBe(409);
    }
    void [academicCorrectionRequests, academicSemesterRecords, writebackRecords, verifiedOffers];
  });

  it('A09 & A12: returns applied batch beyond latest 25 and enforces DB immutability & composite season FK', async () => {
    const admin = await loginAs('USR-ADM01', 'ADMIN');
    const baseSt = (await stageRs(admin, {
      seasonId, originalFilename: 'a09-target.xlsx', sourceRevision: 'A09-TARGET',
      academicRegisterRev: 14, preparedAtUtc: new Date(Date.now() + 360_000).toISOString(),
    }, buildSparseXlsx([['Roll Number', '10th Score', '10th Score Scale'], [members.AU07!.roll, '95.00', 'PERCENTAGE']]))).json<RegisterSyncPreviewView>();

    // Stage 26 newer previews to push target outside workspace latest-25 list
    for (let i = 0; i < 26; i += 1) {
      await stageRs(admin, {
        seasonId, originalFilename: `noise-${i}.xlsx`, sourceRevision: `NOISE-${i}`,
      }, buildSparseXlsx([['Roll Number', '10th Score', '10th Score Scale'], [members.AU07!.roll, '90.00', 'PERCENTAGE']]));
    }

    const c1 = await confirmRs(admin, baseSt);
    expect(c1.statusCode).toBe(200);
    const j1 = c1.json<{ batch: RegisterSyncPreviewView['batch']; idempotentReplay: boolean }>();
    expect(j1.batch?.batchCode).toBe(baseSt.batch.batchCode);
    expect(j1.idempotentReplay).toBe(false);

    const c2 = await confirmRs(admin, baseSt);
    expect(c2.statusCode).toBe(200);
    const j2 = c2.json<{ batch: RegisterSyncPreviewView['batch']; idempotentReplay: boolean }>();
    expect(j2.batch?.batchCode).toBe(baseSt.batch.batchCode);
    expect(j2.idempotentReplay).toBe(true);

    // A12: Cross-season membership FK on register_sync_entries blocked!
    await expect(
      migDb.db.insert(registerSyncEntries).values({
        batchId: baseSt.batch.id,
        seasonId,
        rowNumber: 999,
        rawRollNumber: '25AU5299',
        normalizedRollNumber: '25AU5299',
        seasonMembershipId: members.OTHER!.memId, // WRONG season!
        validationOutcome: 'MATCHED_UNCHANGED',
        severity: 'OK',
      }),
    ).rejects.toThrow();

    // A12: portal_app CANNOT UPDATE eligibility_handoff_entries or cgpa_value on academic_semester_records!
    await expect(
      appDb.db.execute(sql`UPDATE "app"."eligibility_handoff_entries" SET "message" = 'tamper'`),
    ).rejects.toThrow();

    const [semRow] = await migDb.db.insert(academicSemesterRecords).values({
      seasonMembershipId: members.AU07!.memId, programmeType: 'B_TECH', semesterNumber: 5,
      cgpaValue: '8.50', registerRevision: 10, isLatest: true, verifiedByUserId: adminUserId,
    }).returning();
    await expect(
      appDb.db.execute(sql`UPDATE "app"."academic_semester_records" SET "cgpa_value" = 9.99 WHERE "id" = ${semRow!.id}`),
    ).rejects.toThrow();
    // Permitted one-way demotion true -> false works, re-promoting false -> true fails!
    await appDb.db.execute(sql`UPDATE "app"."academic_semester_records" SET "is_latest" = false WHERE "id" = ${semRow!.id}`);
    await expect(
      appDb.db.execute(sql`UPDATE "app"."academic_semester_records" SET "is_latest" = true WHERE "id" = ${semRow!.id}`),
    ).rejects.toThrow();

    // Confirm eligibility_handoff_entries trigger blocks even migrator UPDATE!
    await expect(
      migDb.db.execute(sql`UPDATE "app"."eligibility_handoff_entries" SET "message" = 'tamper' WHERE "id" IN (SELECT "id" FROM "app"."eligibility_handoff_entries" LIMIT 1)`),
    ).rejects.toThrow();

    // A16: Validation report workbook includes Expected Rows / Exported Rows reconciliation
    const a16Stage = (await stageElig(admin, roleId, { originalFilename: 'a16.xlsx', sourceRevision: 'A16', importMode: 'INCREMENTAL' }, buildSparseXlsx([['Roll Number', 'Eligibility Verdict'], [members.AU01!.roll, 'ELIGIBLE']]))).json<EligibilityRunPreviewView>();
    const repRes = await app.inject({
      method: 'GET',
      url: `/api/drives/${driveId}/roles/${roleId}/eligibility/runs/${a16Stage.run.id}/report`,
      headers: { cookie: admin.cookie },
    });
    expect(repRes.statusCode).toBe(200);
    const repEntries = await extractSafeOoxmlEntries(repRes.rawPayload, DEFAULT_EXCEL_UPLOAD_LIMITS);
    const sharedText = repEntries.get('xl/sharedStrings.xml')?.toString('utf8') ?? '';
    expect(sharedText).toContain('Expected Rows');
    expect(sharedText).toContain('Exported Rows');

    // Suppress unused imports
    void [registerSyncBatches, eligibilityHandoffEntries];
  }, 30_000);
});
