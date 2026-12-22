import { z } from 'zod';
import { JobTypeSchema } from './records.js';

export type JobType = z.infer<typeof JobTypeSchema>;

/* -------------------------------------------------------------------------- */
/* Core Task 5.1 Enums (no recruitmentCategory per A4)                        */
/* -------------------------------------------------------------------------- */

export const DriveStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'CANCELLED']);
export type DriveStatus = z.infer<typeof DriveStatusSchema>;

export const DriveRoleStatusSchema = z.enum([
  'DRAFT',
  'PUBLISHED_OPEN',
  'CLOSED',
  'CANCELLED',
]);
export type DriveRoleStatus = z.infer<typeof DriveRoleStatusSchema>;

/* Three clearly separated status axes (Task 5.1 Review Correction C) */
export const DriveRolePublicationStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'CANCELLED']);
export type DriveRolePublicationStatus = z.infer<typeof DriveRolePublicationStatusSchema>;

export const DriveRoleApplicationWindowStatusSchema = z.enum([
  'NOT_PUBLISHED',
  'OPEN',
  'EXPIRED',
  'CLOSED_MANUALLY',
  'CANCELLED',
]);
export type DriveRoleApplicationWindowStatus = z.infer<
  typeof DriveRoleApplicationWindowStatusSchema
>;

export const DriveRecruitmentStageSummarySchema = z.enum([
  'PREPARATION',
  'ACCEPTING_APPLICATIONS',
  'APPLICATIONS_CLOSED',
  'COMPLETED_ARCHIVED',
  'CANCELLED',
]);
export type DriveRecruitmentStageSummary = z.infer<typeof DriveRecruitmentStageSummarySchema>;

export const DriveDocumentCategorySchema = z.enum([
  'JD',
  'COMPENSATION_SHEET',
  'PROCESS_NOTES',
  'SUPPORTING',
  'OTHER',
]);
export type DriveDocumentCategory = z.infer<typeof DriveDocumentCategorySchema>;

export const DRIVE_DOCUMENT_CATEGORY_LABELS: Readonly<Record<DriveDocumentCategory, string>> =
  Object.freeze({
    JD: 'Job Description (PDF)',
    COMPENSATION_SHEET: 'Compensation Breakdown',
    PROCESS_NOTES: 'Process & Assessment Notes',
    SUPPORTING: 'Supporting Document',
    OTHER: 'Other Attachment',
  });

export const DriveDocumentVisibilitySchema = z.enum(['STUDENT_VISIBLE', 'INTERNAL_ONLY']);
export type DriveDocumentVisibility = z.infer<typeof DriveDocumentVisibilitySchema>;

export const DriveDocumentStatusSchema = z.enum(['ACTIVE', 'ARCHIVED']);
export type DriveDocumentStatus = z.infer<typeof DriveDocumentStatusSchema>;

export const MAX_DRIVE_PDF_BYTES = 10 * 1024 * 1024; // 10 MiB hard limit
export const MIN_DRIVE_PDF_BYTES = 64;

export function deriveRoleStatuses(params: {
  roleStatus: DriveRoleStatus;
  driveStatus: DriveStatus;
  seasonStatus: string;
  cutoffAtIso: string | null;
  nowMs: number;
}): {
  publicationStatus: DriveRolePublicationStatus;
  applicationWindowStatus: DriveRoleApplicationWindowStatus;
  recruitmentStageSummary: DriveRecruitmentStageSummary;
  canReopenByDeadlineExtension: boolean;
} {
  const seasonArchived = params.seasonStatus === 'ARCHIVED' || params.seasonStatus === 'CLOSED';
  const cutoffMs = params.cutoffAtIso ? new Date(params.cutoffAtIso).getTime() : null;
  const isCutoffFuture = cutoffMs !== null && !Number.isNaN(cutoffMs) && cutoffMs > params.nowMs;

  if (params.roleStatus === 'CANCELLED' || params.driveStatus === 'CANCELLED') {
    return {
      publicationStatus: 'CANCELLED',
      applicationWindowStatus: 'CANCELLED',
      recruitmentStageSummary: 'CANCELLED',
      canReopenByDeadlineExtension: false,
    };
  }
  if (params.roleStatus === 'DRAFT') {
    return {
      publicationStatus: 'DRAFT',
      applicationWindowStatus: 'NOT_PUBLISHED',
      recruitmentStageSummary: seasonArchived ? 'COMPLETED_ARCHIVED' : 'PREPARATION',
      canReopenByDeadlineExtension: false,
    };
  }
  if (params.roleStatus === 'CLOSED') {
    return {
      publicationStatus: 'PUBLISHED',
      applicationWindowStatus: 'CLOSED_MANUALLY',
      recruitmentStageSummary: seasonArchived ? 'COMPLETED_ARCHIVED' : 'APPLICATIONS_CLOSED',
      canReopenByDeadlineExtension: !seasonArchived,
    };
  }
  // PUBLISHED_OPEN: check authoritative clock_timestamp()
  if (isCutoffFuture && !seasonArchived) {
    return {
      publicationStatus: 'PUBLISHED',
      applicationWindowStatus: 'OPEN',
      recruitmentStageSummary: 'ACCEPTING_APPLICATIONS',
      canReopenByDeadlineExtension: false,
    };
  }
  return {
    publicationStatus: 'PUBLISHED',
    applicationWindowStatus: 'EXPIRED',
    recruitmentStageSummary: seasonArchived ? 'COMPLETED_ARCHIVED' : 'APPLICATIONS_CLOSED',
    canReopenByDeadlineExtension: !seasonArchived,
  };
}

