import { describe, expect, it } from 'vitest';
import {
  convertIstInputToUtcIso,
  formatUtcIsoToIstInput,
  getRolePublishBlockers,
  normalizeExactMoneyInr,
  requiresManualEligibilityForUndisclosedFte,
  validateSafeDriveHttpsUrl,
} from './drives.js';

const FUTURE_ISO = '2027-02-15T12:30:00.000Z';
const NOW_MS = new Date('2026-12-21T16:00:00.000Z').getTime();

describe('Task 5.1 Drive contracts & A3 publish validation', () => {
  it('normalizes exact decimal INR strings without floating-point drift', () => {
    expect(normalizeExactMoneyInr('1800000')).toBe('1800000.00');
    expect(normalizeExactMoneyInr('30000.5')).toBe('30000.50');
    expect(normalizeExactMoneyInr('0')).toBe('0.00');
    expect(normalizeExactMoneyInr('-100')).toBeNull();
    expect(normalizeExactMoneyInr('1e6')).toBeNull();
    expect(normalizeExactMoneyInr('12.345')).toBeNull();
    expect(normalizeExactMoneyInr('18,00,000')).toBeNull();
  });

  it('converts IST wall-clock inputs accurately to UTC ISO and back', () => {
    const utc = convertIstInputToUtcIso('2027-02-15T18:00');
    expect(utc).toBe('2027-02-15T12:30:00.000Z');
    expect(formatUtcIsoToIstInput(utc)).toBe('2027-02-15T18:00');
    expect(convertIstInputToUtcIso('2027-02-31T18:00')).toBeNull();
  });

  it('accepts safe https URLs only and rejects credentials/javascript/http', () => {
    expect(validateSafeDriveHttpsUrl('https://aster-demo.invalid/careers')).toBe(
      'https://aster-demo.invalid/careers',
    );
    expect(validateSafeDriveHttpsUrl('http://aster-demo.invalid')).toBeNull();
    expect(validateSafeDriveHttpsUrl('javascript:alert(1)')).toBeNull();
    expect(validateSafeDriveHttpsUrl('https://user:pass@aster-demo.invalid/')).toBeNull();
  });

  it('enforces A3 recruiter contact & optional workMode publish validation', () => {
    const base = {
      description: 'Software Engineering role.',
      locations: ['Bengaluru'],
      jobType: 'FTE' as const,
      ctcDisclosureStatus: 'DISCLOSED' as const,
      annualCtcInr: '1800000.00',
      stipendDisclosureStatus: 'NOT_SET' as const,
      monthlyStipendInr: null,
      cutoffAt: FUTURE_ISO,
      nowMs: NOW_MS,
    };
    expect(
      getRolePublishBlockers({
        ...base,
        recruiterContactEmail: null,
        recruiterContactPhone: null,
      }).some((b) => /recruiter email address or phone/i.test(b)),
    ).toBe(true);
    expect(
      getRolePublishBlockers({
        ...base,
        recruiterContactEmail: 'recruiter@aster-demo.invalid',
        recruiterContactPhone: null,
      }),
    ).toEqual([]);
  });

  it('enforces exact A3 compensation rules across all 4 opportunity types and 0 vs undisclosed vs missing', () => {
    const common = {
      description: 'Role description.',
      locations: ['Bengaluru'],
      cutoffAt: FUTURE_ISO,
      nowMs: NOW_MS,
      recruiterContactEmail: 'recruiter@demo.invalid',
      recruiterContactPhone: null,
    };

    // INTERNSHIP: disclosed stipend mandatory (0 allowed for unpaid)
    expect(
      getRolePublishBlockers({
        ...common,
        jobType: 'INTERNSHIP',
        ctcDisclosureStatus: 'NOT_SET',
        annualCtcInr: null,
        stipendDisclosureStatus: 'UNDISCLOSED',
        monthlyStipendInr: null,
      }).length,
    ).toBeGreaterThan(0);
    expect(
      getRolePublishBlockers({
        ...common,
        jobType: 'INTERNSHIP',
        ctcDisclosureStatus: 'NOT_SET',
        annualCtcInr: null,
        stipendDisclosureStatus: 'DISCLOSED',
        monthlyStipendInr: '0.00',
      }),
    ).toEqual([]);

    // INTERNSHIP_PLUS_PPO: disclosed stipend mandatory, CTC optional
    expect(
      getRolePublishBlockers({
        ...common,
        jobType: 'INTERNSHIP_PLUS_PPO',
        ctcDisclosureStatus: 'NOT_SET',
        annualCtcInr: null,
        stipendDisclosureStatus: 'DISCLOSED',
        monthlyStipendInr: '45000.00',
      }),
    ).toEqual([]);

    // INTERNSHIP_PLUS_FTE: disclosed CTC mandatory, stipend optional
    expect(
      getRolePublishBlockers({
        ...common,
        jobType: 'INTERNSHIP_PLUS_FTE',
        ctcDisclosureStatus: 'UNDISCLOSED',
        annualCtcInr: null,
        stipendDisclosureStatus: 'DISCLOSED',
        monthlyStipendInr: '30000.00',
      }).length,
    ).toBeGreaterThan(0);
    expect(
      getRolePublishBlockers({
        ...common,
        jobType: 'INTERNSHIP_PLUS_FTE',
        ctcDisclosureStatus: 'DISCLOSED',
        annualCtcInr: '1250000.00',
        stipendDisclosureStatus: 'NOT_SET',
        monthlyStipendInr: null,
      }),
    ).toEqual([]);

    // FTE: DISCLOSED or UNDISCLOSED allowed; NOT_SET blocked
    expect(
      getRolePublishBlockers({
        ...common,
        jobType: 'FTE',
        ctcDisclosureStatus: 'NOT_SET',
        annualCtcInr: null,
        stipendDisclosureStatus: 'NOT_SET',
        monthlyStipendInr: null,
      }).length,
    ).toBeGreaterThan(0);
    expect(
      getRolePublishBlockers({
        ...common,
        jobType: 'FTE',
        ctcDisclosureStatus: 'UNDISCLOSED',
        annualCtcInr: null,
        stipendDisclosureStatus: 'NOT_SET',
        monthlyStipendInr: null,
      }),
    ).toEqual([]);
    expect(
      requiresManualEligibilityForUndisclosedFte({
        jobType: 'FTE',
        ctcDisclosureStatus: 'UNDISCLOSED',
      }),
    ).toBe(true);
    expect(
      requiresManualEligibilityForUndisclosedFte({
        jobType: 'FTE',
        ctcDisclosureStatus: 'DISCLOSED',
      }),
    ).toBe(false);
  });
});
