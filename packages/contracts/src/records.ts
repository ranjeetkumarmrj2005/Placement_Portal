import { z } from 'zod';
import {
  BonafideStatusSchema,
  normalizeContactNumber,
  ProgrammeTypeSchema,
  ScoreScaleSchema,
  SemesterRecordSummarySchema,
  validateSafeHttpsResumeUrl,
} from './registration.js';

export const CorrectionFieldNameSchema = z.enum([
  'full_name',
  'programme_branch',
  'semester_cgpa',
  'has_active_backlog',
  'tenth_score',
  'twelfth_score',
  'ug_cgpa',
  'personal_email',
  'contact_number',
]);
export type CorrectionFieldName = z.infer<typeof CorrectionFieldNameSchema>;

export const CorrectionStatusSchema = z.enum([
  'SUBMITTED',
  'APPROVED_PENDING_REGISTER_SYNC',
  'RECONCILED_WITH_REGISTER',
  'REJECTED',
  'SUPERSEDED_STALE',
]);
export type CorrectionStatus = z.infer<typeof CorrectionStatusSchema>;

export const SCORE_CORRECTION_FIELDS: ReadonlySet<CorrectionFieldName> = new Set([
  'tenth_score',
  'twelfth_score',
  'ug_cgpa',
  'semester_cgpa',
]);

export const CONTACT_CORRECTION_FIELDS: ReadonlySet<CorrectionFieldName> = new Set([
  'personal_email',
  'contact_number',
]);

export function isScoreCorrectionField(fieldName: CorrectionFieldName): boolean {
  return SCORE_CORRECTION_FIELDS.has(fieldName);
}

export function isContactCorrectionField(fieldName: CorrectionFieldName): boolean {
  return CONTACT_CORRECTION_FIELDS.has(fieldName);
}

/**
 * Formats an academic value strictly using its own authoritative scale.
 * Never infers a missing historical scale from a requested scale (`PM-09`).
 * Never applies conversion formulas without approved institutional policy.
 */
export function formatAcademicFieldValue(
  fieldName: CorrectionFieldName,
  value: string | null | undefined,
  scale: 'PERCENTAGE' | 'CGPA_10' | 'CGPA_4' | null | undefined,
): string {
  if (value === null || value === undefined || value === '') return 'Not recorded';
  if (fieldName === 'has_active_backlog') return value === 'true' ? 'Yes' : 'No';
  if (fieldName === 'semester_cgpa') {
    return `${value} / 10`;
  }
  if (fieldName === 'tenth_score' || fieldName === 'twelfth_score' || fieldName === 'ug_cgpa') {
    if (scale === 'PERCENTAGE') return `${value}%`;
    if (scale === 'CGPA_10') return `${value} / 10`;
    if (scale === 'CGPA_4') return `${value} / 4`;
    return `${value} (scale unknown)`;
  }
  return value;
}

/**
 * Compares both value AND scale when checking whether a correction request is a no-op (`PM-09`).
 * - `3.50 / 10` vs `3.50 / 4` -> CHANGED (`false`)
 * - `85.00%` vs `8.50 / 10` -> CHANGED (`false`)
 * - `85.00%` vs `85.00%` -> UNCHANGED (`true`)
 * - Unknown historical scale (`null`) on a score field -> NOT treated as unchanged (`false`)
 */
export function isUnchangedCorrectionValue(params: {
  fieldName: CorrectionFieldName;
  currentValue: string | null;
  currentScale: 'PERCENTAGE' | 'CGPA_10' | 'CGPA_4' | null;
  proposedValue: string;
  proposedScale: 'PERCENTAGE' | 'CGPA_10' | 'CGPA_4' | null;
}): boolean {
  const { fieldName, currentValue, currentScale, proposedValue, proposedScale } = params;
  if (currentValue === null) return false;
  if (isScoreCorrectionField(fieldName)) {
    if (!currentScale || !proposedScale) return false;
    if (currentScale !== proposedScale) return false;
    const curNum = Number(currentValue);
    const propNum = Number(proposedValue);
    if (Number.isFinite(curNum) && Number.isFinite(propNum)) {
      return curNum.toFixed(2) === propNum.toFixed(2);
    }
    return currentValue === proposedValue;
  }
  return currentValue === proposedValue;
}