export function deriveDriveRecruitmentStageSummary(params: {
  driveStatus: DriveStatus;
  seasonStatus: string;
  roles: ReadonlyArray<{
    applicationWindowStatus: DriveRoleApplicationWindowStatus;
    publicationStatus: DriveRolePublicationStatus;
  }>;
}): DriveRecruitmentStageSummary {
  if (params.driveStatus === 'CANCELLED') return 'CANCELLED';
  const seasonArchived = params.seasonStatus === 'ARCHIVED' || params.seasonStatus === 'CLOSED';
  if (params.roles.some((r) => r.applicationWindowStatus === 'OPEN') && !seasonArchived) {
    return 'ACCEPTING_APPLICATIONS';
  }
  if (seasonArchived) return 'COMPLETED_ARCHIVED';
  if (params.roles.length === 0 || params.roles.every((r) => r.publicationStatus === 'DRAFT')) {
    return 'PREPARATION';
  }
  if (params.roles.every((r) => r.publicationStatus === 'CANCELLED')) {
    return 'CANCELLED';
  }
  return 'APPLICATIONS_CLOSED';
}

export const DriveAssignmentScopeSchema = z.enum(['FULL_COORDINATOR', 'VIEW_ONLY']);
export type DriveAssignmentScope = z.infer<typeof DriveAssignmentScopeSchema>;

export const DriveAssignmentStatusSchema = z.enum([
  'ACTIVE',
  'LOCKED_CONFLICT_OF_INTEREST',
  'REVOKED',
]);
export type DriveAssignmentStatus = z.infer<typeof DriveAssignmentStatusSchema>;

export const JOB_TYPE_LABELS: Readonly<Record<JobType, string>> = Object.freeze({
  INTERNSHIP: 'Internship',
  INTERNSHIP_PLUS_PPO: 'Internship + PPO',
  FTE: 'Full-Time Employment (FTE)',
  INTERNSHIP_PLUS_FTE: 'Internship + FTE',
});

export const WorkModeSchema = z.enum(['ONSITE', 'HYBRID', 'REMOTE']);
export type WorkMode = z.infer<typeof WorkModeSchema>;

export const WORK_MODE_LABELS: Readonly<Record<WorkMode, string>> = Object.freeze({
  ONSITE: 'On-site',
  HYBRID: 'Hybrid',
  REMOTE: 'Remote',
});

/**
 * Three-state compensation disclosure model (Owner Decision A3):
 * - NOT_SET: missing / not entered yet (amount MUST be null; blocked when mandatory at publish)
 * - UNDISCLOSED: explicitly undisclosed by recruiter (amount MUST be null; allowed for FTE CTC & optional fields)
 * - DISCLOSED: explicitly disclosed numeric INR value >= 0.00 (incl. explicit 0.00 unpaid internship)
 */
export const CompensationDisclosureStatusSchema = z.enum([
  'NOT_SET',
  'DISCLOSED',
  'UNDISCLOSED',
]);
export type CompensationDisclosureStatus = z.infer<
  typeof CompensationDisclosureStatusSchema
>;

export const CriteriaScoreScaleSchema = z.enum(['PERCENTAGE', 'CGPA_10', 'CGPA_4']);
export type CriteriaScoreScale = z.infer<typeof CriteriaScoreScaleSchema>;

export const BacklogPolicySchema = z.enum([
  'NO_ACTIVE_BACKLOG',
  'ALLOWED',
  'UNSPECIFIED',
]);
export type BacklogPolicy = z.infer<typeof BacklogPolicySchema>;

/* -------------------------------------------------------------------------- */
/* Exact Monetary & Safe URL Helpers (zero floating-point arithmetic)         */
/* -------------------------------------------------------------------------- */

const EXACT_MONEY_RE = /^\d{1,12}(?:\.\d{1,2})?$/;

export function normalizeExactMoneyInr(raw: string): string | null {
  const cleaned = raw.trim();
  if (!EXACT_MONEY_RE.test(cleaned)) return null;
  const [intRaw, fracRaw = ''] = cleaned.split('.');
  const intNorm = (intRaw ?? '0').replace(/^0+(?=\d)/, '');
  const fracNorm = fracRaw.padEnd(2, '0');
  return `${intNorm}.${fracNorm}`;
}

