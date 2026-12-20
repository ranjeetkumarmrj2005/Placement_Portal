import { describe, expect, it } from 'vitest';
import {
  canonicalizeCorrectionPayload,
  SubmitCorrectionRequestSchema,
  validateCorrectionFieldValue,
  validateEvidenceReference,
} from './records.js';

describe('@placemd/contracts academic record correction validators', () => {
  it('validates field-specific values, score scales, semesters, and programme rules', () => {
    expect(
      validateCorrectionFieldValue({
        fieldName: 'semester_cgpa',
        proposedValue: '8.7',
        programmeType: 'B_TECH',
        semesterNumber: 6,
      }),
    ).toEqual({
      ok: true,
      normalizedValue: '8.70',
      normalizedSemesterNumber: 6,
      normalizedScoreScale: 'CGPA_10',
    });

    // Out-of-range semester for M.Tech
    expect(
      validateCorrectionFieldValue({
        fieldName: 'semester_cgpa',
        proposedValue: '8.5',
        programmeType: 'M_TECH',
        semesterNumber: 6,
      }).ok,
    ).toBe(false);

    // CGPA above 10
    expect(
      validateCorrectionFieldValue({
        fieldName: 'semester_cgpa',
        proposedValue: '10.01',
        programmeType: 'B_TECH',
        semesterNumber: 6,
      }).ok,
    ).toBe(false);

    // Score scale bounds
    expect(
      validateCorrectionFieldValue({
        fieldName: 'tenth_score',
        proposedValue: '9.8',
        programmeType: 'B_TECH',
        scoreScale: 'CGPA_10',
      }),
    ).toEqual({
      ok: true,
      normalizedValue: '9.80',
      normalizedSemesterNumber: null,
      normalizedScoreScale: 'CGPA_10',
    });
    expect(
      validateCorrectionFieldValue({
        fieldName: 'tenth_score',
        proposedValue: '11',
        programmeType: 'B_TECH',
        scoreScale: 'CGPA_10',
      }).ok,
    ).toBe(false);
    expect(
      validateCorrectionFieldValue({
        fieldName: 'twelfth_score',
        proposedValue: '91.25',
        programmeType: 'B_TECH',
        scoreScale: null,
      }).ok,
    ).toBe(false);

    // M.Tech-only field rejected for B.Tech
    expect(
      validateCorrectionFieldValue({
        fieldName: 'ug_cgpa',
        proposedValue: '8.10',
        programmeType: 'B_TECH',
        scoreScale: 'CGPA_10',
      }).ok,
    ).toBe(false);
    expect(
      validateCorrectionFieldValue({
        fieldName: 'ug_cgpa',
        proposedValue: '8.1',
        programmeType: 'M_TECH',
        scoreScale: 'CGPA_10',
      }).ok,
    ).toBe(true);

    // Active backlog normalization
    expect(
      validateCorrectionFieldValue({
        fieldName: 'has_active_backlog',
        proposedValue: 'Yes',
        programmeType: 'B_TECH',
      }),
    ).toEqual({
      ok: true,
      normalizedValue: 'true',
      normalizedSemesterNumber: null,
      normalizedScoreScale: null,
    });
  });

  it('validates optional evidence references safely without allowing unsafe URL schemes', () => {
    expect(validateEvidenceReference('REF-EXAM-2026-S03')).toEqual({
      ok: true,
      value: 'REF-EXAM-2026-S03',
    });
    expect(validateEvidenceReference('https://demo.invalid/docs/marksheet.pdf')).toEqual({
      ok: true,
      value: 'https://demo.invalid/docs/marksheet.pdf',
    });
    expect(validateEvidenceReference('javascript:alert(1)').ok).toBe(false);
    expect(validateEvidenceReference('http://demo.invalid/doc.pdf').ok).toBe(false);
    expect(validateEvidenceReference('https://127.0.0.1/doc.pdf').ok).toBe(false);
  });

  it('validates correction submit schema and canonicalizes idempotency payloads', () => {
    expect(
      SubmitCorrectionRequestSchema.safeParse({
        idempotencyKey: 'corr_0123456789abcdef',
        fieldName: 'semester_cgpa',
        semesterNumber: 6,
        scoreScale: null,
        proposedValue: '8.50',
        reason: 'Too short',
        evidenceRef: null,
      }).success,
    ).toBe(false);

    const p1 = canonicalizeCorrectionPayload({
      seasonId: '11111111-1111-4111-8111-111111111111',
      userId: '22222222-2222-4222-8222-222222222222',
      fieldName: 'semester_cgpa',
      semesterNumber: 6,
      scoreScale: 'CGPA_10',
      proposedValue: '8.50',
      reason: ' Grade sheet updated after re-evaluation ',
      evidenceRef: null,
    });
    const p2 = canonicalizeCorrectionPayload({
      seasonId: '11111111-1111-4111-8111-111111111111',
      userId: '22222222-2222-4222-8222-222222222222',
      fieldName: 'semester_cgpa',
      semesterNumber: 6,
      scoreScale: 'CGPA_10',
      proposedValue: '8.50',
      reason: 'Grade sheet updated after re-evaluation',
      evidenceRef: null,
    });
    expect(p1).toBe(p2);
  });
});