export const WritebackStatusSchema = z.enum([
  'PENDING_WRITEBACK',
  'DISPATCHED_UNACKNOWLEDGED',
  'RECONCILED_ACKNOWLEDGED',
  'CONFLICT_REJECTED',
  'RECONCILE_REQUIRED',
]);
export type WritebackStatus = z.infer<typeof WritebackStatusSchema>;

export const JobTypeSchema = z.enum([
  'INTERNSHIP',
  'INTERNSHIP_PLUS_PPO',
  'FTE',
  'INTERNSHIP_PLUS_FTE',
]);

export const OfferOriginSchema = z.enum([
  'ON_CAMPUS_CURRENT_SEASON',
  'PRE_FINAL_YEAR_PPO',
  'OFF_CAMPUS_VERIFIED',
]);

export const OfferVerificationStatusSchema = z.enum([
  'VERIFIED_PENDING_WRITEBACK',
  'RECONCILED_ACKNOWLEDGED',
  'REVOKED_WITH_REASON',
]);

export const CORRECTION_FIELD_META: Readonly<
  Record<
    CorrectionFieldName,
    {
      label: string;
      requiresSemester: boolean;
      requiresScoreScale: boolean;
      mtechOnly: boolean;
      placeholder: string;
      hint: string;
    }
  >
> = Object.freeze({
  full_name: {
    label: 'Full Name',
    requiresSemester: false,
    requiresScoreScale: false,
    mtechOnly: false,
    placeholder: 'As on official institute records',
    hint: 'Up to 150 characters matching official academic records.',
  },
  programme_branch: {
    label: 'Programme Branch',
    requiresSemester: false,
    requiresScoreScale: false,
    mtechOnly: false,
    placeholder: 'e.g. CSE, ECE, AI & Data Science',
    hint: 'Branch designation verified by the academic office.',
  },
  semester_cgpa: {
    label: 'Semester CGPA',
    requiresSemester: true,
    requiresScoreScale: false,
    mtechOnly: false,
    placeholder: 'e.g. 8.45',
    hint: 'Cumulative GPA on a 0.00–10.00 scale (up to 2 decimal places).',
  },
  has_active_backlog: {
    label: 'Active Backlog Status',
    requiresSemester: false,
    requiresScoreScale: false,
    mtechOnly: false,
    placeholder: 'Yes or No',
    hint: 'Current active backlog status as per official grade sheets.',
  },
  tenth_score: {
    label: 'Class 10th Score',
    requiresSemester: false,
    requiresScoreScale: true,
    mtechOnly: false,
    placeholder: 'e.g. 92.40 or 9.60',
    hint: 'Specify whether the score is Percentage, CGPA (10), or CGPA (4).',
  },
  twelfth_score: {
    label: 'Class 12th Score',
    requiresSemester: false,
    requiresScoreScale: true,
    mtechOnly: false,
    placeholder: 'e.g. 90.20 or 9.40',
    hint: 'Specify whether the score is Percentage, CGPA (10), or CGPA (4).',
  },
  ug_cgpa: {
    label: 'Prior B.Tech CGPA / Score',
    requiresSemester: false,
    requiresScoreScale: true,
    mtechOnly: true,
    placeholder: 'e.g. 8.10',
    hint: 'Applicable to M.Tech students only. Select the original score scale.',
  },
  personal_email: {
    label: 'Personal Email',
    requiresSemester: false,
    requiresScoreScale: false,
    mtechOnly: false,
    placeholder: 'name@example.com',
    hint: 'Backup contact email stored on your student profile.',
  },
  contact_number: {
    label: 'Contact Number',
    requiresSemester: false,
    requiresScoreScale: false,
    mtechOnly: false,
    placeholder: 'e.g. 98765 43210',
    hint: '10-digit mobile number or international +country code.',
  },
});

