import { describe, expect, it } from 'vitest';
import {
  classifyResumeLink,
  findRestrictedResumeFields,
  UpdateResumeLinkRequestSchema,
} from './resumes.js';

describe('Task 4.4 resume link contracts & classification', () => {
  it('classifies Drive file, Docs, Folder, PDF, other HTTPS, and empty links honestly without host spoofing', () => {
    expect(
      classifyResumeLink('https://drive.google.com/file/d/DEMO_ID_123/view?usp=sharing'),
    ).toMatchObject({
      linkType: 'GOOGLE_DRIVE_FILE',
      hostname: 'drive.google.com',
      isFolder: false,
      isEditableDoc: false,
    });

    expect(
      classifyResumeLink('https://docs.google.com/document/d/DEMO_DOC_456/edit'),
    ).toMatchObject({
      linkType: 'GOOGLE_DOCS',
      hostname: 'docs.google.com',
      isEditableDoc: true,
      tone: 'warning',
    });

    expect(
      classifyResumeLink('https://drive.google.com/drive/folders/DEMO_FOLDER_789'),
    ).toMatchObject({
      linkType: 'GOOGLE_DRIVE_FOLDER',
      hostname: 'drive.google.com',
      isFolder: true,
      tone: 'warning',
    });

    expect(
      classifyResumeLink('https://portfolio.example.com/cv/candidate-resume.pdf'),
    ).toMatchObject({
      linkType: 'DIRECT_PDF_URL',
      hostname: 'portfolio.example.com',
    });

    // Must NOT misclassify spoofed hostname containing drive.google.com
    expect(
      classifyResumeLink('https://evil-drive.google.com/file/d/FAKE/view'),
    ).toMatchObject({
      linkType: 'OTHER_HTTPS_LINK',
      hostname: 'evil-drive.google.com',
    });

    expect(classifyResumeLink(null)).toMatchObject({
      linkType: 'CLEARED',
      hostname: null,
    });

    // Unsaved preview wording must never claim persistence has already occurred
    for (const url of [
      'https://drive.google.com/file/d/DEMO_ID_123/view',
      'https://portfolio.example.com/cv/candidate-resume.pdf',
      'https://portfolio.example.com/resume',
      'https://docs.google.com/document/d/DEMO_DOC_456/edit',
      'https://drive.google.com/drive/folders/DEMO_FOLDER_789',
    ]) {
      const info = classifyResumeLink(url);
      expect(info.previewAdvisory.toLowerCase()).not.toContain('link saved');
      expect(info.previewAdvisory.toLowerCase()).toContain('not saved yet');
    }
  });

  it('rejects unsafe, non-HTTPS, credentialed, private/loopback, and oversized URLs and allows clearing', () => {
    const base = { expectedVersion: 1, idempotencyKey: 'res_idem_key_00000001' };
    for (const bad of [
      'http://drive.google.com/file/d/abc/view',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///C:/Users/demo/resume.pdf',
      'https://user:pass@example.com/resume.pdf',
      'https://localhost:3000/resume.pdf',
      'https://127.0.0.1/resume.pdf',
      'https://192.168.1.5/resume.pdf',
      'https://10.0.0.1/resume.pdf',
      'https://169.254.169.254/latest/meta-data',
      'https://example.com/has space.pdf',
      `https://example.com/${'a'.repeat(2050)}.pdf`,
    ]) {
      expect(UpdateResumeLinkRequestSchema.safeParse({ ...base, resumeUrl: bad }).success).toBe(false);
    }

    expect(
      UpdateResumeLinkRequestSchema.safeParse({ ...base, resumeUrl: '   ', displayLabel: ' ' }),
    ).toMatchObject({
      success: true,
      data: { resumeUrl: null, displayLabel: null },
    });

    expect(
      UpdateResumeLinkRequestSchema.safeParse({
        ...base,
        resumeUrl: 'https://drive.google.com/file/d/DEMO_01/view',
        displayLabel: 'ECE Core v2',
      }).success,
    ).toBe(true);
  });

  it('detects restricted ownership and receipt fields in payloads', () => {
    expect(
      findRestrictedResumeFields({
        resumeUrl: 'https://drive.google.com/file/d/DEMO/view',
        userId: '11111111-1111-1111-1111-111111111111',
        registrationReceiptSnapshot: {},
      }),
    ).toEqual(['userId', 'registrationReceiptSnapshot']);
  });
});