export const ExactMoneyInrSchema = z
  .string()
  .trim()
  .refine((v) => EXACT_MONEY_RE.test(v), {
    message: 'Enter a non-negative INR amount with up to 2 decimal places (no commas or exponent).',
  })
  .transform((v) => normalizeExactMoneyInr(v)!);

function hasControlOrWhitespace(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || code === 0x7f) return true;
  }
  return false;
}

export function validateSafeDriveHttpsUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 2048 || hasControlOrWhitespace(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export const OptionalSafeHttpsUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v === null || v === '' ? null : v))
  .refine((v) => v === undefined || v === null || validateSafeDriveHttpsUrl(v) !== null, {
    message: 'Enter a valid https:// URL without embedded credentials or spaces.',
  })
  .transform((v) =>
    v === undefined || v === null ? v : validateSafeDriveHttpsUrl(v),
  );

const IST_INPUT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

/**
 * Converts a local IST wall-clock string (`YYYY-MM-DDTHH:mm[:ss]`, explicitly
 * tagged as UTC+05:30 regardless of browser OS timezone) to canonical UTC ISO.
 */
export function convertIstInputToUtcIso(istInput: string): string | null {
  const m = IST_INPUT_RE.exec(istInput.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s = '00'] = m;
  const isoIst = `${y}-${mo}-${d}T${h}:${mi}:${s}+05:30`;
  const dt = new Date(isoIst);
  if (Number.isNaN(dt.getTime())) return null;
  // Guard against calendar rollover (e.g. Feb 31)
  const checkIst = formatUtcIsoToIstInput(dt.toISOString(), true);
  if (checkIst !== `${y}-${mo}-${d}T${h}:${mi}:${s}`) return null;
  return dt.toISOString();
}

