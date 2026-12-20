/**
 * Permanent NIT Delhi Placement Portal compensation-formatting utility.
 * - Annual CTC is always displayed in LPA (`₹18 LPA`, `₹12.5 LPA`, `₹8.75 LPA`)
 *   using exact decimal string arithmetic (zero floating-point rounding drift).
 * - Monthly internship stipends remain strictly INR per month (`₹30,000/month`).
 * - Annual CTC and monthly stipends are NEVER converted into or merged with each other.
 * - Underlying database values, API contracts, Excel formats, and PlaceD rules stay untouched.
 */

const DECIMAL_RE = /^(\d+)(?:\.(\d+))?$/;

function parseNonNegativeDecimal(
  input: number | string | null | undefined,
): { intPart: string; fracPart: string } | null {
  if (input === null || input === undefined) return null;
  const raw =
    typeof input === 'number'
      ? Number.isFinite(input)
        ? String(input)
        : ''
      : input.trim().replaceAll(',', '');
  if (!raw || raw.startsWith('-')) return null;

  // Reject scientific notation / malformed strings cleanly without silent rounding
  const match = DECIMAL_RE.exec(raw);
  if (!match) return null;
  return { intPart: match[1]!, fracPart: match[2] ?? '' };
}

function divideBy100000Exact(intPart: string, fracPart: string): string {
  // Exact shift of decimal point left by 5 digits (100,000 = 10^5)
  const paddedInt = intPart.padStart(6, '0');
  const splitIdx = paddedInt.length - 5;
  const whole = paddedInt.slice(0, splitIdx).replace(/^0+(?=\d)/, '');
  const fracRaw = paddedInt.slice(splitIdx) + fracPart;
  const fracTrimmed = fracRaw.replace(/0+$/, '');
  return fracTrimmed ? `${whole}.${fracTrimmed}` : whole;
}

function formatIndianInteger(intPart: string): string {
  const clean = intPart.replace(/^0+(?=\d)/, '');
  if (clean.length <= 3) return clean;
  const lastThree = clean.slice(-3);
  const rest = clean.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${rest},${lastThree}`;
}

export function formatAnnualCtcLpa(
  annualCtcInr: number | string | null | undefined,
  fallback = 'Not disclosed',
): string {
  const parsed = parseNonNegativeDecimal(annualCtcInr);
  if (!parsed) return fallback;
  const lpa = divideBy100000Exact(parsed.intPart, parsed.fracPart);
  return `₹${lpa} LPA`;
}

export function formatMonthlyStipendInr(
  monthlyStipendInr: number | string | null | undefined,
  fallback = 'Not disclosed',
): string {
  const parsed = parseNonNegativeDecimal(monthlyStipendInr);
  if (!parsed) return fallback;
  const wholeFormatted = formatIndianInteger(parsed.intPart);
  const fracTrimmed = parsed.fracPart.replace(/0+$/, '');
  const amount = fracTrimmed ? `${wholeFormatted}.${fracTrimmed}` : wholeFormatted;
  return `₹${amount}/month`;
}

export function formatRoleCompensation(
  compensation: {
    annualCtcInr?: number | string | null;
    monthlyStipendInr?: number | string | null;
  },
  fallback = 'Not disclosed',
): string {
  const stipend = formatMonthlyStipendInr(compensation.monthlyStipendInr, '');
  const ctc = formatAnnualCtcLpa(compensation.annualCtcInr, '');
  if (stipend && ctc) return `${stipend} stipend · ${ctc} CTC`;
  return stipend || ctc || fallback;
}
