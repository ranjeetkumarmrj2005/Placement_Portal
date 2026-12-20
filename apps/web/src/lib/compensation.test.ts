import { describe, expect, it } from 'vitest';
import {
  formatAnnualCtcLpa,
  formatMonthlyStipendInr,
  formatRoleCompensation,
} from './compensation.js';

describe('compensation formatting utility', () => {
  it('formats annual CTC in exact LPA without misleading rounding', () => {
    expect(formatAnnualCtcLpa(1_800_000)).toBe('₹18 LPA');
    expect(formatAnnualCtcLpa('1800000.00')).toBe('₹18 LPA');
    expect(formatAnnualCtcLpa(1_250_000)).toBe('₹12.5 LPA');
    expect(formatAnnualCtcLpa('1250000.00')).toBe('₹12.5 LPA');
    expect(formatAnnualCtcLpa(875_000)).toBe('₹8.75 LPA');
    expect(formatAnnualCtcLpa('875500')).toBe('₹8.755 LPA');
    expect(formatAnnualCtcLpa('1800000.50')).toBe('₹18.000005 LPA');
    expect(formatAnnualCtcLpa(0)).toBe('₹0 LPA');
  });

  it('keeps monthly stipends strictly in INR per month without converting to LPA', () => {
    expect(formatMonthlyStipendInr(30_000)).toBe('₹30,000/month');
    expect(formatMonthlyStipendInr('45000.00')).toBe('₹45,000/month');
    expect(formatMonthlyStipendInr(125_000)).toBe('₹1,25,000/month');
    expect(formatMonthlyStipendInr('30000.50')).toBe('₹30,000.5/month');
  });

  it('handles combined CTC + stipend separately and formats unavailable values safely', () => {
    expect(
      formatRoleCompensation({
        monthlyStipendInr: '30000.00',
        annualCtcInr: '1250000.00',
      }),
    ).toBe('₹30,000/month stipend · ₹12.5 LPA CTC');
    expect(formatRoleCompensation({ annualCtcInr: 1_800_000 })).toBe('₹18 LPA');
    expect(formatRoleCompensation({ monthlyStipendInr: 30_000 })).toBe('₹30,000/month');
    expect(formatRoleCompensation({})).toBe('Not disclosed');
    expect(formatAnnualCtcLpa(null)).toBe('Not disclosed');
    expect(formatAnnualCtcLpa(undefined)).toBe('Not disclosed');
    expect(formatAnnualCtcLpa('')).toBe('Not disclosed');
    expect(formatAnnualCtcLpa(-100)).toBe('Not disclosed');
    expect(formatAnnualCtcLpa(Number.NaN)).toBe('Not disclosed');
    expect(formatMonthlyStipendInr('not-a-number', 'Pending')).toBe('Pending');
  });
});
