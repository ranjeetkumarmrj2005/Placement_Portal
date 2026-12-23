import zlib from 'node:zlib';
import { DEFAULT_EXCEL_UPLOAD_LIMITS, neutralizeSpreadsheetText } from '@placemd/contracts';
import { describe, expect, it } from 'vitest';
import { sanitizeXlsxFilename } from './excel-limits.js';
import {
  buildEligibilityTemplateXlsx,
  buildValidationReportXlsx,
} from './excel-writer.js';
import {
  parseEligibilityWorkbookDirect,
  parseEligibilityWorkbookIsolated,
} from './ooxml-parser.js';
import { ExcelSecurityError, extractSafeOoxmlEntries } from './zip-preflight.js';

interface ZipFileSpec {
  name: string;
  content: Buffer;
  compression?: 0 | 8;
  gpFlag?: number;
  spoofUncompressedSize?: number;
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

function buildMinimalZip(files: ZipFileSpec[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const method = f.compression ?? 8;
    const comp = method === 8 ? zlib.deflateRawSync(f.content) : f.content;
    const crc = crc32(f.content);
    const gpFlag = f.gpFlag ?? 0;
    const declaredUncomp = f.spoofUncompressedSize ?? f.content.length;

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(gpFlag, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt16LE(0, 10);
    lfh.writeUInt16LE(0, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(comp.length, 18);
    lfh.writeUInt32LE(declaredUncomp, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    localParts.push(lfh, nameBuf, comp);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(gpFlag, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(comp.length, 20);
    cdh.writeUInt32LE(declaredUncomp, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);
    centralParts.push(cdh, nameBuf);

    offset += lfh.length + nameBuf.length + comp.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function minimalOoxmlFiles(sheetXml: string, extra: ZipFileSpec[] = []): ZipFileSpec[] {
  return [
    {
      name: '[Content_Types].xml',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?>` +
          `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
          `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
          `<Default Extension="xml" ContentType="application/xml"/>` +
          `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
          `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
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
          `<sheets><sheet name="ELIGIBLE_ROSTER" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      content: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
          `</Relationships>`,
      ),
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      content: Buffer.from(sheetXml),
    },
    ...extra,
  ];
}

function sheetWithRows(rowsXml: string): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetData>${rowsXml}</sheetData></worksheet>`
  );
}

describe('Excel security pre-flight, OOXML formula detection & template round-trip', () => {
  it('round-trips generated template preserving leading zeros and _HANDOFF_META', async () => {
    const buf = await buildEligibilityTemplateXlsx({
      seasonCode: '2026-27',
      driveCode: 'DRV-TEST-01',
      companyName: 'Kestrel Robotics',
      roleCode: 'ROLE-TEST-01',
      roleTitle: 'Systems Engineer',
      sampleStudents: [
        { rollNumber: '00123', fullName: 'Aarav Zero', branch: 'CSE' },
        { rollNumber: '26DEMO002', fullName: 'Meera Test', branch: 'ECE' },
      ],
    });

    const parsed = await parseEligibilityWorkbookDirect(buf, DEFAULT_EXCEL_UPLOAD_LIMITS);
    expect(parsed.selectedSheetName).toBe('ELIGIBLE_ROSTER');
    expect(parsed.meta.season_id).toBe('2026-27');
    expect(parsed.meta.drive_id).toBe('DRV-TEST-01');
    expect(parsed.meta.drive_role_id).toBe('ROLE-TEST-01');
    expect(parsed.dataRows).toHaveLength(2);
    expect(parsed.dataRows[0]!.cells.get(parsed.columnMap.rollNumber)).toMatchObject({
      kind: 'string',
      rawValue: '00123',
      isFormula: false,
    });
  });

  it('detects <f> formula cells even when cached <v> value is a valid string', async () => {
    const buf = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="B1" t="inlineStr"><is><t>Eligibility Verdict</t></is></c></row>` +
            `<row r="2"><c r="A2" t="str"><f>CONCAT("26DEMO","001")</f><v>26DEMO001</v></c><c r="B2" t="inlineStr"><is><t>ELIGIBLE</t></is></c></row>`,
        ),
      ),
    );
    const parsed = await parseEligibilityWorkbookDirect(buf, DEFAULT_EXCEL_UPLOAD_LIMITS);
    const cell = parsed.dataRows[0]!.cells.get(parsed.columnMap.rollNumber)!;
    expect(cell.isFormula).toBe(true);
    expect(cell.formulaText).toContain('CONCAT');
  });