export function formatUtcIsoToIstInput(
  utcIso: string | null | undefined,
  includeSeconds = false,
): string {
  if (!utcIso) return '';
  const dt = new Date(utcIso);
  if (Number.isNaN(dt.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(dt);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const hh = get('hour') === '24' ? '00' : get('hour');
  const base = `${get('year')}-${get('month')}-${get('day')}T${hh}:${get('minute')}`;
  return includeSeconds ? `${base}:${get('second')}` : base;
}

/* -------------------------------------------------------------------------- */
/* Informational Display Criteria & Tentative Process Steps (never evaluated) */
/* -------------------------------------------------------------------------- */

const SCORE_THRESHOLD_RE = /^\d{1,3}(?:\.\d{1,2})?$/;

export const CriteriaScoreThresholdSchema = z
  .object({
    value: z
      .string()
      .trim()
      .refine((v) => SCORE_THRESHOLD_RE.test(v), {
        message: 'Enter a valid numeric threshold (up to 2 decimal places).',
      }),
    scale: CriteriaScoreScaleSchema,
  })
  .superRefine((val, ctx) => {
    const num = Number(val.value);
    const max = val.scale === 'PERCENTAGE' ? 100 : val.scale === 'CGPA_10' ? 10 : 4;
    if (num < 0 || num > max) {
      ctx.addIssue({
        code: 'custom',
        message: `Threshold must be between 0 and ${max} for ${val.scale}.`,
        path: ['value'],
      });
    }
  });
export type CriteriaScoreThreshold = z.infer<typeof CriteriaScoreThresholdSchema>;

export const DisplayCriteriaSchema = z.object({
  eligibleProgrammes: z.array(z.enum(['B_TECH', 'M_TECH'])).max(2).default([]),
  eligibleBranches: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  eligibleBatches: z.array(z.string().trim().min(1).max(32)).max(10).default([]),
  tenthMin: CriteriaScoreThresholdSchema.nullable().default(null),
  twelfthMin: CriteriaScoreThresholdSchema.nullable().default(null),
  ugCgpaMin: CriteriaScoreThresholdSchema.nullable().default(null),
  pgCgpaMin: CriteriaScoreThresholdSchema.nullable().default(null),
  backlogPolicy: BacklogPolicySchema.default('UNSPECIFIED'),
  otherNotes: z.string().trim().max(1000).nullable().default(null),
});
export type DisplayCriteria = z.infer<typeof DisplayCriteriaSchema>;

export const TentativeProcessStepSchema = z.object({
  title: z.string().trim().min(1).max(120),
  mode: z.string().trim().max(60).nullable().default(null),
  tentativeDate: z.string().trim().max(60).nullable().default(null),
  description: z.string().trim().max(500).nullable().default(null),
});
export type TentativeProcessStep = z.infer<typeof TentativeProcessStepSchema>;

/* -------------------------------------------------------------------------- */
/* Compensation Pair & Publish Readiness Validation (Owner Decision A3)       */
/* -------------------------------------------------------------------------- */

export interface RoleCompensationInput {
  jobType: JobType;
  ctcDisclosureStatus: CompensationDisclosureStatus;
  annualCtcInr: string | null;
  stipendDisclosureStatus: CompensationDisclosureStatus;
  monthlyStipendInr: string | null;
}

export function validateCompensationPairConsistency(
  input: RoleCompensationInput,
): string[] {
  const errors: string[] = [];
  if (input.ctcDisclosureStatus === 'DISCLOSED' && input.annualCtcInr === null) {
    errors.push('Annual CTC amount is required when Annual CTC is marked Disclosed.');
  }
  if (input.ctcDisclosureStatus !== 'DISCLOSED' && input.annualCtcInr !== null) {
    errors.push('Annual CTC amount must be empty unless Annual CTC is marked Disclosed.');
  }
  if (input.stipendDisclosureStatus === 'DISCLOSED' && input.monthlyStipendInr === null) {
    errors.push('Monthly stipend amount is required when Monthly Stipend is marked Disclosed.');
  }
  if (input.stipendDisclosureStatus !== 'DISCLOSED' && input.monthlyStipendInr !== null) {
    errors.push('Monthly stipend amount must be empty unless Monthly Stipend is marked Disclosed.');
  }
  return errors;
}

export function requiresManualEligibilityForUndisclosedFte(input: {
  jobType: JobType;
  ctcDisclosureStatus: CompensationDisclosureStatus;
}): boolean {
  return input.jobType === 'FTE' && input.ctcDisclosureStatus === 'UNDISCLOSED';
}

export function getRolePublishBlockers(params: {
  description: string;
  locations: readonly string[];
  jobType: JobType;
  ctcDisclosureStatus: CompensationDisclosureStatus;
  annualCtcInr: string | null;
  stipendDisclosureStatus: CompensationDisclosureStatus;
  monthlyStipendInr: string | null;
  cutoffAt: string | null;
  nowMs: number;
  recruiterContactEmail: string | null;
  recruiterContactPhone: string | null;
}): string[] {
  const blockers: string[] = [];

  if (!params.recruiterContactEmail?.trim() && !params.recruiterContactPhone?.trim()) {
    blockers.push('Add at least one recruiter email address or phone number before publishing.');
  }
  if (!params.description.trim()) {
    blockers.push('Add a role job description before publishing.');
  }
  if (params.locations.filter((l) => l.trim().length > 0).length === 0) {
    blockers.push('Add at least one job location before publishing.');
  }
  if (!params.cutoffAt) {
    blockers.push('Set an exact IST application deadline before publishing.');
  } else {
    const cutoffMs = new Date(params.cutoffAt).getTime();
    if (Number.isNaN(cutoffMs) || cutoffMs <= params.nowMs) {
      blockers.push('Application deadline must be strictly in the future.');
    }
  }

  blockers.push(...validateCompensationPairConsistency(params));

  switch (params.jobType) {
    case 'INTERNSHIP':
      if (params.stipendDisclosureStatus !== 'DISCLOSED' || params.monthlyStipendInr === null) {
        blockers.push('Internship roles require a disclosed monthly stipend (enter 0 for unpaid internships).');
      }
      break;
    case 'INTERNSHIP_PLUS_PPO':
      if (params.stipendDisclosureStatus !== 'DISCLOSED' || params.monthlyStipendInr === null) {
        blockers.push('Internship + PPO roles require a disclosed monthly stipend (enter 0 if unpaid); CTC is optional.');
      }
      break;
    case 'INTERNSHIP_PLUS_FTE':
      if (params.ctcDisclosureStatus !== 'DISCLOSED' || params.annualCtcInr === null) {
        blockers.push('Internship + FTE roles require a disclosed annual CTC; stipend is optional.');
      }
      break;
    case 'FTE':
      if (params.ctcDisclosureStatus === 'NOT_SET') {
        blockers.push('FTE roles require either a disclosed annual CTC or an explicit Undisclosed selection.');
      }
      break;
  }

  return blockers;
}

/* -------------------------------------------------------------------------- */
/* Request Contracts                                                          */
/* -------------------------------------------------------------------------- */

const PhoneOptionalSchema = z
  .string()
  .trim()
  .max(30)
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v === null || v === '' ? null : v))
  .refine((v) => v === undefined || v === null || /^\+?[0-9][0-9\s\-()]{5,24}$/.test(v), {
    message: 'Enter a valid recruiter phone number.',
  });

const EmailOptionalSchema = z
  .string()
  .trim()
  .max(200)
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v === null || v === '' ? null : v.toLowerCase()))
  .refine((v) => v === undefined || v === null || z.email().safeParse(v).success, {
    message: 'Enter a valid recruiter email address.',
  });

export const CreateDriveRequestSchema = z.object({
  seasonId: z.uuid(),
  driveCode: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Use letters, numbers, hyphens, or underscores only.')
    .optional(),
  companyName: z.string().trim().min(2).max(160),
  driveTitle: z.string().trim().max(180).nullable().optional(),
  companyWebsite: OptionalSafeHttpsUrlSchema,
  companyDescription: z.string().trim().max(2000).nullable().optional(),
  recruiterContactName: z.string().trim().max(120).nullable().optional(),
  recruiterContactEmail: EmailOptionalSchema,
  recruiterContactPhone: PhoneOptionalSchema,
  supportingRefUrl: OptionalSafeHttpsUrlSchema,
  timelineNotes: z.string().trim().max(1500).nullable().optional(),
  joiningDetails: z.string().trim().max(1000).nullable().optional(),
  additionalInstructions: z.string().trim().max(2000).nullable().optional(),
  allowMultipleRoles: z.boolean().default(true),
  idempotencyKey: z.string().trim().min(8).max(120).optional(),
});
export type CreateDriveRequest = z.infer<typeof CreateDriveRequestSchema>;