const DECIMAL_2_RE = /^\d+(?:\.\d{1,2})?$/;

function formatFixed2(num: number): string {
  return num.toFixed(2);
}

/**
 * Shared client/server field-specific validator for academic record correction values.
 * Never invents institutional verification policy; validates strictly by field type,
 * score scale, semester bounds, and programme applicability (`PLACED_HANDOFF.md §§2.1–2.2`).
 */
export function validateCorrectionFieldValue(input: {
  fieldName: CorrectionFieldName;
  proposedValue: string;
  programmeType: 'B_TECH' | 'M_TECH';
  semesterNumber?: number | null;
  scoreScale?: 'PERCENTAGE' | 'CGPA_10' | 'CGPA_4' | null;
}):
  | {
      ok: true;
      normalizedValue: string;
      normalizedSemesterNumber: number | null;
      normalizedScoreScale: 'PERCENTAGE' | 'CGPA_10' | 'CGPA_4' | null;
    }
  | { ok: false; message: string } {
  const raw = input.proposedValue.trim();
  const meta = CORRECTION_FIELD_META[input.fieldName];

  if (meta.mtechOnly && input.programmeType !== 'M_TECH') {
    return {
      ok: false,
      message: 'Prior B.Tech score corrections apply to M.Tech students only.',
    };
  }

  if (!raw) {
    return { ok: false, message: 'Enter the requested corrected value.' };
  }

  if (input.fieldName === 'full_name') {
    if (raw.length > 150) {
      return { ok: false, message: 'Full name must be 150 characters or fewer.' };
    }
    return { ok: true, normalizedValue: raw, normalizedSemesterNumber: null, normalizedScoreScale: null };
  }

  if (input.fieldName === 'programme_branch') {
    if (raw.length > 80) {
      return { ok: false, message: 'Branch name must be 80 characters or fewer.' };
    }
    return { ok: true, normalizedValue: raw, normalizedSemesterNumber: null, normalizedScoreScale: null };
  }

  if (input.fieldName === 'semester_cgpa') {
    const sem = input.semesterNumber;
    const maxSem = input.programmeType === 'M_TECH' ? 4 : 8;
    if (sem === null || sem === undefined || !Number.isInteger(sem) || sem < 1 || sem > maxSem) {
      return {
        ok: false,
        message: `Select a valid semester number between 1 and ${maxSem} for your programme.`,
      };
    }
    // RA-01: Accept omitted/null scale (ordinary student form) or explicit CGPA_10;
    // reject any contradictory scale rather than silently relabelling the score.
    if (
      input.scoreScale !== null &&
      input.scoreScale !== undefined &&
      input.scoreScale !== 'CGPA_10'
    ) {
      return {
        ok: false,
        message:
          'Semester CGPA uses the 10-point CGPA scale (CGPA 10). Do not submit a percentage or 4-point scale.',
      };
    }
    if (!DECIMAL_2_RE.test(raw)) {
      return { ok: false, message: 'Enter a valid CGPA with up to 2 decimal places (e.g. 8.45).' };
    }
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 0 || num > 10) {
      return { ok: false, message: 'CGPA must be between 0.00 and 10.00.' };
    }
    return {
      ok: true,
      normalizedValue: formatFixed2(num),
      normalizedSemesterNumber: sem,
      normalizedScoreScale: 'CGPA_10',
    };
  }

  if (input.fieldName === 'has_active_backlog') {
    const lower = raw.toLowerCase();
    if (lower === 'true' || lower === 'yes') {
      return { ok: true, normalizedValue: 'true', normalizedSemesterNumber: null, normalizedScoreScale: null };
    }
    if (lower === 'false' || lower === 'no') {
      return { ok: true, normalizedValue: 'false', normalizedSemesterNumber: null, normalizedScoreScale: null };
    }
    return { ok: false, message: 'Choose Yes or No for active backlog status.' };
  }

  if (
    input.fieldName === 'tenth_score' ||
    input.fieldName === 'twelfth_score' ||
    input.fieldName === 'ug_cgpa'
  ) {
    const scale = input.scoreScale;
    if (!scale || !ScoreScaleSchema.safeParse(scale).success) {
      return { ok: false, message: 'Select the score scale (Percentage, CGPA 10, or CGPA 4).' };
    }
    if (!DECIMAL_2_RE.test(raw)) {
      return { ok: false, message: 'Enter a numeric score with up to 2 decimal places.' };
    }
    const num = Number(raw);
    const max = scale === 'PERCENTAGE' ? 100 : scale === 'CGPA_10' ? 10 : 4;
    if (!Number.isFinite(num) || num < 0 || num > max) {
      return { ok: false, message: `Score must be between 0 and ${max} for the selected scale.` };
    }
    return {
      ok: true,
      normalizedValue: formatFixed2(num),
      normalizedSemesterNumber: null,
      normalizedScoreScale: scale,
    };
  }

  if (input.fieldName === 'personal_email') {
    const email = raw.toLowerCase();
    if (email.length > 254 || !z.email().safeParse(email).success) {
      return { ok: false, message: 'Enter a valid personal email address.' };
    }
    return { ok: true, normalizedValue: email, normalizedSemesterNumber: null, normalizedScoreScale: null };
  }

  if (input.fieldName === 'contact_number') {
    const res = normalizeContactNumber(raw);
    if (!res.ok) return { ok: false, message: res.message };
    return {
      ok: true,
      normalizedValue: res.value,
      normalizedSemesterNumber: null,
      normalizedScoreScale: null,
    };
  }

  return { ok: false, message: 'Unsupported correction field.' };
}

