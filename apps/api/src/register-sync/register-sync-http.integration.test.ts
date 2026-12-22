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
  type RegisterSyncPreviewView,
  type RegisterSyncWorkspaceView,
} from '@placemd/contracts';
import {
  academicCorrectionRequests,
  academicSemesterRecords,
  and,
  applications,
  applicationVersions,
  assertLiveTestDatabaseIdentity,
  buildSecurityTestDbSpecs,
  createDatabaseClient,
  driveRoles,
  drives,
  eligibilityReviewEvents,
  eq,
  externalIdentities,
  logicalNotifications,
  notificationBatches,
  placedDerivedSnapshots,
  placementSeasons,
  registerSyncBatches,
  registerSyncEntries,
  resumeLinkVersions,
  rosterEntries,
  rosterRevisionMembers,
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
import { loadApiEnv } from '../../dist/env.js';
import {
  XLSX_MIME_TYPE,
  registerXlsxBodyParser,
} from '../../dist/excel/excel-limits.js';
import { parseAcademicRegisterWorkbookDirect } from '../../dist/excel/ooxml-parser.js';
import { RegisterSyncController } from '../../dist/register-sync/register-sync.controller.js';
import { RegisterSyncService } from '../../dist/register-sync/register-sync.service.js';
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
    for (let j = 0; j < 8; j += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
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
              if (c.type === 'formula') return `<c r="${ref}" t="str"><f>${xmlEsc(c.v)}</f><v>1</v></c>`;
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
        `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="ACADEMIC_REGISTER" sheetId="1" r:id="rId1"/>${meta ? `<sheet name="_REGISTER_META" sheetId="2" r:id="rId2"/>` : ''}</sheets></workbook>`,
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>${meta ? `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>` : ''}</Relationships>`,
      ),
    },
    { name: 'xl/worksheets/sheet1.xml', content: Buffer.from(makeSheetXml(rows)) },
  ];
  if (meta) {
    files.push({
      name: 'xl/worksheets/sheet2.xml',
      content: Buffer.from(makeSheetXml([[{ v: 'key' }, { v: 'value' }], ...Object.entries(meta).map(([k, v]) => [{ v: k }, { v }])])),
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

function hdr(cols: string[]): Array<{ v: string }> {
  return cols.map((v) => ({ v }));
}

describe('Task 5.2b Bulk Verified Academic Register Sync HTTP + PG18 suite', () => {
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
  let otherSeasonId = '';
  let admId = '';
  let dualAdminId = '';
  let s1UserId = '';
  let s1MemId = '';
  let s2MemId = '';
  let s3MemId = '';
  let s4MemId = ''; // leading zeros
  let omittedMemId = '';
  let roleId = '';
  let placedSnapId = '';

  const loginAs = async (canonicalCode: string, role: 'STUDENT' | 'COORDINATOR' | 'ADMIN') => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/dev/login',
      headers: { origin: WEB_ORIGIN },
      payload: { canonicalCode, activeRoleContext: role },
    });
    expect(res.statusCode).toBe(200);
    return {
      cookie: getCookie(res.headers),
      csrf: String(res.json<Record<string, unknown>>().csrfToken),
    };
  };

  const stage = (
    auth: { cookie: string; csrf: string },
    meta: Record<string, unknown>,
    payload: Buffer,
  ) =>
    app.inject({
      method: 'POST',
      url: '/api/admin/register-sync/batches/stage',
      headers: {
        cookie: auth.cookie,
        [CSRF_HEADER_NAME]: auth.csrf,
        origin: WEB_ORIGIN,
        'content-type': XLSX_MIME_TYPE,
        'x-register-sync-meta': encodeURIComponent(JSON.stringify(meta)),
      },
      payload,
    });

  beforeAll(async () => {
    await assertLiveTestDatabaseIdentity(buildSecurityTestDbSpecs(process.env));
    appDb = createDatabaseClient(appUrl, { max: 8 });
    migDb = createDatabaseClient(migratorUrl, { max: 4 });

    const env = loadApiEnv({
      NODE_ENV: 'test',
      APP_MODE: 'demo',
      ENABLE_DEV_AUTH: 'true',
      WEB_ORIGIN,
      SESSION_CSRF_SECRET: 'test-t52b-csrf-secret-key-at-least-32-chars!!',
      APP_DATABASE_URL: appUrl,
    });

    class RegSyncTestModule {}
    Module({
      controllers: [AuthController, RegisterSyncController],
      providers: [
        { provide: API_ENV_TOKEN, useValue: env },
        { provide: DB_CLIENT_TOKEN, useValue: appDb },
        SessionService,
        AuthorizationService,
        AccessGuard,
        RegisterSyncService,
        { provide: APP_GUARD, useClass: AccessGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    })(RegSyncTestModule);

    app = await NestFactory.create<NestFastifyApplication>(
      RegSyncTestModule,
      new FastifyAdapter({ trustProxy: false }),
      { logger: false },
    );
    app.setGlobalPrefix('api');
    await app.register(fastifyCookie);
    registerPrivateCachePolicy(app.getHttpAdapter().getInstance());
    registerXlsxBodyParser(app.getHttpAdapter().getInstance(), env.excelUploadLimits.maxFileBytes);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    // Isolated dedicated season so parallel test suites never pollute max register_revision!
    const [sMain] = await migDb.db
      .insert(placementSeasons)
      .values({
        code: '2026-27-RS',
        name: 'T52b Register Sync Season',
        status: 'OPEN',
        startsAt: new Date('2026-07-01T00:00:00.000Z'),
        endsAt: new Date('2027-06-30T23:59:59.000Z'),
      })
      .returning();
    seasonId = sMain!.id;

    const [sOther] = await migDb.db
      .insert(placementSeasons)
      .values({
        code: '2025-26-RS',
        name: 'T52b Old Season',
        status: 'ARCHIVED',
        startsAt: new Date('2025-07-01T00:00:00.000Z'),
        endsAt: new Date('2026-06-30T23:59:59.000Z'),
      })
      .returning();
    otherSeasonId = sOther!.id;

    const [adm] = await migDb.db.select().from(users).where(eq(users.canonicalCode, 'USR-ADM01'));
    admId = adm!.id;

    const mkUser = async (code: string, name: string, roles: Array<'STUDENT' | 'COORDINATOR' | 'ADMIN'>) => {
      await migDb.db.insert(users).values({
        canonicalCode: code,
        fullName: name,
        institutionalEmail: `${code.toLowerCase()}@demo.invalid`,
        isSyntheticDemo: true,
        status: 'ACTIVE',
      }).onConflictDoNothing({ target: users.canonicalCode });
      const [u] = await migDb.db.select().from(users).where(eq(users.canonicalCode, code));
      await migDb.db.insert(externalIdentities).values({
        userId: u!.id, idpIssuer: 'https://demo-idp.invalid', idpSubject: `sso-${code.toLowerCase()}`, hostedDomain: 'demo.invalid', emailVerified: true, boundByUserId: admId,
      }).onConflictDoNothing();
      for (const r of roles) {
        await migDb.db.insert(userRoleAssignments).values({
          userId: u!.id, seasonId: r === 'ADMIN' ? null : seasonId, role: r, canCreateDrives: r === 'COORDINATOR', assignedByUserId: admId,
        }).onConflictDoNothing();
      }
      return u!.id;
    };

    dualAdminId = await mkUser('USR-RS-DUALADM', 'Dual Admin Student', ['ADMIN', 'STUDENT']);
    await mkUser('USR-RS-COORD', 'RS Coordinator Only', ['COORDINATOR']);
    s1UserId = await mkUser('USR-RS-S01', 'Aarav RS', ['STUDENT']);
    const s2Uid = await mkUser('USR-RS-S02', 'Meera RS', ['STUDENT']);
    const s3Uid = await mkUser('USR-RS-S03', 'Rohan MTech RS', ['STUDENT']);
    const s4Uid = await mkUser('USR-RS-S04', 'Diya Leading Zero', ['STUDENT']);
    const omUid = await mkUser('USR-RS-OMIT', 'Omitted Untouched', ['STUDENT']);
    const oldUid = await mkUser('USR-RS-OLD', 'Old Season Student', ['STUDENT']);

    const mkMember = async (
      targetSeasonId: string,
      userId: string,
      roll: string,
      prog: 'B_TECH' | 'M_TECH',
      branch: string,
      snapshot?: Record<string, unknown>,
    ) => {
      const [m] = await migDb.db
        .insert(seasonMemberships)
        .values({
          seasonId: targetSeasonId,
          userId,
          rollNumber: roll,
          programmeType: prog,
          programmeBranch: branch,
          registrationStatus: 'VERIFIED_ACTIVE',
          registeredAt: new Date(),
          currentResumeUrl: 'https://demo.invalid/resumes/rs-v1.pdf',
          registrationReceiptCode: snapshot ? `REG-${roll}` : null,
          registrationReceiptSnapshot: snapshot ?? null,
        })
        .returning();
      return m!.id;
    };

    await mkMember(seasonId, dualAdminId, '26RSADM1', 'B_TECH', 'CSE');
    s1MemId = await mkMember(seasonId, s1UserId, '26RS001', 'B_TECH', 'CSE', { programmeBranch: 'CSE', cgpaLatest: '8.10', resumeUrl: 'https://demo.invalid/resumes/rs-v1.pdf' });
    s2MemId = await mkMember(seasonId, s2Uid, '26RS002', 'B_TECH', 'ECE');
    s3MemId = await mkMember(seasonId, s3Uid, '26RS003', 'M_TECH', 'CSE-AI');
    s4MemId = await mkMember(seasonId, s4Uid, '0026RS004', 'B_TECH', 'IT');
    omittedMemId = await mkMember(seasonId, omUid, '26RS099', 'B_TECH', 'ME');
    await mkMember(otherSeasonId, oldUid, '25RSOLD', 'B_TECH', 'CSE');

    await migDb.db.insert(studentProfiles).values([
      { seasonMembershipId: s1MemId, tenthPassingYear: 2020, tenthScore: '91.00', tenthScoreScale: 'PERCENTAGE', tenthBoard: 'CBSE', twelfthPassingYear: 2022, twelfthScore: '89.50', twelfthScoreScale: 'PERCENTAGE', hasActiveBacklog: false, registerRevision: 1 },
      { seasonMembershipId: s2MemId, tenthScore: '88.00', tenthScoreScale: 'PERCENTAGE', hasActiveBacklog: false, registerRevision: 1 },
      { seasonMembershipId: s3MemId, ugBranch: 'ECE', ugPassingYear: 2024, ugCgpa: '8.20', ugScoreScale: 'CGPA_10', registerRevision: 1 },
      { seasonMembershipId: s4MemId, registerRevision: 1 },
      { seasonMembershipId: omittedMemId, tenthScore: '85.00', tenthScoreScale: 'PERCENTAGE', registerRevision: 1 },
    ]);

    await migDb.db.insert(academicSemesterRecords).values([
      { seasonMembershipId: s1MemId, programmeType: 'B_TECH', semesterNumber: 5, cgpaValue: '8.00', registerRevision: 1, isLatest: false, verifiedByUserId: admId },
      { seasonMembershipId: s1MemId, programmeType: 'B_TECH', semesterNumber: 6, cgpaValue: '8.10', registerRevision: 1, isLatest: true, verifiedByUserId: admId },
      { seasonMembershipId: s2MemId, programmeType: 'B_TECH', semesterNumber: 6, cgpaValue: '7.50', registerRevision: 1, isLatest: true, verifiedByUserId: admId },
    ]);

    // Existing open correction request on S02 (has_active_backlog) -> must conflict!
    await migDb.db.insert(academicCorrectionRequests).values({
      seasonId,
      seasonMembershipId: s2MemId,
      requestedByUserId: s2Uid,
      fieldName: 'has_active_backlog',
      sourceRegisterRevision: 1,
      proposedValue: 'true',
      reason: 'Grade sheet still shows active backlog.',
      status: 'SUBMITTED',
    });

    // Resume version, drive, finalized roster revision, roster entry, application + immutable version, verified offer, and PlaceD derived snapshot for S01!
    await migDb.db.insert(resumeLinkVersions).values({
      seasonId,
      seasonMembershipId: s1MemId,
      versionNumber: 1,
      resumeUrl: 'https://demo.invalid/resumes/rs-v1.pdf',
      linkType: 'DIRECT_PDF_URL',
      changeSource: 'PROFILE_UPDATE',
      changedByUserId: s1UserId,
    });
    const [drv] = await migDb.db.insert(drives).values({
      seasonId, driveCode: 'DRV-RS-ACTIVE', companyName: 'Orbit Systems RS', recruiterContactEmail: 'orbit@demo.invalid', status: 'PUBLISHED', createdByUserId: admId,
    }).returning();
    const [rl] = await migDb.db.insert(driveRoles).values({
      seasonId, driveId: drv!.id, roleCode: 'ROLE-RS-ENG', title: 'Backend Engineer', description: 'Synthetic RS role.', locations: ['Delhi'], publishedAt: new Date(), jobType: 'FTE', status: 'PUBLISHED_OPEN', ctcDisclosureStatus: 'DISCLOSED', annualCtcInr: '1600000.00', cutoffAt: new Date('2027-07-01T12:00:00Z'),
    }).returning();
    roleId = rl!.id;
    const revRow = await migDb.db.transaction(async (tx) => {
      const [created] = await tx.insert(rosterRevisions).values({
        seasonId,
        driveRoleId: roleId,
        revisionNo: 1,
        sourceRevision: 'RS-INIT-r1',
        sourcePreparedAt: new Date(),
        normalizedSetHash: 'a'.repeat(64),
        approvedCount: 1,
        addedCount: 1,
        omittedFlaggedCount: 0,
        isFinalized: false,
        approvedByUserId: admId,
      }).returning();
      await tx.insert(rosterRevisionMembers).values({
        rosterRevisionId: created!.id,
        seasonId,
        driveRoleId: roleId,
        seasonMembershipId: s1MemId,
        rollNumberSnapshot: '26RS001',
      });
      await tx.update(rosterRevisions).set({ isFinalized: true }).where(eq(rosterRevisions.id, created!.id));
      return created!;
    });
    await migDb.db.insert(rosterEntries).values({
      seasonId, driveRoleId: roleId, seasonMembershipId: s1MemId, status: 'ELIGIBLE_APPROVED', latestRosterRevisionId: revRow!.id,
    });
    const [appRow] = await migDb.db.insert(applications).values({
      seasonId, driveId: drv!.id, driveRoleId: roleId, seasonMembershipId: s1MemId, receiptCode: 'RCPT-RS-S1', status: 'LOCKED_CLOSED', activeVersionNo: 1, submittedAt: new Date(), lockedAt: new Date(),
    }).returning();
    await migDb.db.insert(applicationVersions).values({
      applicationId: appRow!.id,
      driveRoleId: roleId,
      versionNumber: 1,
      rosterRevisionId: revRow!.id,
      submittedResumeUrl: 'https://demo.invalid/resumes/rs-v1.pdf',
      snapshotRollNumber: '26RS001',
      snapshotFullName: 'Aarav RS',
      snapshotInstitutionalEmail: 'usr-rs-s01@demo.invalid',
      snapshotBranch: 'CSE',
      snapshotCgpaLatest: '8.10',
      snapshotHasActiveBacklog: false,
      answersJson: {},
      submittedAt: new Date(),
    });
    await migDb.db.insert(verifiedOffers).values({
      offerCode: 'OFF-RS-S1', seasonId, seasonMembershipId: s1MemId, driveId: drv!.id, driveRoleId: roleId, companyName: 'Orbit Systems RS', jobType: 'FTE', annualCtcInr: '1600000.00', evidenceRef: 'synthetic://rs-offer', verifiedByUserId: admId, verifiedAt: new Date(), writebackIdempotencyKey: 'WB-RS-S1',
    });
    const [ps] = await migDb.db.insert(placedDerivedSnapshots).values({
      seasonMembershipId: s1MemId, policyRevision: 'PLACED-RS-1', legacyMinEligibleCtcRaw: '150', blockingOfferRaw: '1', asOf: new Date(),
    }).returning();
    placedSnapId = ps!.id;
  });

  afterAll(async () => {
    await app?.close();
    await appDb?.pool.end();
    await migDb?.pool.end();
  });

  it('enforces strict ADMIN-only access and serves hardened .xlsx template', async () => {
    const admin = await loginAs('USR-ADM01', 'ADMIN');
    const coord = await loginAs('USR-RS-COORD', 'COORDINATOR');
    const student = await loginAs('USR-RS-S01', 'STUDENT');

    const unauth = await app.inject({ method: 'GET', url: '/api/admin/register-sync' });
    expect(unauth.statusCode).toBe(401);

    for (const denied of [coord, student]) {
      expect((await app.inject({ method: 'GET', url: `/api/admin/register-sync?seasonId=${seasonId}`, headers: { cookie: denied.cookie } })).statusCode).toBe(403);
      expect((await app.inject({ method: 'GET', url: `/api/admin/register-sync/template?seasonId=${seasonId}`, headers: { cookie: denied.cookie } })).statusCode).toBe(403);
      expect((await stage(denied, { seasonId, originalFilename: 'x.xlsx', sourceRevision: 'R1' }, buildXlsx([hdr(['Roll Number']), [{ v: '26RS001' }]]))).statusCode).toBe(403);
    }

    const tpl = await app.inject({
      method: 'GET',
      url: `/api/admin/register-sync/template?seasonId=${seasonId}`,
      headers: { cookie: admin.cookie },
    });
    expect(tpl.statusCode).toBe(200);
    expect(tpl.headers['content-type']).toBe(XLSX_MIME_TYPE);
    expect(tpl.headers['x-content-type-options']).toBe('nosniff');
    expect(tpl.headers['cache-control']).toContain('no-store');
    const parsed = await parseAcademicRegisterWorkbookDirect(tpl.rawPayload, DEFAULT_EXCEL_UPLOAD_LIMITS);
    expect(parsed.meta.season_id).toBe('2026-27-RS');
    expect(parsed.unauthorizedHeaders).toHaveLength(0);
  });

  it('rejects PlaceD-derived and unauthorized headers, validates every row rule, detects conflicts and self-impact, and exports safe report', async () => {
    const admin = await loginAs('USR-ADM01', 'ADMIN');
    const dualAdmin = await loginAs('USR-RS-DUALADM', 'ADMIN');

    const placedRes = await stage(
      admin,
      { seasonId, originalFilename: 'placed-bad.xlsx', sourceRevision: 'P-1' },
      buildXlsx([hdr(['Roll Number', 'Min Elligible CTC', 'Blocking']), [{ v: '26RS001' }, { v: '150' }, { v: '1' }]]),
    );
    expect(placedRes.statusCode).toBe(422);
    expect(placedRes.json<Record<string, unknown>>().code).toBe('PLACED_DERIVED_COLUMN_FORBIDDEN');

    const unauthColRes = await stage(
      admin,
      { seasonId, originalFilename: 'unauth-col.xlsx', sourceRevision: 'U-1' },
      buildXlsx([hdr(['Roll Number', 'Resume Link', 'Personal Email']), [{ v: '26RS001' }, { v: 'https://evil.invalid' }, { v: 'a@demo.invalid' }]]),
    );
    expect(unauthColRes.statusCode).toBe(422);
    expect(unauthColRes.json<Record<string, unknown>>().code).toBe('UNAUTHORIZED_COLUMN');

    const mixedBad = buildXlsx(
      [
        hdr(['Roll Number', 'Full Name', 'Latest Semester', 'Semester CGPA', 'Active Backlog', '10th Score', '10th Score Scale', 'B.Tech CGPA', 'B.Tech Score Scale']),
        [{ v: '26001', type: 'num' }, { v: 'NumRoll' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }],
        [{ v: 'CONCAT("26","RS001")', type: 'formula' }, { v: 'Formula' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }],
        [{ v: '26RS001' }, { v: 'Wrong Name' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }],
        [{ v: '26RS001' }, { v: 'Aarav RS' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }], // duplicate
        [{ v: '99NOPE' }, { v: 'Ghost' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }], // unknown
        [{ v: '25RSOLD' }, { v: 'Old Season Student' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }], // wrong season
        [{ v: '26RS002' }, { v: 'Meera RS' }, { v: '' }, { v: '' }, { v: 'Yes' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }], // open correction conflict!
        [{ v: '0026RS004' }, { v: 'Diya Leading Zero' }, { v: '6' }, { v: '' }, { v: '' }, { v: '90.00' }, { v: '' }, { v: '' }, { v: '' }], // incomplete sem pair
        [{ v: '26RS003' }, { v: 'Rohan MTech RS' }, { v: '' }, { v: '' }, { v: '' }, { v: '92.00' }, { v: '' }, { v: '' }, { v: '' }], // missing score scale
        [{ v: '26RS099' }, { v: 'Omitted Untouched' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '8.40' }, { v: 'CGPA_10' }], // M.Tech field on B.Tech!
      ],
      { schema_version: '1.0', season_id: '2026-27-RS' },
    );
    const badRes = await stage(admin, { seasonId, originalFilename: 'bad-rs.xlsx', sourceRevision: 'ERR-RS1' }, mixedBad);
    expect(badRes.statusCode).toBe(200);
    const bp = badRes.json<RegisterSyncPreviewView>();
    expect(bp.batch.status).toBe('REJECTED');
    expect(bp.canConfirm).toBe(false);
    expect(bp.batch.counts.conflictCount).toBe(1);
    const outcomes = new Set(bp.entries.map((e) => e.validationOutcome));
    expect(outcomes.has('MALFORMED_IDENTIFIER')).toBe(true);
    expect(outcomes.has('AMBIGUOUS_MATCH')).toBe(true);
    expect(outcomes.has('DUPLICATE_IN_FILE')).toBe(true);
    expect(outcomes.has('UNKNOWN_ROLL_NUMBER')).toBe(true);
    expect(outcomes.has('WRONG_SEASON')).toBe(true);
    expect(outcomes.has('CORRECTION_CONFLICT')).toBe(true);
    expect(outcomes.has('INVALID_VALUE')).toBe(true);
    expect(outcomes.has('MISSING_SCORE_SCALE')).toBe(true);
    expect(outcomes.has('PROGRAMME_FIELD_NOT_APPLICABLE')).toBe(true);

    // Download formula-safe report
    const rep = await app.inject({
      method: 'GET',
      url: `/api/admin/register-sync/batches/${bp.batch.id}/report`,
      headers: { cookie: admin.cookie },
    });
    expect(rep.statusCode).toBe(200);
    expect(rep.headers['content-type']).toBe(XLSX_MIME_TYPE);

    // Dual-role ADMIN cannot bulk-modify own student record!
    const selfRes = await stage(
      dualAdmin,
      { seasonId, originalFilename: 'self-rs.xlsx', sourceRevision: 'SELF-RS1' },
      buildXlsx([hdr(['Roll Number', 'Active Backlog']), [{ v: '26RSADM1' }, { v: 'Yes' }]]),
    );
    expect(selfRes.statusCode).toBe(200);
    const sp = selfRes.json<RegisterSyncPreviewView>();
    expect(sp.selfConflictBlocked).toBe(true);
    expect(sp.canConfirm).toBe(false);
    expect(sp.entries[0]!.validationOutcome).toBe('SELF_CONFLICT_BLOCKED');
  });

  it('applies verified updates transactionally, keeps blanks/omitted untouched, preserves snapshots/PlaceD/latest sem, flags active rosters, and handles races/idempotency', async () => {
    const admin = await loginAs('USR-ADM01', 'ADMIN');

    // Stage two competing previews -> test stale preview + concurrency [200, 409]
    const validBuf = buildXlsx(
      [
        hdr(['Roll Number', 'Full Name', 'Branch', 'Latest Semester', 'Semester CGPA', 'Active Backlog', '10th Score', '10th Score Scale', 'B.Tech CGPA', 'B.Tech Score Scale']),
        // S01: update Branch + earlier Sem 5 CGPA (must preserve Sem 6 is_latest=true!) — leave 10th/12th blank (KEEP EXISTING!)
        [{ v: '26RS001' }, { v: 'Aarav RS' }, { v: 'CSE-AI' }, { v: '5' }, { v: '8.35' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }],
        // S03 (M.Tech): update ugCgpa cleanly
        [{ v: '26RS003' }, { v: 'Rohan MTech RS' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '8.55' }, { v: 'CGPA_10' }],
        // S04 (leading zero!): update 10th Score + Scale
        [{ v: '0026RS004' }, { v: 'Diya Leading Zero' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '94.20' }, { v: 'PERCENTAGE' }, { v: '' }, { v: '' }],
        // S02 unchanged row (blank backlog avoids open correction conflict!)
        [{ v: '26RS002' }, { v: 'Meera RS' }, { v: '' }, { v: '' }, { v: '' }, { v: '' }, { v: '88.00' }, { v: 'PERCENTAGE' }, { v: '' }, { v: '' }],
      ],
      { schema_version: '1.0', season_id: '2026-27-RS' },
    );

    const beforeJobsRes = await migDb.db.execute<{ id: string }>(sql`SELECT id::text AS id FROM pgboss.job`);
    const beforeJobIds = new Set(beforeJobsRes.rows.map((r) => r.id));

    const pA = (await stage(admin, { seasonId, originalFilename: 'sync-a.xlsx', sourceRevision: 'SYNC-A', academicRegisterRev: 1, preparedAtUtc: new Date(Date.now() + 60_000).toISOString() }, validBuf)).json<RegisterSyncPreviewView>();
    const pB = (await stage(admin, { seasonId, originalFilename: 'sync-b.xlsx', sourceRevision: 'SYNC-B', academicRegisterRev: 1, preparedAtUtc: new Date(Date.now() + 60_000).toISOString() }, validBuf)).json<RegisterSyncPreviewView>();

    expect(pA.canConfirm).toBe(true);
    expect(pA.batch.counts.changedStudents).toBe(3);
    expect(pA.batch.counts.unchangedStudents).toBe(1);
    expect(pA.batch.counts.omittedUntouchedCount).toBe(2); // 26RSADM1 + 26RS099
    expect(pA.batch.counts.affectedDrivesCount).toBe(1);
    expect(pA.affectedDrives[0]!.driveCode).toBe('DRV-RS-ACTIVE');

    // Tampered token & digest rejected with ZERO partial mutations
    const badTok = await app.inject({
      method: 'POST',
      url: `/api/admin/register-sync/batches/${pA.batch.id}/confirm`,
      headers: { cookie: admin.cookie, [CSRF_HEADER_NAME]: admin.csrf, origin: WEB_ORIGIN },
      payload: { seasonId, expectedBaseRevision: pA.batch.expectedBaseRevision, previewToken: 'x'.repeat(32), fileSha256: pA.batch.fileSha256, confirmReviewed: true },
    });
    expect(badTok.statusCode).toBe(403);
    const badHash = await app.inject({
      method: 'POST',
      url: `/api/admin/register-sync/batches/${pA.batch.id}/confirm`,
      headers: { cookie: admin.cookie, [CSRF_HEADER_NAME]: admin.csrf, origin: WEB_ORIGIN },
      payload: { seasonId, expectedBaseRevision: pA.batch.expectedBaseRevision, previewToken: pA.batch.previewToken, fileSha256: '0'.repeat(64), confirmReviewed: true },
    });
    expect(badHash.statusCode).toBe(409);

    // Concurrent confirmation of two competing batches -> strictly [200, 409]!
    const [rA, rB] = await Promise.all([
      app.inject({ method: 'POST', url: `/api/admin/register-sync/batches/${pA.batch.id}/confirm`, headers: { cookie: admin.cookie, [CSRF_HEADER_NAME]: admin.csrf, origin: WEB_ORIGIN }, payload: { seasonId, expectedBaseRevision: pA.batch.expectedBaseRevision, previewToken: pA.batch.previewToken, fileSha256: pA.batch.fileSha256, confirmReviewed: true } }),
      app.inject({ method: 'POST', url: `/api/admin/register-sync/batches/${pB.batch.id}/confirm`, headers: { cookie: admin.cookie, [CSRF_HEADER_NAME]: admin.csrf, origin: WEB_ORIGIN }, payload: { seasonId, expectedBaseRevision: pB.batch.expectedBaseRevision, previewToken: pB.batch.previewToken, fileSha256: pB.batch.fileSha256, confirmReviewed: true } }),
    ]);
    expect([rA.statusCode, rB.statusCode].sort()).toEqual([200, 409]);

    const winner = rA.statusCode === 200 ? pA : pB;
    // Idempotent replay succeeds cleanly without double-incrementing register_revision!
    const replay = await app.inject({
      method: 'POST',
      url: `/api/admin/register-sync/batches/${winner.batch.id}/confirm`,
      headers: { cookie: admin.cookie, [CSRF_HEADER_NAME]: admin.csrf, origin: WEB_ORIGIN },
      payload: { seasonId, expectedBaseRevision: winner.batch.expectedBaseRevision, previewToken: winner.batch.previewToken, fileSha256: winner.batch.fileSha256, confirmReviewed: true },
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json<{ idempotentReplay: boolean }>().idempotentReplay).toBe(true);

    // Verify S01: blank 10th/12th KEPT, earlier Sem 5 appended with isLatest=false, Sem 6 remains isLatest=true!
    const [s1Prof] = await migDb.db.select().from(studentProfiles).where(eq(studentProfiles.seasonMembershipId, s1MemId));
    expect(s1Prof!.registerRevision).toBe(2);
    expect(Number(s1Prof!.tenthScore).toFixed(2)).toBe('91.00');
    expect(s1Prof!.tenthBoard).toBe('CBSE');
    expect(Number(s1Prof!.twelfthScore).toFixed(2)).toBe('89.50');
    expect(s1Prof!.hasActiveBacklog).toBe(false);

    const s1Sems = await migDb.db.select().from(academicSemesterRecords).where(eq(academicSemesterRecords.seasonMembershipId, s1MemId));
    expect(s1Sems).toHaveLength(3); // original sem 5, sem 6 + new sem 5 rev 2!
    const latestSem = s1Sems.find((s) => s.isLatest);
    expect(latestSem!.semesterNumber).toBe(6);
    expect(Number(latestSem!.cgpaValue).toFixed(2)).toBe('8.10');

    // Immutable snapshots, application version, resume version, verified offer, and PlaceD snapshot untouched!
    const [s1Mem] = await migDb.db.select().from(seasonMemberships).where(eq(seasonMemberships.id, s1MemId));
    expect(s1Mem!.programmeBranch).toBe('CSE-AI');
    expect((s1Mem!.registrationReceiptSnapshot as Record<string, unknown>).programmeBranch).toBe('CSE');
    const [s1Offer] = await migDb.db.select().from(verifiedOffers).where(eq(verifiedOffers.seasonMembershipId, s1MemId));
    expect(s1Offer!.offerCode).toBe('OFF-RS-S1');
    const [ps] = await migDb.db.select().from(placedDerivedSnapshots).where(eq(placedDerivedSnapshots.id, placedSnapId));
    expect(ps!.legacyMinEligibleCtcRaw).toBe('150');
    const [appVer] = await migDb.db.select().from(applicationVersions).where(eq(applicationVersions.driveRoleId, roleId));
    expect(appVer!.snapshotBranch).toBe('CSE');
    expect(Number(appVer!.snapshotCgpaLatest).toFixed(2)).toBe('8.10');
    expect(appVer!.submittedResumeUrl).toBe('https://demo.invalid/resumes/rs-v1.pdf');
    const [resVer] = await migDb.db.select().from(resumeLinkVersions).where(eq(resumeLinkVersions.seasonMembershipId, s1MemId));
    expect(resVer!.resumeUrl).toBe('https://demo.invalid/resumes/rs-v1.pdf');

    // Omitted student untouched!
    const [omitProf] = await migDb.db.select().from(studentProfiles).where(eq(studentProfiles.seasonMembershipId, omittedMemId));
    expect(omitProf!.registerRevision).toBe(1);
    expect(Number(omitProf!.tenthScore).toFixed(2)).toBe('85.00');

    // Active roster entry flagged staleSyncPending=true WITHOUT rejecting student or sending emails!
    const [re] = await migDb.db.select().from(rosterEntries).where(and(eq(rosterEntries.driveRoleId, roleId), eq(rosterEntries.seasonMembershipId, s1MemId)));
    expect(re!.status).toBe('ELIGIBLE_APPROVED');
    expect(re!.staleSyncPending).toBe(true);
    const revEvs = await migDb.db.select().from(eligibilityReviewEvents).where(and(eq(eligibilityReviewEvents.driveRoleId, roleId), eq(eligibilityReviewEvents.seasonMembershipId, s1MemId)));
    expect(revEvs.some((ev) => ev.action === 'MARKED_STALE_ACADEMIC_SYNC')).toBe(true);
    const batches = await migDb.db.select().from(notificationBatches).where(eq(notificationBatches.driveRoleId, roleId));
    expect(batches).toHaveLength(0);
    const notices = await migDb.db.select().from(logicalNotifications).where(sql`${logicalNotifications.idempotencyKey} ILIKE '%RS%'`);
    expect(notices).toHaveLength(0);
    // A13: Assert zero NEW pg-boss jobs created by bulk academic sync (immune to retained completed jobs)
    const afterJobsRes = await migDb.db.execute<{ id: string }>(sql`SELECT id::text AS id FROM pgboss.job`);
    const newJobIds = afterJobsRes.rows.map((r) => r.id).filter((id) => !beforeJobIds.has(id));
    expect(newJobIds).toHaveLength(0);

    // Leading-zero student updated cleanly
    const [s4Prof] = await migDb.db.select().from(studentProfiles).where(eq(studentProfiles.seasonMembershipId, s4MemId));
    expect(Number(s4Prof!.tenthScore).toFixed(2)).toBe('94.20');
    expect(s4Prof!.tenthScoreScale).toBe('PERCENTAGE');

    // Confirm register_sync_entries is append-only (trigger blocks UPDATE!)
    await expect(
      migDb.db.update(registerSyncEntries).set({ message: 'tampered' }).where(eq(registerSyncEntries.batchId, winner.batch.id)),
    ).rejects.toThrow();

    // Workspace lists batches cleanly
    const ws = (await app.inject({ method: 'GET', url: `/api/admin/register-sync?seasonId=${seasonId}`, headers: { cookie: admin.cookie } })).json<RegisterSyncWorkspaceView>();
    expect(ws.batches.length).toBeGreaterThanOrEqual(2);
    expect(ws.batches.some((b) => b.status === 'CONFIRMED')).toBe(true);
    const _unused = [registerSyncBatches, s3MemId];
    void _unused;
  });

  it('stages and confirms a 500-student cohort update inside bounded time with pagination and sorting', async () => {
    const admin = await loginAs('USR-ADM01', 'ADMIN');
    const [perfSeason] = await migDb.db.insert(placementSeasons).values({
      code: '2027-28-RSP', name: 'T52b Perf Season', status: 'OPEN', startsAt: new Date('2027-07-01T00:00:00Z'), endsAt: new Date('2028-06-30T23:59:59Z'),
    }).returning();
    const uRows = await migDb.db.insert(users).values(
      Array.from({ length: 500 }, (_, i) => ({
        canonicalCode: `USR-RSP-${String(i + 1).padStart(4, '0')}`,
        fullName: `Perf RS ${String(i + 1).padStart(4, '0')}`,
        institutionalEmail: `rsp-${String(i + 1).padStart(4, '0')}@demo.invalid`,
        isSyntheticDemo: true,
        status: 'ACTIVE' as const,
      })),
    ).returning({ id: users.id });
    const mRows = await migDb.db.insert(seasonMemberships).values(
      uRows.map((u, i) => ({
        seasonId: perfSeason!.id,
        userId: u.id,
        rollNumber: `27RSP${String(i + 1).padStart(4, '0')}`,
        programmeType: 'B_TECH' as const,
        programmeBranch: i % 2 === 0 ? 'CSE' : 'ECE',
        registrationStatus: 'VERIFIED_ACTIVE' as const,
        registeredAt: new Date(),
      })),
    ).returning({ id: seasonMemberships.id });
    await migDb.db.insert(studentProfiles).values(mRows.map((m) => ({ seasonMembershipId: m.id, registerRevision: 0 })));

    const rows: Array<Array<{ v: string }>> = [hdr(['Roll Number', '10th Score', '10th Score Scale'])];
    for (let i = 1; i <= 500; i += 1) {
      rows.push([{ v: `27RSP${String(i).padStart(4, '0')}` }, { v: '88.50' }, { v: 'PERCENTAGE' }]);
    }
    const buf = buildXlsx(rows);
    const t0 = performance.now();
    const stagedRes = await stage(admin, { seasonId: perfSeason!.id, originalFilename: 'perf-500-rs.xlsx', sourceRevision: 'RSP-1' }, buf);
    expect(stagedRes.statusCode).toBe(200);
    const sp = stagedRes.json<RegisterSyncPreviewView>();
    expect(sp.batch.counts.changedStudents).toBe(500);

    const confirmRes = await app.inject({
      method: 'POST',
      url: `/api/admin/register-sync/batches/${sp.batch.id}/confirm`,
      headers: { cookie: admin.cookie, [CSRF_HEADER_NAME]: admin.csrf, origin: WEB_ORIGIN },
      payload: { seasonId: perfSeason!.id, expectedBaseRevision: 0, previewToken: sp.batch.previewToken, fileSha256: sp.batch.fileSha256, confirmReviewed: true },
    });
    const elapsedMs = Math.round(performance.now() - t0);
    expect(confirmRes.statusCode).toBe(200);

    const pageRes = (await app.inject({
      method: 'GET',
      url: `/api/admin/register-sync/batches/${sp.batch.id}/preview?page=2&pageSize=10&sortBy=rollNumber&sortDir=desc`,
      headers: { cookie: admin.cookie },
    })).json<RegisterSyncPreviewView>();
    expect(pageRes.totalMatchingEntries).toBe(500);
    expect(pageRes.entries).toHaveLength(10);
    expect(pageRes.entries[0]!.normalizedRollNumber).toBe('27RSP0490');
    process.stdout.write(`[register-sync-http] 500-row stage+confirm completed in ${elapsedMs}ms\n`);
    expect(elapsedMs).toBeLessThan(15_000);
  });
});