export const UpdateDriveRequestSchema = z.object({
  expectedVersion: z.number().int().min(1),
  companyName: z.string().trim().min(2).max(160).optional(),
  driveTitle: z.string().trim().max(180).nullable().optional(),
  companyWebsite: OptionalSafeHttpsUrlSchema,
  companyDescription: z.string().trim().max(2000).nullable().optional(),
  recruiterContactName: z.string().trim().max(120).nullable().optional(),
  recruiterContactEmail: EmailOptionalSchema,
  recruiterContactPhone: PhoneOptionalSchema,
  supportingRefUrl: OptionalSafeHttpsUrlSchema,
  timelineNotes: z.string().trim().max(1500).nullable().optional(),
  joiningDetails: z.string().trim().max(1000).nullable().optional(),
  additionalInstructions: z.string().trim().max(2000).nullable().optional(),
  allowMultipleRoles: z.boolean().optional(),
  changeReason: z.string().trim().min(5).max(500).optional(),
});
export type UpdateDriveRequest = z.infer<typeof UpdateDriveRequestSchema>;

const RoleFieldsObject = {
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(8000).default(''),
  locations: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  workMode: WorkModeSchema.nullable().optional(),
  jobType: JobTypeSchema,
  ctcDisclosureStatus: CompensationDisclosureStatusSchema.default('NOT_SET'),
  annualCtcInr: ExactMoneyInrSchema.nullable().optional(),
  stipendDisclosureStatus: CompensationDisclosureStatusSchema.default('NOT_SET'),
  monthlyStipendInr: ExactMoneyInrSchema.nullable().optional(),
  fixedCtcInr: ExactMoneyInrSchema.nullable().optional(),
  variableCtcInr: ExactMoneyInrSchema.nullable().optional(),
  bonusNotes: z.string().trim().max(1000).nullable().optional(),
  internshipDurationMonths: z.number().int().min(1).max(24).nullable().optional(),
  ppoDetails: z.string().trim().max(1000).nullable().optional(),
  eligibilitySummaryText: z.string().trim().max(2000).default(''),
  displayCriteria: DisplayCriteriaSchema.nullable().optional(),
  applicationInstructions: z.string().trim().max(2000).nullable().optional(),
  tentativeProcessSteps: z.array(TentativeProcessStepSchema).max(12).default([]),
  cutoffAtUtc: z.iso.datetime().nullable().optional(),
};

export const CreateDriveRoleRequestSchema = z
  .object({
    roleCode: z
      .string()
      .trim()
      .min(3)
      .max(48)
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/, 'Use letters, numbers, hyphens, or underscores only.')
      .optional(),
    ...RoleFieldsObject,
  })
  .superRefine((val, ctx) => {
    const errors = validateCompensationPairConsistency({
      jobType: val.jobType,
      ctcDisclosureStatus: val.ctcDisclosureStatus,
      annualCtcInr: val.annualCtcInr ?? null,
      stipendDisclosureStatus: val.stipendDisclosureStatus,
      monthlyStipendInr: val.monthlyStipendInr ?? null,
    });
    for (const msg of errors) {
      ctx.addIssue({ code: 'custom', message: msg });
    }
  });
export type CreateDriveRoleRequest = z.infer<typeof CreateDriveRoleRequestSchema>;

export const UpdateDriveRoleRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    changeReason: z.string().trim().min(5).max(500).optional(),
    title: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(8000).optional(),
    locations: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
    workMode: WorkModeSchema.nullable().optional(),
    jobType: JobTypeSchema.optional(),
    ctcDisclosureStatus: CompensationDisclosureStatusSchema.optional(),
    annualCtcInr: ExactMoneyInrSchema.nullable().optional(),
    stipendDisclosureStatus: CompensationDisclosureStatusSchema.optional(),
    monthlyStipendInr: ExactMoneyInrSchema.nullable().optional(),
    fixedCtcInr: ExactMoneyInrSchema.nullable().optional(),
    variableCtcInr: ExactMoneyInrSchema.nullable().optional(),
    bonusNotes: z.string().trim().max(1000).nullable().optional(),
    internshipDurationMonths: z.number().int().min(1).max(24).nullable().optional(),
    ppoDetails: z.string().trim().max(1000).nullable().optional(),
    eligibilitySummaryText: z.string().trim().max(2000).optional(),
    displayCriteria: DisplayCriteriaSchema.nullable().optional(),
    applicationInstructions: z.string().trim().max(2000).nullable().optional(),
    tentativeProcessSteps: z.array(TentativeProcessStepSchema).max(12).optional(),
    cutoffAtUtc: z.iso.datetime().nullable().optional(),
  });