/**
 * Validates optional supporting evidence references without mandating unapproved
 * document uploads (`Q03` open). If the value looks like a URL or scheme, enforce
 * strict https:// public-host safety (no javascript:, data:, file:, private hosts).
 */
export function validateEvidenceReference(
  raw: string | null | undefined,
): { ok: true; value: string | null } | { ok: false; message: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > 500) {
    return { ok: false, message: 'Supporting reference must be 500 characters or fewer.' };
  }
  // Any string containing "://" or starting with a URI scheme like javascript:/data:/file:
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    const urlCheck = validateSafeHttpsResumeUrl(trimmed);
    if (!urlCheck.ok) return urlCheck;
    return { ok: true, value: urlCheck.value };
  }
  return { ok: true, value: trimmed };
}

export const SubmitCorrectionRequestSchema = z
  .object({
    idempotencyKey: z
      .string({ error: 'Submission reference is missing.' })
      .trim()
      .min(16)
      .max(128)
      .regex(/^[A-Za-z0-9_-]+$/, 'Invalid submission reference format.'),
    fieldName: CorrectionFieldNameSchema,
    semesterNumber: z.number().int().min(1).max(10).nullable().optional(),
    scoreScale: ScoreScaleSchema.nullable().optional(),
    proposedValue: z.string({ error: 'Enter the requested corrected value.' }).trim().min(1).max(254),
    reason: z
      .string({ error: 'Explain why this correction is needed.' })
      .trim()
      .min(10, 'Provide a brief reason (at least 10 characters).')
      .max(1000, 'Reason must be 1,000 characters or fewer.'),
    evidenceRef: z
      .union([z.string(), z.null(), z.undefined()])
      .transform((v, ctx) => {
        const res = validateEvidenceReference(v);
        if (!res.ok) {
          ctx.addIssue({ code: 'custom', message: res.message });
          return z.NEVER;
        }
        return res.value;
      }),
  })
  .strict();
export type SubmitCorrectionRequest = z.infer<typeof SubmitCorrectionRequestSchema>;

