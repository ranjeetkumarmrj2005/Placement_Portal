import { describe, expect, it } from 'vitest';
import {
  canonicalizeRegistrationSubmissionPayload,
  findRestrictedRegistrationFields,
  normalizeContactNumber,
  RegistrationDraftSaveRequestSchema,
  RegistrationSubmitRequestSchema,
  validateSafeHttpsResumeUrl,
} from './registration.js';

describe('@placemd/contracts registration validators', () => {
  it('accepts safe https resume URLs and rejects unsafe schemes or private hosts', () => {
    expect(validateSafeHttpsResumeUrl('https://demo.invalid/resumes/s13mt.pdf')).toEqual({
      ok: true,
      value: 'https://demo.invalid/resumes/s13mt.pdf',
    });

    const badUrls = [
      'http://demo.invalid/resume.pdf',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      'https://user:pass@demo.invalid/resume.pdf',
      'https://localhost/resume.pdf',
      'https://127.0.0.1/resume.pdf',
      'https://10.0.0.5/resume.pdf',
      'https://172.16.0.1/resume.pdf',
      'https://192.168.1.10/resume.pdf',
      'https://169.254.169.254/latest/meta-data',
      'https://[::1]/resume.pdf',
      'https://demo.invalid/a b.pdf',
    ];
    for (const url of badUrls) {
      expect(validateSafeHttpsResumeUrl(url).ok, `expected ${url} to fail`).toBe(false);
    }
  });

  it('normalizes 10-digit Indian mobiles and E.164 numbers as text', () => {
    expect(normalizeContactNumber('98765 43210')).toEqual({ ok: true, value: '+919876543210' });
    expect(normalizeContactNumber('+91-9876543210')).toEqual({ ok: true, value: '+919876543210' });
    expect(normalizeContactNumber('+1 415 555 2671')).toEqual({ ok: true, value: '+14155552671' });
    expect(normalizeContactNumber('12345')).toMatchObject({ ok: false });
    expect(normalizeContactNumber('5555555555')).toMatchObject({ ok: false });
  });

  it('detects restricted authoritative fields and validates strict draft/submit schemas', () => {
    expect(
      findRestrictedRegistrationFields({
        expectedVersion: 1,
        rollNumber: '26SPOOF',
        cgpaValue: '9.99',
        bonafideStatus: 'VERIFIED',
      }),
    ).toEqual(['rollNumber', 'cgpaValue', 'bonafideStatus']);

    const draftOk = RegistrationDraftSaveRequestSchema.safeParse({
      expectedVersion: 1,
      personalEmail: 'STUDENT@DEMO.INVALID',
      contactNumber: '9876543210',
      permanentAddress: '  Hostel Block, Demo  ',
      currentResumeUrl: '',
    });
    expect(draftOk.success).toBe(true);
    if (draftOk.success) {
      expect(draftOk.data.personalEmail).toBe('student@demo.invalid');
      expect(draftOk.data.contactNumber).toBe('+919876543210');
      expect(draftOk.data.currentResumeUrl).toBeNull();
    }

    const submitMissingConfirm = RegistrationSubmitRequestSchema.safeParse({
      expectedVersion: 2,
      idempotencyKey: 'reg_idem_0123456789abcdef',
      personalEmail: 's13@demo.invalid',
      contactNumber: '9876543210',
      permanentAddress: null,
      currentResumeUrl: null,
      confirmedAccurate: false,
    });
    expect(submitMissingConfirm.success).toBe(false);

    const a = canonicalizeRegistrationSubmissionPayload({
      seasonId: '11111111-1111-4111-8111-111111111111',
      userId: '22222222-2222-4222-8222-222222222222',
      personalEmail: 'S13@DEMO.INVALID',
      contactNumber: '+919876543210',
      permanentAddress: '  New Delhi  ',
      currentResumeUrl: null,
      confirmedAccurate: true,
    });
    const b = canonicalizeRegistrationSubmissionPayload({
      seasonId: '11111111-1111-4111-8111-111111111111',
      userId: '22222222-2222-4222-8222-222222222222',
      personalEmail: 's13@demo.invalid',
      contactNumber: '+919876543210',
      permanentAddress: 'New Delhi',
      currentResumeUrl: null,
      confirmedAccurate: true,
    });
    expect(a).toBe(b);
  });
});