export type UpdateDriveRoleRequest = z.infer<typeof UpdateDriveRoleRequestSchema>;

export const PublishDriveRoleRequestSchema = z.object({
  expectedVersion: z.number().int().min(1),
  confirmedReviewed: z.literal(true),
  acknowledgeUndisclosedFtePolicy: z.boolean().optional(),
});
export type PublishDriveRoleRequest = z.infer<typeof PublishDriveRoleRequestSchema>;

export const ChangeDriveRoleDeadlineRequestSchema = z.object({
  expectedVersion: z.number().int().min(1),
  newCutoffAtUtc: z.iso.datetime(),
  reason: z.string().trim().min(10, 'Provide a clear reason (at least 10 characters).').max(500),
  reopenApplications: z.boolean().optional(),
});
export type ChangeDriveRoleDeadlineRequest = z.infer<
  typeof ChangeDriveRoleDeadlineRequestSchema
>;

export const SetCommonDeadlineRequestSchema = z.object({
  newCutoffAtUtc: z.iso.datetime(),
  roleIds: z.array(z.uuid()).min(1).max(50),
  expectedVersions: z.record(z.string(), z.number().int().min(1)),
  reason: z.string().trim().min(5, 'Provide a short reason for setting the common deadline.').max(500),
  reopenClosedRoles: z.boolean().optional().default(false),
});
export type SetCommonDeadlineRequest = z.infer<typeof SetCommonDeadlineRequestSchema>;

export const UploadDriveDocumentMetaSchema = z
  .object({
    title: z.string().trim().min(2, 'Enter a document title (at least 2 characters).').max(140),
    originalFilename: z.string().trim().min(5).max(180),
    description: z.string().trim().max(500).nullable().optional(),
    category: DriveDocumentCategorySchema.default('JD'),
    visibility: DriveDocumentVisibilitySchema.default('STUDENT_VISIBLE'),
    isDriveCommon: z.boolean().default(false),
    roleIds: z.array(z.uuid()).max(50).default([]),
    changeReason: z.string().trim().max(300).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (!val.isDriveCommon && val.roleIds.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Mark the document as Drive-common or link it to at least one job role.',
        path: ['roleIds'],
      });
    }
  });
export type UploadDriveDocumentMeta = z.infer<typeof UploadDriveDocumentMetaSchema>;

export const ReplaceDriveDocumentMetaSchema = z.object({
  expectedVersion: z.number().int().min(1),
  originalFilename: z.string().trim().min(5).max(180),
  changeReason: z.string().trim().min(5, 'Provide a reason for replacing this document.').max(300),
});
export type ReplaceDriveDocumentMeta = z.infer<typeof ReplaceDriveDocumentMetaSchema>;

export const UpdateDriveDocumentRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    title: z.string().trim().min(2).max(140).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    category: DriveDocumentCategorySchema.optional(),
    visibility: DriveDocumentVisibilitySchema.optional(),
    isDriveCommon: z.boolean().optional(),
    roleIds: z.array(z.uuid()).max(50).optional(),
    changeReason: z.string().trim().max(300).optional(),
  });
export type UpdateDriveDocumentRequest = z.infer<typeof UpdateDriveDocumentRequestSchema>;

export const ArchiveDriveDocumentRequestSchema = z.object({
  expectedVersion: z.number().int().min(1),
  reason: z.string().trim().min(5, 'Provide a reason for archiving this document.').max(300),
});
export type ArchiveDriveDocumentRequest = z.infer<typeof ArchiveDriveDocumentRequestSchema>;

export const CloseDriveRoleRequestSchema = z.object({
  expectedVersion: z.number().int().min(1),
  reason: z.string().trim().min(10, 'Provide a clear reason (at least 10 characters).').max(500),
});
export type CloseDriveRoleRequest = z.infer<typeof CloseDriveRoleRequestSchema>;

export const CancelDriveOrRoleRequestSchema = z.object({
  expectedVersion: z.number().int().min(1),
  reason: z.string().trim().min(10, 'Provide a clear cancellation reason (at least 10 characters).').max(500),
  confirmedCascade: z.literal(true),
});
export type CancelDriveOrRoleRequest = z.infer<typeof CancelDriveOrRoleRequestSchema>;

export const AssignCoordinatorRequestSchema = z.object({
  userId: z.uuid(),
  scope: DriveAssignmentScopeSchema.default('FULL_COORDINATOR'),
});
export type AssignCoordinatorRequest = z.infer<typeof AssignCoordinatorRequestSchema>;

export const RevokeDriveAssignmentRequestSchema = z.object({
  reason: z.string().trim().min(5).max(500),
  allowOrphanDrive: z.boolean().optional(),
});
export type RevokeDriveAssignmentRequest = z.infer<
  typeof RevokeDriveAssignmentRequestSchema
>;