export const ReviewCorrectionDecisionSchema = z
  .object({
    decision: z.enum(['APPROVE', 'REJECT']),
    expectedVersion: z.number().int().min(1),
    reviewReason: z
      .string({ error: 'Provide a review reason.' })
      .trim()
      .min(10, 'Provide a clear review reason (at least 10 characters).')
      .max(1000, 'Review reason must be 1,000 characters or fewer.'),
    acknowledgeStaleSource: z.boolean().optional(),
    // RA-02: Bind approvals to the exact source revisions & live scale displayed to the reviewer.
    expectedRegisterRevision: z.number().int().min(0).optional(),
    expectedContactRevision: z.number().int().min(0).optional(),
    expectedLiveScoreScale: ScoreScaleSchema.nullable().optional(),
  })
  .strict();
export type ReviewCorrectionDecision = z.infer<typeof ReviewCorrectionDecisionSchema>;

export const AcknowledgeWritebackSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    writebackIdempotencyKey: z.string().trim().min(8).max(128),
    ackId: z
      .string({ error: 'Enter the authoritative register acknowledgement ID.' })
      .trim()
      .min(3, 'Acknowledgement ID must be at least 3 characters.')
      .max(120, 'Acknowledgement ID must be 120 characters or fewer.'),
    acknowledgedRegisterRev: z.number().int().min(1),
  })
  .strict();
export type AcknowledgeWriteback = z.infer<typeof AcknowledgeWritebackSchema>;

export const ResolveStaleCorrectionSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    action: z.enum(['CLOSE_STALE', 'REISSUE_PENDING_APPROVAL']),
    resolutionReason: z
      .string({ error: 'Provide a clear reason for closing or reissuing this stale update.' })
      .trim()
      .min(10, 'Provide a clear reason (at least 10 characters).')
      .max(1000, 'Reason must be 1,000 characters or fewer.'),
    confirmReviewedFreshValues: z.literal(true, {
      error: 'Confirm that you have compared the fresh recorded, current, and requested values.',
    }),
  })
  .strict();
export type ResolveStaleCorrection = z.infer<typeof ResolveStaleCorrectionSchema>;

export function canonicalizeCorrectionPayload(input: {
  seasonId: string;
  userId: string;
  fieldName: CorrectionFieldName;
  semesterNumber: number | null;
  scoreScale: string | null;
  proposedValue: string;
  reason: string;
  evidenceRef: string | null;
}): string {
  return JSON.stringify({
    seasonId: input.seasonId,
    userId: input.userId,
    fieldName: input.fieldName,
    semesterNumber: input.semesterNumber,
    scoreScale: input.scoreScale,
    proposedValue: input.proposedValue,
    reason: input.reason.trim(),
    evidenceRef: input.evidenceRef,
  });
}

export const VerifiedOfferSummarySchema = z.object({
  id: z.uuid(),
  offerCode: z.string(),
  companyName: z.string(),
  jobType: JobTypeSchema,
  isPrefinalPpo: z.boolean(),
  offerOrigin: OfferOriginSchema,
  annualCtcInr: z.string().nullable(),
  monthlyStipendInr: z.string().nullable(),
  verificationStatus: OfferVerificationStatusSchema,
  verifiedAt: z.iso.datetime(),
  driveCancelledReviewFlag: z.boolean(),
});
export type VerifiedOfferSummary = z.infer<typeof VerifiedOfferSummarySchema>;

