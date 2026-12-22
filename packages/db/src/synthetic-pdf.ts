import crypto from 'node:crypto';

function escapePdfText(text: string): string {
  return text.replace(/[^\x20-\x7E]/g, ' ').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Generates a genuine, standards-compliant PDF 1.4 buffer containing readable
 * Helvetica text lines with accurate byte-offset xref table. Used strictly for
 * synthetic demo fixtures and automated tests (zero external dependencies).
 */
export function buildSyntheticPdfBuffer(title: string, lines: readonly string[]): {
  buffer: Buffer;
  sha256Hex: string;
  byteSize: number;
} {
  const safeTitle = escapePdfText(title);
  const contentOps: string[] = [
    'BT',
    '/F1 16 Tf',
    '54 748 Td',
    `(${safeTitle}) Tj`,
    '/F1 10 Tf',
    '0 -24 Td',
    '(NIT Delhi Placement Portal - Synthetic Demonstration Document) Tj',
    '0 -18 Td',
  ];
  for (const line of lines) {
    contentOps.push(`(${escapePdfText(line)}) Tj`);
    contentOps.push('0 -16 Td');
  }
  contentOps.push('ET');
  const streamText = `${contentOps.join('\n')}\n`;

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamText, 'latin1')} >>\nstream\n${streamText}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  const header = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
  let body = '';
  const offsets: number[] = [0];
  let cursor = Buffer.byteLength(header, 'latin1');
  for (const obj of objects) {
    offsets.push(cursor);
    body += obj;
    cursor += Buffer.byteLength(obj, 'latin1');
  }

  const xrefOffset = cursor;
  let xref = `xref\n0 ${objects.length + 1}\n`;
  xref += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  const buffer = Buffer.from(header + body + xref + trailer, 'latin1');
  return {
    buffer,
    sha256Hex: crypto.createHash('sha256').update(buffer).digest('hex'),
    byteSize: buffer.length,
  };
}