/* -------------------------------------------------------------------------- */
/* Directory Query & Response Contracts                                       */
/* -------------------------------------------------------------------------- */

export const DirectoryViewSchema = z.enum(['my', 'all', 'completed', 'historical']);
export type DirectoryView = z.infer<typeof DirectoryViewSchema>;

export const DirectorySortKeySchema = z.enum([
  'updated_at',
  'company_name',
  'season_code',
  'earliest_cutoff',
  'status',
]);
export type DirectorySortKey = z.infer<typeof DirectorySortKeySchema>;

export const ListDrivesQuerySchema = z.object({
  view: DirectoryViewSchema.default('all'),
  seasonId: z.uuid().optional(),
  search: z.string().trim().max(120).optional(),
  coordinatorUserId: z.uuid().optional(),
  jobType: JobTypeSchema.optional(),
  status: DriveStatusSchema.optional(),
  roleStatus: DriveRoleStatusSchema.optional(),
  minCtcInr: ExactMoneyInrSchema.optional(),
  maxCtcInr: ExactMoneyInrSchema.optional(),
  minStipendInr: ExactMoneyInrSchema.optional(),
  maxStipendInr: ExactMoneyInrSchema.optional(),
  cutoffBeforeUtc: z.iso.datetime().optional(),
  cutoffAfterUtc: z.iso.datetime().optional(),
  sortBy: DirectorySortKeySchema.default('updated_at'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ListDrivesQuery = z.infer<typeof ListDrivesQuerySchema>;

export interface DriveCoordinatorAssignmentView {
  id: string;
  userId: string;
  canonicalCode: string;
  fullName: string;
  userStatus: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
  scope: DriveAssignmentScope;
  status: DriveAssignmentStatus;
  isLegacyViewOnly: boolean;
  lockReason: string | null;
  assignedByName: string;
  assignedByStatus: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
  assignedAt: string;
  revokedAt: string | null;
  revokedByName: string | null;
  revokeReason: string | null;
}

export interface DriveDocumentVersionView {
  id: string;
  versionNo: number;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  sha256Hex: string;
  changeReason: string | null;
  uploadedByName: string;
  uploadedByCode: string;
  uploadedByStatus: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
  actingRoleContext: string;
  uploadedAt: string;
}

export interface DriveDocumentView {
  id: string;
  driveId: string;
  title: string;
  description: string | null;
  category: DriveDocumentCategory;
  visibility: DriveDocumentVisibility;
  isDriveCommon: boolean;
  linkedRoleIds: string[];
  linkedRoleTitles: string[];
  status: DriveDocumentStatus;
  activeVersionNo: number;
  archiveReason: string | null;
  archivedAt: string | null;
  archivedByName: string | null;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  version: number;
  versions: DriveDocumentVersionView[];
}

export interface DriveRoleDeadlineHistoryItem {
  id: string;
  revisionNo: number;
  previousCutoffAt: string | null;
  newCutoffAt: string;
  reason: string;
  changedByName: string;
  changedByCode: string;
  changedByStatus: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
  actingRoleContext: string;
  changedAt: string;
}

export interface DriveRoleRevisionItem {
  id: string;
  revisionNo: number;
  changeType: string;
  changeReason: string | null;
  changeCategories: string[];
  isMaterialChange: boolean;
  requiresReconfirmation: boolean;
  reconfirmationCutoffAt: string | null;
  linkedDocumentVersionIds: string[];
  snapshotJson: Record<string, unknown>;
  changedByName: string;
  changedByCode: string;
  changedByStatus: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
  actingRoleContext: string;
  changedAt: string;
}

export interface DriveRoleSummary {
  id: string;
  roleCode: string;
  driveId: string;
  seasonId: string;
  title: string;
  description: string;
  locations: string[];
  workMode: WorkMode | null;
  jobType: JobType;
  ctcDisclosureStatus: CompensationDisclosureStatus;
  annualCtcInr: string | null;
  stipendDisclosureStatus: CompensationDisclosureStatus;
  monthlyStipendInr: string | null;
  fixedCtcInr: string | null;
  variableCtcInr: string | null;
  bonusNotes: string | null;
  internshipDurationMonths: number | null;
  ppoDetails: string | null;
  eligibilitySummaryText: string;
  displayCriteria: DisplayCriteria | null;
  applicationInstructions: string | null;
  tentativeProcessSteps: TentativeProcessStep[];
  cutoffAt: string | null;
  deadlineRevisionNo: number;
  status: DriveRoleStatus;
  publicationStatus: DriveRolePublicationStatus;
  applicationWindowStatus: DriveRoleApplicationWindowStatus;
  recruitmentStageSummary: DriveRecruitmentStageSummary;
  canReopenByDeadlineExtension: boolean;
  existingApplicationsCount: number;
  activeRosterRevisionNo: number | null;
  publishedAt: string | null;
  closedAt: string | null;
  closeReason: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  requiresManualEligibilityAdvisory: boolean;
  publishBlockers: string[];
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface DriveDirectoryItem {
  id: string;
  driveCode: string;
  seasonId: string;
  seasonCode: string;
  seasonName: string;
  seasonStatus: string;
  companyName: string;
  driveTitle: string | null;
  allowMultipleRoles: boolean;
  status: DriveStatus;
  recruitmentStageSummary: DriveRecruitmentStageSummary;
  isAssigned: boolean;
  myAssignmentScope: DriveAssignmentScope | null;
  myAssignmentStatus: DriveAssignmentStatus | null;
  isSelfParticipant: boolean;
  canManage: boolean;
  assignedCoordinators: Array<{
    userId: string;
    canonicalCode: string;
    fullName: string;
    userStatus: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
    scope: DriveAssignmentScope;
    status: DriveAssignmentStatus;
  }>;
  roles: Array<{
    id: string;
    roleCode: string;
    title: string;
    jobType: JobType;
    status: DriveRoleStatus;
    publicationStatus: DriveRolePublicationStatus;
    applicationWindowStatus: DriveRoleApplicationWindowStatus;
    ctcDisclosureStatus: CompensationDisclosureStatus;
    annualCtcInr: string | null;
    stipendDisclosureStatus: CompensationDisclosureStatus;
    monthlyStipendInr: string | null;
    cutoffAt: string | null;
    locations: string[];
  }>;
  earliestOpenCutoffAt: string | null;
  isCompleted: boolean;
  isHistoricalSeason: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface DriveDirectoryResponse {
  items: DriveDirectoryItem[];
  total: number;
  seasons: Array<{
    id: string;
    code: string;
    name: string;
    status: string;
    startsAt: string;
    endsAt: string;
  }>;
  coordinators: Array<{
    userId: string;
    canonicalCode: string;
    fullName: string;
    userStatus: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
  }>;
  canCreateInSeasons: string[];
}

export interface CancellationImpactSummary {
  targetType: 'DRIVE' | 'ROLE';
  targetId: string;
  driveRolesAffected: number;
  applicationsToCancel: number;
  lockedApplicationsToCancel: number;
  unstartedRoundsToCancel: number;
  participationsToCancel: number;
  unsentEmailsToCancel: number;
  alreadyDispatchedEmailsKept: number;
  publishedRoundResultsPreserved: number;
  verifiedOffersPreservedAndFlagged: number;
  distinctAffectedStudents: number;
}

export interface DriveActivityItem {
  id: string;
  source: 'AUDIT' | 'ROLE_REVISION' | 'DEADLINE_HISTORY' | 'ASSIGNMENT';
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
  actorName: string;
  actorCode: string;
  actorStatus: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
  actingRoleContext: string;
  occurredAt: string;
  details: Record<string, unknown>;
}

export interface DriveDetailView {
  id: string;
  driveCode: string;
  seasonId: string;
  seasonCode: string;
  seasonName: string;
  seasonStatus: string;
  companyName: string;
  driveTitle: string | null;
  companyWebsite: string | null;
  companyDescription: string | null;
  timelineNotes: string | null;
  joiningDetails: string | null;
  additionalInstructions: string | null;
  allowMultipleRoles: boolean;
  status: DriveStatus;
  cancellationReason: string | null;
  cancelledAt: string | null;
  cancelledByName: string | null;
  createdByName: string;
  createdByCode: string;
  createdByStatus: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
  // Confidential internal-only fields (strictly NULL/omitted unless isAssigned || isAdmin)
  confidentialContactsVisible: boolean;
  recruiterContactName: string | null;
  recruiterContactEmail: string | null;
  recruiterContactPhone: string | null;
  supportingRefUrl: string | null;
  // Access & dual-role privacy flags
  isAssigned: boolean;
  myAssignmentScope: DriveAssignmentScope | null;
  myAssignmentStatus: DriveAssignmentStatus | null;
  isSelfParticipant: boolean;
  peerDataHiddenForSelfConflict: boolean;
  canManage: boolean;
  canManageDocuments: boolean;
  canAssignCoordinators: boolean;
  activeFullCoordinatorCount: number;
  recruitmentStageSummary: DriveRecruitmentStageSummary;
  roles: DriveRoleSummary[];
  documents: DriveDocumentView[];
  assignments: DriveCoordinatorAssignmentView[];
  deadlineHistory: Record<string, DriveRoleDeadlineHistoryItem[]>;
  roleRevisions: Record<string, DriveRoleRevisionItem[]>;
  activity: DriveActivityItem[];
  cancellationNotifications: Array<{
    id: string;
    businessEventId: string;
    eventType: string;
    recipientCount: number;
    inAppCount: number;
    emailCount: number;
    status: string;
    createdAt: string;
  }>;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface StaffOptionsResponse {
  seasons: Array<{
    id: string;
    code: string;
    name: string;
    status: string;
  }>;
  assignableCoordinators: Array<{
    userId: string;
    canonicalCode: string;
    fullName: string;
    institutionalEmail: string;
    seasonIds: string[];
  }>;
}