export const CorrectionRequestItemSchema = z.object({
  id: z.uuid(),
  seasonId: z.uuid(),
  fieldName: CorrectionFieldNameSchema,
  semesterNumber: z.number().int().nullable(),
  scoreScale: ScoreScaleSchema.nullable(),
  sourceRegisterRevision: z.number().int().nonnegative(),
  sourceContactRevision: z.number().int().nonnegative().nullable(),
  currentValueSnapshot: z.string().nullable(),
  currentValueScaleSnapshot: ScoreScaleSchema.nullable(),
  proposedValue: z.string(),
  reason: z.string(),
  evidenceRef: z.string().nullable(),
  status: CorrectionStatusSchema,
  reviewedByLabel: z.string().nullable(),
  reviewReason: z.string().nullable(),
  reviewedAt: z.iso.datetime().nullable(),
  supersededByLabel: z.string().nullable(),
  supersededReason: z.string().nullable(),
  supersededAt: z.iso.datetime().nullable(),
  supersededByCorrectionId: z.uuid().nullable(),
  supersededByCorrectionStatus: CorrectionStatusSchema.nullable().optional(),
  writebackIdempotencyKey: z.string().nullable(),
  writebackStatus: WritebackStatusSchema.nullable(),
  ackId: z.string().nullable(),
  acknowledgedRegisterRev: z.number().int().nullable(),
  acknowledgedAt: z.iso.datetime().nullable(),
  version: z.number().int().min(1),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type CorrectionRequestItem = z.infer<typeof CorrectionRequestItemSchema>;

export const StudentRecordsViewSchema = z.object({
  season: z.object({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
    status: z.enum(['DRAFT', 'OPEN', 'ARCHIVING', 'ARCHIVED']),
  }),
  cohortStatus: z.enum(['PRELOADED', 'NOT_IN_COHORT']),
  academic: z
    .object({
      membershipId: z.uuid(),
      fullName: z.string(),
      rollNumber: z.string(),
      institutionalEmail: z.string(),
      programmeType: ProgrammeTypeSchema,
      programmeBranch: z.string(),
      latestCgpa: z.string().nullable(),
      latestSemesterNumber: z.number().int().nullable(),
      semesterHistory: z.array(SemesterRecordSummarySchema),
      hasActiveBacklog: z.boolean().nullable(),
      tenthPassingYear: z.number().int().nullable(),
      tenthScore: z.string().nullable(),
      tenthScoreScale: ScoreScaleSchema.nullable(),
      tenthBoard: z.string().nullable(),
      twelfthPassingYear: z.number().int().nullable(),
      twelfthScore: z.string().nullable(),
      twelfthScoreScale: ScoreScaleSchema.nullable(),
      twelfthBoard: z.string().nullable(),
      ugBranch: z.string().nullable(),
      ugPassingYear: z.number().int().nullable(),
      ugInstitutionName: z.string().nullable(),
      ugCgpa: z.string().nullable(),
      ugScoreScale: ScoreScaleSchema.nullable(),
      postUgWorkExperience: z.string().nullable(),
      academicGaps: z.number().int().nullable(),
      personalEmail: z.string().nullable(),
      contactNumber: z.string().nullable(),
      bonafideStatus: BonafideStatusSchema,
      bonafideVerifiedAt: z.iso.datetime().nullable(),
      registerRevision: z.number().int().nonnegative(),
      lastSyncedAt: z.iso.datetime().nullable(),
      registrationStatus: z.enum(['COHORT_PRELOADED', 'DRAFT', 'VERIFIED_ACTIVE', 'PENDING_VERIFY']),
    })
    .nullable(),
  verifiedOffers: z.array(VerifiedOfferSummarySchema),
  corrections: z.array(CorrectionRequestItemSchema),
});
export type StudentRecordsView = z.infer<typeof StudentRecordsViewSchema>;

export const ReviewerImpactedDriveSchema = z.object({
  driveCode: z.string(),
  companyName: z.string(),
  roleCode: z.string(),
  roleTitle: z.string(),
  linkType: z.enum(['ROSTER', 'APPLICATION', 'ROSTER_AND_APPLICATION']),
});

export const ReviewerCorrectionItemSchema = CorrectionRequestItemSchema.extend({
  seasonCode: z.string(),
  studentUserId: z.uuid(),
  studentRollNumber: z.string(),
  studentFullName: z.string(),
  programmeType: ProgrammeTypeSchema,
  programmeBranch: z.string(),
  currentLiveValue: z.string().nullable(),
  currentLiveScoreScale: ScoreScaleSchema.nullable(),
  currentRegisterRevision: z.number().int().nonnegative(),
  currentContactRevision: z.number().int().nonnegative(),
  isStaleSource: z.boolean(),
  isWritebackStale: z.boolean(),
  staleReason: z.string().nullable(),
  impactedDrives: z.array(ReviewerImpactedDriveSchema),
});
export type ReviewerCorrectionItem = z.infer<typeof ReviewerCorrectionItemSchema>;