  it('preserves numeric and scientific roll numbers as kind=number so API rejects them', async () => {
    const buf = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c></row>` +
            `<row r="2"><c r="A2"><v>2.60E+07</v></c></row>` +
            `<row r="3"><c r="A3" t="n"><v>123</v></c></row>`,
        ),
      ),
    );
    const parsed = await parseEligibilityWorkbookDirect(buf, DEFAULT_EXCEL_UPLOAD_LIMITS);
    expect(parsed.dataRows[0]!.cells.get(0)?.kind).toBe('number');
    expect(parsed.dataRows[1]!.cells.get(0)?.kind).toBe('number');
  });

  it('rejects non-ZIP payloads (.csv, .xls, plain text, empty)', async () => {
    await expect(
      extractSafeOoxmlEntries(Buffer.from('Roll Number\n26DEMO001'), DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'INVALID_FILE_FORMAT' });
    await expect(
      extractSafeOoxmlEntries(Buffer.alloc(0), DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'EXCEL_EMPTY' });
    expect(() => sanitizeXlsxFilename('macro.xlsm')).toThrow();
    expect(() => sanitizeXlsxFilename('legacy.xls')).toThrow();
    expect(() => sanitizeXlsxFilename('roster.csv')).toThrow();
    expect(() => sanitizeXlsxFilename('bad\r\nname.xlsx')).toThrow();
  });

  it('rejects oversized uploads, >200 ZIP entries, encrypted entries, macros, path traversal, external rels, and XXE', async () => {
    // 1. >5 MiB
    const tooBig = Buffer.alloc(DEFAULT_EXCEL_UPLOAD_LIMITS.maxFileBytes + 1, 0x50);
    await expect(extractSafeOoxmlEntries(tooBig, DEFAULT_EXCEL_UPLOAD_LIMITS)).rejects.toMatchObject({
      code: 'EXCEL_FILE_TOO_LARGE',
      status: 413,
    });

    // 2. >200 entries
    const manyEntries: ZipFileSpec[] = minimalOoxmlFiles(
      sheetWithRows(`<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c></row>`),
    );
    for (let i = 0; i < 205; i += 1) {
      manyEntries.push({ name: `xl/pad_${i}.txt`, content: Buffer.from('x') });
    }
    await expect(
      extractSafeOoxmlEntries(buildMinimalZip(manyEntries), DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'EXCEL_TOO_MANY_ENTRIES' });

    // 3. Encrypted flag bit 0
    const enc = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(`<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c></row>`),
      ).map((f, idx) => (idx === 0 ? { ...f, gpFlag: 0x01 } : f)),
    );
    await expect(extractSafeOoxmlEntries(enc, DEFAULT_EXCEL_UPLOAD_LIMITS)).rejects.toMatchObject({
      code: 'EXCEL_ENCRYPTED_NOT_ALLOWED',
    });

    // 4. Macro vbaProject.bin
    const macro = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(`<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c></row>`),
        [{ name: 'xl/vbaProject.bin', content: Buffer.from('macro') }],
      ),
    );
    await expect(extractSafeOoxmlEntries(macro, DEFAULT_EXCEL_UPLOAD_LIMITS)).rejects.toMatchObject({
      code: 'EXCEL_MACROS_OR_EMBEDS_FORBIDDEN',
    });

    // 5. Path traversal
    const trav = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(`<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c></row>`),
        [{ name: '../evil.xml', content: Buffer.from('<x/>') }],
      ),
    );
    await expect(
      extractSafeOoxmlEntries(trav, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toBeInstanceOf(ExcelSecurityError);

    // 6. External relationships
    const extFiles = minimalOoxmlFiles(
      sheetWithRows(`<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c></row>`),
    ).map((f) =>
      f.name === 'xl/_rels/workbook.xml.rels'
        ? {
            ...f,
            content: Buffer.from(
              `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
                `<Relationship Id="rId1" Type="external" Target="https://evil.invalid/x.xlsx" TargetMode="External"/>` +
                `</Relationships>`,
            ),
          }
        : f,
    );
    await expect(
      extractSafeOoxmlEntries(buildMinimalZip(extFiles), DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'EXCEL_EXTERNAL_LINKS_FORBIDDEN' });

    // 7. XXE / DTD entity declaration
    const xxe = buildMinimalZip(
      minimalOoxmlFiles(
        `<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe "boom">]><worksheet/>`,
      ),
    );
    await expect(extractSafeOoxmlEntries(xxe, DEFAULT_EXCEL_UPLOAD_LIMITS)).rejects.toMatchObject({
      code: 'EXCEL_UNSAFE_XML',
    });
  });

  it('defeats both declared and spoofed central-directory zip bombs via streamed byte counting', async () => {
    const bombContent = Buffer.alloc(1_000_000, 'A'); // compresses > 100:1!
    const declaredBomb = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(`<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c></row>`),
        [{ name: 'xl/bomb.xml', content: bombContent }],
      ),
    );
    await expect(
      extractSafeOoxmlEntries(declaredBomb, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toBeInstanceOf(ExcelSecurityError);

    // Spoof header uncompressedSize=10 while actual inflated stream is 1,000,000 bytes!
    const spoofedBomb = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(`<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c></row>`),
        [{ name: 'xl/bomb.xml', content: bombContent, spoofUncompressedSize: 10 }],
      ),
    );
    await expect(
      extractSafeOoxmlEntries(spoofedBomb, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toBeInstanceOf(ExcelSecurityError);
  });

  it('neutralizes formula prefixes in generated validation report .xlsx', async () => {
    expect(neutralizeSpreadsheetText('=cmd|\'/C calc\'!A0')).toBe("'=cmd|'/C calc'!A0");
    expect(neutralizeSpreadsheetText('+1+2')).toBe("'+1+2");
    expect(neutralizeSpreadsheetText('-1+2')).toBe("'-1+2");
    expect(neutralizeSpreadsheetText('@SUM(A1)')).toBe("'@SUM(A1)");

    const reportBuf = await buildValidationReportXlsx({
      handoffRunCode: 'HR-2026-27-TEST',
      roleTitle: 'Systems Engineer',
      sourceRevision: 'Rev1',
      entries: [
        {
          id: 'e1',
          rowNumber: 2,
          rawRollNumber: '=HYPERLINK("https://evil.invalid")',
          normalizedRollNumber: '',
          uploadedFullName: '+Attack Name',
          uploadedBranch: 'CSE',
          matchedFullName: null,
          matchedBranch: null,
          verdict: 'NEEDS_REVIEW',
          validationOutcome: 'MALFORMED_IDENTIFIER',
          severity: 'BLOCKING_ERROR',
          isBlocking: true,
          reasonCodes: ['FORMULA_PREFIX_NOT_ALLOWED'],
          message: 'Roll Number starts with a formula-like prefix.',
          diffBucket: 'ERROR',
        },
      ],
    });
    const entries = await extractSafeOoxmlEntries(reportBuf, DEFAULT_EXCEL_UPLOAD_LIMITS);
    expect(entries.get('xl/workbook.xml')!.toString('utf8')).toContain('VALIDATION_REPORT');
    const sheetXml = entries.get('xl/worksheets/sheet1.xml')!.toString('utf8');
    const sharedXml = entries.get('xl/sharedStrings.xml')!.toString('utf8');
    expect(sheetXml).not.toContain('<f>');
    expect(sharedXml).toContain("'=HYPERLINK");
    expect(sharedXml).toContain("'+Attack Name");
  });

  it('parses a 2,000-row cohort workbook inside the isolated worker thread quickly', async () => {
    const rows: string[] = [
      `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="B1" t="inlineStr"><is><t>Full Name</t></is></c><c r="C1" t="inlineStr"><is><t>Branch</t></is></c><c r="D1" t="inlineStr"><is><t>Eligibility Verdict</t></is></c></row>`,
    ];
    for (let i = 1; i <= 2000; i += 1) {
      const roll = `26PERF${String(i).padStart(4, '0')}`;
      rows.push(
        `<row r="${i + 1}"><c r="A${i + 1}" t="inlineStr"><is><t>${roll}</t></is></c><c r="B${i + 1}" t="inlineStr"><is><t>Student ${i}</t></is></c><c r="C${i + 1}" t="inlineStr"><is><t>CSE</t></is></c><c r="D${i + 1}" t="inlineStr"><is><t>ELIGIBLE</t></is></c></row>`,
      );
    }
    const buf = buildMinimalZip(minimalOoxmlFiles(sheetWithRows(rows.join(''))));
    const t0 = performance.now();
    const parsed = await parseEligibilityWorkbookIsolated(buf, DEFAULT_EXCEL_UPLOAD_LIMITS);
    const elapsedMs = Math.round(performance.now() - t0);
    expect(parsed.dataRows).toHaveLength(2000);
    expect(parsed.dataRows[1999]!.cells.get(0)?.rawValue).toBe('26PERF2000');
    expect(elapsedMs).toBeLessThan(10_000);
    process.stdout.write(`[excel-security] 2,000-row worker parse completed in ${elapsedMs}ms\n`);
  });

  it('rejects duplicate, aliased, formula, unsupported, and unheadered columns in both parsers (A01)', async () => {
    const { parseAcademicRegisterWorkbookDirect } = await import('./ooxml-parser.js');
    // Eligibility: Verdict + Eligibility Verdict (both orders)
    for (const [h1, h2] of [
      ['Verdict', 'Eligibility Verdict'],
      ['Eligibility Verdict', 'Verdict'],
      ['Roll Number', 'Roll No'],
    ]) {
      const buf = buildMinimalZip(
        minimalOoxmlFiles(
          sheetWithRows(
            `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="B1" t="inlineStr"><is><t>${h1}</t></is></c><c r="C1" t="inlineStr"><is><t>${h2}</t></is></c></row>` +
              `<row r="2"><c r="A2" t="inlineStr"><is><t>26DEMO001</t></is></c><c r="B2" t="inlineStr"><is><t>ELIGIBLE</t></is></c><c r="C2" t="inlineStr"><is><t>INELIGIBLE</t></is></c></row>`,
          ),
        ),
      );
      await expect(parseEligibilityWorkbookDirect(buf, DEFAULT_EXCEL_UPLOAD_LIMITS)).rejects.toMatchObject({
        code: 'EXCEL_DUPLICATE_HEADER',
      });
    }

    // Register Sync: Active Backlog alias collision
    const rsDup = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="B1" t="inlineStr"><is><t>Backlog</t></is></c><c r="C1" t="inlineStr"><is><t>Active Backlog</t></is></c></row>` +
            `<row r="2"><c r="A2" t="inlineStr"><is><t>26DEMO001</t></is></c><c r="B2" t="inlineStr"><is><t>No</t></is></c><c r="C2" t="inlineStr"><is><t>Yes</t></is></c></row>`,
        ),
      ),
    );
    await expect(parseAcademicRegisterWorkbookDirect(rsDup, DEFAULT_EXCEL_UPLOAD_LIMITS)).rejects.toMatchObject({
      code: 'EXCEL_DUPLICATE_HEADER',
    });

    // Eligibility: unsupported column header & formula header
    const unsupported = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="B1" t="inlineStr"><is><t>Verdict2</t></is></c></row>` +
            `<row r="2"><c r="A2" t="inlineStr"><is><t>26DEMO001</t></is></c><c r="B2" t="inlineStr"><is><t>INELIGIBLE</t></is></c></row>`,
        ),
      ),
    );
    await expect(parseEligibilityWorkbookDirect(unsupported, DEFAULT_EXCEL_UPLOAD_LIMITS)).rejects.toMatchObject({
      code: 'EXCEL_UNSUPPORTED_HEADER',
    });

    const formulaHdr = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="B1" t="str"><f>"Verdict"</f><v>Verdict</v></c></row>` +
            `<row r="2"><c r="A2" t="inlineStr"><is><t>26DEMO001</t></is></c><c r="B2" t="inlineStr"><is><t>INELIGIBLE</t></is></c></row>`,
        ),
      ),
    );
    await expect(parseEligibilityWorkbookDirect(formulaHdr, DEFAULT_EXCEL_UPLOAD_LIMITS)).rejects.toMatchObject({
      code: 'EXCEL_HEADER_FORMULA_FORBIDDEN',
    });
  });

  it('parses sparse columns 129 and 130 faithfully without dropping verdicts and rejects widths beyond limit (A14)', async () => {
    const colLetters = (idx0: number) => {
      let n = idx0 + 1;
      let out = '';
      while (n > 0) {
        out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
        n = Math.floor((n - 1) / 26);
      }
      return out;
    };
    for (const col1Based of [129, 130]) {
      const ref = colLetters(col1Based - 1);
      const buf = buildMinimalZip(
        minimalOoxmlFiles(
          sheetWithRows(
            `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="${ref}1" t="inlineStr"><is><t>Verdict</t></is></c></row>` +
              `<row r="2"><c r="A2" t="inlineStr"><is><t>26DEMO009</t></is></c><c r="${ref}2" t="inlineStr"><is><t>INELIGIBLE</t></is></c></row>`,
          ),
        ),
      );
      const parsed = await parseEligibilityWorkbookDirect(buf, DEFAULT_EXCEL_UPLOAD_LIMITS);
      expect(parsed.columnMap.verdict).toBe(col1Based - 1);
      expect(parsed.dataRows[0]!.cells.get(col1Based - 1)?.rawValue).toBe('INELIGIBLE');

      // When maxColumns is tighter (e.g. 128), fail closed with explicit error — NEVER silently drop!
      await expect(
        parseEligibilityWorkbookDirect(buf, { ...DEFAULT_EXCEL_UPLOAD_LIMITS, maxColumns: 128 }),
      ).rejects.toMatchObject({ code: 'EXCEL_COLUMN_LIMIT_EXCEEDED' });
    }

    // Boundary width check: col 256 (IV) succeeds, col 257 (IW) fails closed.
    const col256Ref = colLetters(255);
    const buf256 = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="${col256Ref}1" t="inlineStr"><is><t>Verdict</t></is></c></row>` +
            `<row r="2"><c r="A2" t="inlineStr"><is><t>26DEMO009</t></is></c><c r="${col256Ref}2" t="inlineStr"><is><t>INELIGIBLE</t></is></c></row>`,
        ),
      ),
    );
    const parsed256 = await parseEligibilityWorkbookDirect(buf256, DEFAULT_EXCEL_UPLOAD_LIMITS);
    expect(parsed256.columnMap.verdict).toBe(255);
    expect(parsed256.dataRows[0]!.cells.get(255)?.rawValue).toBe('INELIGIBLE');

    const col257Ref = colLetters(256);
    const buf257 = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="${col257Ref}1" t="inlineStr"><is><t>Verdict</t></is></c></row>` +
            `<row r="2"><c r="A2" t="inlineStr"><is><t>26DEMO009</t></is></c><c r="${col257Ref}2" t="inlineStr"><is><t>INELIGIBLE</t></is></c></row>`,
        ),
      ),
    );
    await expect(
      parseEligibilityWorkbookDirect(buf257, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'EXCEL_COLUMN_LIMIT_EXCEEDED' });

    // Self-closing empty row before header must not swallow or mislabel the following header/data rows.
    const selfClosingBuf = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(
          `<row r="1" ht="15"/>` +
            `<row r="2"><c r="A2" t="inlineStr"><is><t>Roll Number</t></is></c><c r="B2" t="inlineStr"><is><t>Verdict</t></is></c></row>` +
            `<row r="3"><c r="A3" t="inlineStr"><is><t>26DEMO009</t></is></c><c r="B3" t="inlineStr"><is><t>INELIGIBLE</t></is></c></row>`,
        ),
      ),
    );
    const selfClosingParsed = await parseEligibilityWorkbookDirect(
      selfClosingBuf,
      DEFAULT_EXCEL_UPLOAD_LIMITS,
    );
    expect(selfClosingParsed.headerRowNumber).toBe(2);
    expect(selfClosingParsed.dataRows).toHaveLength(1);
    expect(selfClosingParsed.dataRows[0]!.excelRowNumber).toBe(3);
    expect(selfClosingParsed.dataRows[0]!.cells.get(1)?.rawValue).toBe('INELIGIBLE');
  });

  it('rejects duplicate cell refs, numeric/identical dup headers, unheadered cols, and register-sync header hazards (A01, A14)', async () => {
    const { parseAcademicRegisterWorkbookDirect } = await import('./ooxml-parser.js');

    // Identical duplicate headers
    for (const [h1, h2, h3] of [
      ['Verdict', 'Verdict', 'Roll Number'],
      ['Roll Number', 'Roll Number', 'Verdict'],
    ]) {
      const buf = buildMinimalZip(
        minimalOoxmlFiles(
          sheetWithRows(
            `<row r="1"><c r="A1" t="inlineStr"><is><t>${h1}</t></is></c><c r="B1" t="inlineStr"><is><t>${h2}</t></is></c><c r="C1" t="inlineStr"><is><t>${h3}</t></is></c></row>` +
              `<row r="2"><c r="A2" t="inlineStr"><is><t>INELIGIBLE</t></is></c><c r="B2" t="inlineStr"><is><t>ELIGIBLE</t></is></c><c r="C2" t="inlineStr"><is><t>26DEMO001</t></is></c></row>`,
          ),
        ),
      );
      await expect(
        parseEligibilityWorkbookDirect(buf, DEFAULT_EXCEL_UPLOAD_LIMITS),
      ).rejects.toMatchObject({ code: 'EXCEL_DUPLICATE_HEADER' });
    }

    // Numeric header cell
    const numHdr = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="B1" t="n"><v>123</v></c></row>` +
            `<row r="2"><c r="A2" t="inlineStr"><is><t>26DEMO001</t></is></c><c r="B2" t="inlineStr"><is><t>INELIGIBLE</t></is></c></row>`,
        ),
      ),
    );
    await expect(
      parseEligibilityWorkbookDirect(numHdr, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'EXCEL_INVALID_HEADER_TYPE' });

    // Unheadered populated data column in both parsers
    const unheadered = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="B1" t="inlineStr"><is><t>Verdict</t></is></c></row>` +
            `<row r="2"><c r="A2" t="inlineStr"><is><t>26DEMO001</t></is></c><c r="B2" t="inlineStr"><is><t>ELIGIBLE</t></is></c><c r="C2" t="inlineStr"><is><t>INELIGIBLE</t></is></c></row>`,
        ),
      ),
    );
    await expect(
      parseEligibilityWorkbookDirect(unheadered, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'EXCEL_UNHEADERED_COLUMN' });

    const rsUnheadered = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="B1" t="inlineStr"><is><t>Active Backlog</t></is></c></row>` +
            `<row r="2"><c r="A2" t="inlineStr"><is><t>26DEMO001</t></is></c><c r="B2" t="inlineStr"><is><t>No</t></is></c><c r="C2" t="inlineStr"><is><t>Yes</t></is></c></row>`,
        ),
      ),
    );
    await expect(
      parseAcademicRegisterWorkbookDirect(rsUnheadered, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'EXCEL_UNHEADERED_COLUMN' });

    // Register Sync alias collision (Prior B.Tech CGPA vs UG CGPA) & formula/numeric header
    const rsAliasDup = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="B1" t="inlineStr"><is><t>Prior B.Tech CGPA</t></is></c><c r="C1" t="inlineStr"><is><t>UG CGPA</t></is></c></row>` +
            `<row r="2"><c r="A2" t="inlineStr"><is><t>26DEMO001</t></is></c><c r="B2" t="inlineStr"><is><t>8.10</t></is></c><c r="C2" t="inlineStr"><is><t>9.20</t></is></c></row>`,
        ),
      ),
    );
    await expect(
      parseAcademicRegisterWorkbookDirect(rsAliasDup, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'EXCEL_DUPLICATE_HEADER' });

    const rsFormulaHdr = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="B1" t="str"><f>"Active Backlog"</f><v>Active Backlog</v></c></row>` +
            `<row r="2"><c r="A2" t="inlineStr"><is><t>26DEMO001</t></is></c><c r="B2" t="inlineStr"><is><t>Yes</t></is></c></row>`,
        ),
      ),
    );
    await expect(
      parseAcademicRegisterWorkbookDirect(rsFormulaHdr, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'EXCEL_HEADER_FORMULA_FORBIDDEN' });

    const rsNumHdr = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="B1" t="n"><v>42</v></c></row>` +
            `<row r="2"><c r="A2" t="inlineStr"><is><t>26DEMO001</t></is></c><c r="B2" t="inlineStr"><is><t>Yes</t></is></c></row>`,
        ),
      ),
    );
    await expect(
      parseAcademicRegisterWorkbookDirect(rsNumHdr, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'EXCEL_INVALID_HEADER_TYPE' });

    // Duplicate <c r="B2"> cell inside the same row must NOT silently overwrite INELIGIBLE -> ELIGIBLE
    // (Layer 2 read-excel-file rejects out-of-place/duplicate cell refs in the data sheet before row mapping.)
    const dupCellRef = buildMinimalZip(
      minimalOoxmlFiles(
        sheetWithRows(
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="B1" t="inlineStr"><is><t>Verdict</t></is></c></row>` +
            `<row r="2"><c r="A2" t="inlineStr"><is><t>26DEMO009</t></is></c><c r="B2" t="inlineStr"><is><t>INELIGIBLE</t></is></c><c r="B2" t="inlineStr"><is><t>ELIGIBLE</t></is></c></row>`,
        ),
      ),
    );
    await expect(
      parseEligibilityWorkbookDirect(dupCellRef, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'INVALID_FILE_FORMAT' });
  });

  it('rejects duplicate _HANDOFF_META sheets, duplicate/conflicting import_mode keys, and formula metadata keys (A15)', async () => {
    const buildMetaZip = (
      metaRowsXml: string,
      opts?: { secondMetaSheet?: boolean },
    ): Buffer => {
      const files: ZipFileSpec[] = [
        {
          name: '[Content_Types].xml',
          content: Buffer.from(
            `<?xml version="1.0" encoding="UTF-8"?>` +
              `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
              `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
              `<Default Extension="xml" ContentType="application/xml"/>` +
              `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
              `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
              `<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
              (opts?.secondMetaSheet
                ? `<Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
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
              `<sheets><sheet name="ELIGIBLE_ROSTER" sheetId="1" r:id="rId1"/><sheet name="_HANDOFF_META" sheetId="2" r:id="rId2"/>` +
              (opts?.secondMetaSheet
                ? `<sheet name="_handoff_meta" sheetId="3" r:id="rId3"/>`
                : '') +
              `</sheets></workbook>`,
          ),
        },
        {
          name: 'xl/_rels/workbook.xml.rels',
          content: Buffer.from(
            `<?xml version="1.0" encoding="UTF-8"?>` +
              `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
              `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
              `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>` +
              (opts?.secondMetaSheet
                ? `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>`
                : '') +
              `</Relationships>`,
          ),
        },
        {
          name: 'xl/worksheets/sheet1.xml',
          content: Buffer.from(
            sheetWithRows(
              `<row r="1"><c r="A1" t="inlineStr"><is><t>Roll Number</t></is></c><c r="B1" t="inlineStr"><is><t>Verdict</t></is></c></row>` +
                `<row r="2"><c r="A2" t="inlineStr"><is><t>26DEMO001</t></is></c><c r="B2" t="inlineStr"><is><t>ELIGIBLE</t></is></c></row>`,
            ),
          ),
        },
        { name: 'xl/worksheets/sheet2.xml', content: Buffer.from(sheetWithRows(metaRowsXml)) },
      ];
      if (opts?.secondMetaSheet) {
        files.push({
          name: 'xl/worksheets/sheet3.xml',
          content: Buffer.from(
            sheetWithRows(
              `<row r="1"><c r="A1" t="inlineStr"><is><t>key</t></is></c><c r="B1" t="inlineStr"><is><t>value</t></is></c></row>` +
                `<row r="2"><c r="A2" t="inlineStr"><is><t>import_mode</t></is></c><c r="B2" t="inlineStr"><is><t>FULL_REPLACEMENT</t></is></c></row>`,
            ),
          ),
        });
      }
      return buildMinimalZip(files);
    };

    // Conflicting duplicate import_mode rows (INCREMENTAL then FULL_REPLACEMENT)
    const dupModeConflict = buildMetaZip(
      `<row r="1"><c r="A1" t="inlineStr"><is><t>key</t></is></c><c r="B1" t="inlineStr"><is><t>value</t></is></c></row>` +
        `<row r="2"><c r="A2" t="inlineStr"><is><t>import_mode</t></is></c><c r="B2" t="inlineStr"><is><t>INCREMENTAL</t></is></c></row>` +
        `<row r="3"><c r="A3" t="inlineStr"><is><t>IMPORT_MODE</t></is></c><c r="B3" t="inlineStr"><is><t>FULL_REPLACEMENT</t></is></c></row>`,
    );
    await expect(
      parseEligibilityWorkbookDirect(dupModeConflict, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'EXCEL_DUPLICATE_META_KEY' });

    // Duplicate import_mode row with blank second value (must NOT silently clear INCREMENTAL!)
    const dupModeBlank = buildMetaZip(
      `<row r="1"><c r="A1" t="inlineStr"><is><t>key</t></is></c><c r="B1" t="inlineStr"><is><t>value</t></is></c></row>` +
        `<row r="2"><c r="A2" t="inlineStr"><is><t>import_mode</t></is></c><c r="B2" t="inlineStr"><is><t>INCREMENTAL</t></is></c></row>` +
        `<row r="3"><c r="A3" t="inlineStr"><is><t>import_mode</t></is></c><c r="B3" t="inlineStr"><is><t></t></is></c></row>`,
    );
    await expect(
      parseEligibilityWorkbookDirect(dupModeBlank, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'EXCEL_DUPLICATE_META_KEY' });

    // Formula key inside _HANDOFF_META (must NOT silently skip import_mode=INCREMENTAL!)
    const formulaKey = buildMetaZip(
      `<row r="1"><c r="A1" t="inlineStr"><is><t>key</t></is></c><c r="B1" t="inlineStr"><is><t>value</t></is></c></row>` +
        `<row r="2"><c r="A2" t="str"><f>"import_mode"</f><v>import_mode</v></c><c r="B2" t="inlineStr"><is><t>INCREMENTAL</t></is></c></row>`,
    );
    await expect(
      parseEligibilityWorkbookDirect(formulaKey, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'EXCEL_META_FORMULA_FORBIDDEN' });

    // Duplicate _HANDOFF_META worksheets (case-insensitive)
    const dupMetaSheet = buildMetaZip(
      `<row r="1"><c r="A1" t="inlineStr"><is><t>key</t></is></c><c r="B1" t="inlineStr"><is><t>value</t></is></c></row>` +
        `<row r="2"><c r="A2" t="inlineStr"><is><t>import_mode</t></is></c><c r="B2" t="inlineStr"><is><t>INCREMENTAL</t></is></c></row>`,
      { secondMetaSheet: true },
    );
    await expect(
      parseEligibilityWorkbookDirect(dupMetaSheet, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'EXCEL_DUPLICATE_META_SHEET' });

    // Duplicate <c r="B2"> cell inside _HANDOFF_META (where readSheet is not run) hits raw XML guard directly
    const dupMetaCellRef = buildMetaZip(
      `<row r="1"><c r="A1" t="inlineStr"><is><t>key</t></is></c><c r="B1" t="inlineStr"><is><t>value</t></is></c></row>` +
        `<row r="2"><c r="A2" t="inlineStr"><is><t>import_mode</t></is></c><c r="B2" t="inlineStr"><is><t>INCREMENTAL</t></is></c><c r="B2" t="inlineStr"><is><t>FULL_REPLACEMENT</t></is></c></row>`,
    );
    await expect(
      parseEligibilityWorkbookDirect(dupMetaCellRef, DEFAULT_EXCEL_UPLOAD_LIMITS),
    ).rejects.toMatchObject({ code: 'EXCEL_DUPLICATE_CELL_REFERENCE' });
  });
});
