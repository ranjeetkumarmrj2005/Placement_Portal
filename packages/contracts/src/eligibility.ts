import { z } from 'zod';

/* -------------------------------------------------------------------------- */
/* Configurable Limits & Header Mapping Profile (Standing Req #5)             */
/* -------------------------------------------------------------------------- */

export interface ExcelUploadLimits {
  maxFileBytes: number;
  maxZipEntries: number;
  maxCompressionRatio: number;
  maxUncompressedBytes: number;
  maxDataRows: number;
  maxColumns?: number;
}

export const DEFAULT_EXCEL_UPLOAD_LIMITS: Readonly<ExcelUploadLimits> = Object.freeze({
  maxFileBytes: 5 * 1024 * 1024, // 5 MiB
  maxZipEntries: 200,
  maxCompressionRatio: 50,
  maxUncompressedBytes: 50 * 1024 * 1024, // 50 MiB
  maxDataRows: 10_000,
  maxColumns: 256,
});

export const ELIGIBILITY_IMPORT_SCHEMA_VERSION = '1.0' as const;

export const ELIGIBILITY_PRIMARY_SHEET_NAME = 'ELIGIBLE_ROSTER' as const;
export const ELIGIBILITY_META_SHEET_NAME = '_HANDOFF_META' as const;

/**
 * Standardized single-role eligibility Excel header profile (docs/PLACED_HANDOFF.md §5.4).
 * Matched case-insensitively with collapsed whitespace; never relies on magic column indexes.
 */
export const ELIGIBILITY_IMPORT_HEADERS_V1 = Object.freeze({
  rollNumber: ['roll number', 'roll_number', 'roll no', 'roll_no'],
  fullName: ['full name', 'full_name', 'student name', 'name'],
  branch: ['branch', 'programme branch', 'department'],
  season: ['season', 'season code', 'season_id'],
  driveId: ['drive id', 'drive code', 'drive_id'],
  roleId: ['role id', 'role code', 'drive_role_id', 'role_id'],
  verdict: ['eligibility verdict', 'verdict', 'eligibility status'],
  reasonCode: ['placed reason code', 'reason code', 'reason_codes', 'reason'],
} as const);

export const ELIGIBILITY_TEMPLATE_COLUMNS = Object.freeze([
  'Roll Number',
  'Full Name',
  'Branch',
  'Season',
  'Drive ID',
  'Role ID',
  'Eligibility Verdict',
  'PlaceD Reason Code',
] as const);

/* -------------------------------------------------------------------------- */
/* Core Eligibility & PlaceD Handoff Enums                                    */
/* -------------------------------------------------------------------------- */

export const HandoffProducerSchema = z.enum(['MANUAL_EXCEL', 'PLACED']);
export type HandoffProducer = z.infer<typeof HandoffProducerSchema>;

export const EligibilityImportModeSchema = z.enum(['FULL_REPLACEMENT', 'INCREMENTAL']);
export type EligibilityImportMode = z.infer<typeof EligibilityImportModeSchema>;

export const HandoffRunStatusSchema = z.enum([
  'STAGED_PREVIEW',
  'APPROVED',
  'REJECTED_ERRORS',
  'SUPERSEDED',
  'NO_CHANGES_DETECTED',
]);
export type HandoffRunStatus = z.infer<typeof HandoffRunStatusSchema>;

export const HandoffVerdictSchema = z.enum(['ELIGIBLE', 'NEEDS_REVIEW', 'INELIGIBLE']);
export type HandoffVerdict = z.infer<typeof HandoffVerdictSchema>;

export const EligibilityValidationOutcomeSchema = z.enum([
  'MATCHED_ELIGIBLE',
  'DUPLICATE_IN_FILE',
  'UNKNOWN_ROLL_NUMBER',
  'MALFORMED_IDENTIFIER',
  'UNREGISTERED_OR_UNVERIFIED',
  'AMBIGUOUS_MATCH',
  'WRONG_SEASON',
  'WRONG_DRIVE',
  'WRONG_ROLE',
  'OMITTED_FROM_NEW_LIST',
  'SELF_CONFLICT_BLOCKED',
]);
export type EligibilityValidationOutcome = z.infer<
  typeof EligibilityValidationOutcomeSchema
>;

export const EligibilityValidationSeveritySchema = z.enum([
  'OK',
  'WARNING',
  'BLOCKING_ERROR',
]);
export type EligibilityValidationSeverity = z.infer<
  typeof EligibilityValidationSeveritySchema
>;

export const RosterEntryStatusSchema = z.enum([
  'ELIGIBLE_APPROVED',
  'ELIGIBLE_FLAGGED_FOR_REVIEW',
  'ELIGIBLE_REMOVED_WITH_REASON',
  'NEEDS_REVIEW',
  'INELIGIBLE_INTERNAL',
]);
export type RosterEntryStatus = z.infer<typeof RosterEntryStatusSchema>;

export const ELIGIBILITY_IMPORT_MODE_LABELS: Record<EligibilityImportMode, string> = {
  FULL_REPLACEMENT: 'Full Replacement (flag omitted students for review)',
  INCREMENTAL: 'Incremental Update (keep unlisted approved students eligible)',
};

export const HANDOFF_VERDICT_LABELS: Record<HandoffVerdict, string> = {
  ELIGIBLE: 'Eligible',
  NEEDS_REVIEW: 'Needs Review',
  INELIGIBLE: 'Not Eligible',
};

export const HANDOFF_RUN_STATUS_LABELS: Record<HandoffRunStatus, string> = {
  STAGED_PREVIEW: 'Ready for Review',
  APPROVED: 'Approved',
  REJECTED_ERRORS: 'Blocked Errors',
  SUPERSEDED: 'Superseded',
  NO_CHANGES_DETECTED: 'No Changes',
};

export const ROSTER_ENTRY_STATUS_LABELS: Record<RosterEntryStatus, string> = {
  ELIGIBLE_APPROVED: 'Eligible (Approved)',
  ELIGIBLE_FLAGGED_FOR_REVIEW: 'Omitted — Needs Review',
  ELIGIBLE_REMOVED_WITH_REASON: 'Removed with Reason',
  NEEDS_REVIEW: 'Needs Review',
  INELIGIBLE_INTERNAL: 'Not Eligible (Internal)',
};

export const VALIDATION_OUTCOME_LABELS: Record<EligibilityValidationOutcome, string> = {
  MATCHED_ELIGIBLE: 'Student record matched',
  DUPLICATE_IN_FILE: 'Duplicate in File',
  UNKNOWN_ROLL_NUMBER: 'Unknown Roll Number',
  MALFORMED_IDENTIFIER: 'Invalid / Formula Identifier',
  UNREGISTERED_OR_UNVERIFIED: 'Unregistered or Unverified',
  AMBIGUOUS_MATCH: 'Name or Branch Mismatch',
  WRONG_SEASON: 'Wrong Season',
  WRONG_DRIVE: 'Wrong Drive',
  WRONG_ROLE: 'Wrong Role',
  OMITTED_FROM_NEW_LIST: 'Omitted — Needs Review',
  SELF_CONFLICT_BLOCKED: 'Self-Impact Blocked',
};

const REASON_CODE_LABELS: Record<string, string> = {
  BACKLOG_CHECK: 'Backlog verification required',
  OFFER_LIMIT_REVIEW: 'Placement offer limit review',
  NEEDS_REVIEW: 'Needs review',
  EXPLICIT_INELIGIBLE: 'Excluded in uploaded list',
  OMITTED_FLAGGED_FOR_REVIEW: 'Omitted — review required',
  PENDING_DOC: 'Pending verification documents',
  DUPLICATE_IN_FILE: 'Duplicate roll number in file',
  UNKNOWN_ROLL_NUMBER: 'Roll number not found in cohort',
  STUDENT_WRONG_SEASON: 'Registered in a different placement season',
  NAME_MISMATCH: 'Student name mismatch',
  BRANCH_MISMATCH: 'Branch mismatch',
  REGISTRATION_NOT_VERIFIED: 'Student registration not yet verified',
  SELF_ACTION_FORBIDDEN: 'Personal record conflict blocked',
  FORMULA_NOT_ALLOWED: 'Excel formula not permitted',
  FORMULA_PREFIX_NOT_ALLOWED: 'Formula-like text prefix not permitted',
  AMBIGUOUS_NUMERIC_IDENTIFIER: 'Numeric/scientific roll number not permitted',
  INVALID_CELL_TYPE: 'Unsupported Excel cell type',
  INVALID_ROLL_FORMAT: 'Invalid roll number format',
  INVALID_VERDICT: 'Unsupported eligibility value',
  BLANK_VALUE: 'Required cell is blank',
};

/**
 * Formats internal reason codes into readable institutional prose for UI display
 * while preserving original codes in storage, API contracts, and logs.
 */
export function formatEligibilityReasonCode(raw: string | null | undefined): string {
  if (!raw) return '—';
  const parts = raw
    .split(/[,;|]/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return raw;
  return parts
    .map((part) => {
      const exact = REASON_CODE_LABELS[part.toUpperCase()];
      if (exact) return exact;
      if (/^[A-Z0-9_]+$/.test(part)) {
        const words = part.toLowerCase().replace(/_/g, ' ');
        return words.charAt(0).toUpperCase() + words.slice(1);
      }
      return part;
    })
    .join('; ');
}

export const RosterSortFieldSchema = z.enum([
  'rollNumber',
  'fullName',
  'branch',
  'status',
  'updatedAt',
]);
export type RosterSortField = z.infer<typeof RosterSortFieldSchema>;

export const RosterSortDirSchema = z.enum(['asc', 'desc']);
export type RosterSortDir = z.infer<typeof RosterSortDirSchema>;

/* -------------------------------------------------------------------------- */
/* Request & PlaceD Handoff Contract Schemas                                  */
/* -------------------------------------------------------------------------- */

export const StageEligibilityMetaSchema = z.object({
  originalFilename: z.string().trim().min(5).max(180),
  sourceRevision: z
    .string()
    .trim()
    .min(2, 'Enter a source revision label (e.g. AllDB-2026-10-01-r1).')
    .max(120),
  // A15: Optional so workbook `_HANDOFF_META.import_mode` is honored when omitted;
  // defaults to FULL_REPLACEMENT only after reading metadata when both omit it.
  importMode: EligibilityImportModeSchema.optional(),
  overrideWorkbookImportMode: z.boolean().optional().default(false),
  producer: HandoffProducerSchema.default('MANUAL_EXCEL'),
  policyRevision: z.string().trim().max(120).nullable().optional(),
  academicRegisterRev: z.number().int().min(0).max(1_000_000).nullable().optional(),
  preparedAtUtc: z.iso.datetime().nullable().optional(),
  sheetName: z.string().trim().max(80).nullable().optional(),
});
export type StageEligibilityMeta = z.infer<typeof StageEligibilityMetaSchema>;

export const ConfirmEligibilityRunRequestSchema = z
  .object({
    expectedRosterRevisionNo: z.number().int().min(0),
    previewToken: z.string().trim().min(32).max(128),
    fileSha256: z.string().regex(/^[0-9a-f]{64}$/i, 'Invalid file digest.'),
    confirmReviewed: z.literal(true),
    allowStaleOverride: z.boolean().optional().default(false),
    staleOverrideReason: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (
      val.allowStaleOverride &&
      (!val.staleOverrideReason || val.staleOverrideReason.trim().length < 10)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['staleOverrideReason'],
        message: 'Provide a clear reason (at least 10 characters) to approve a stale import.',
      });
    }
  });
export type ConfirmEligibilityRunRequest = z.infer<
  typeof ConfirmEligibilityRunRequestSchema
>;

export const DiscardEligibilityRunRequestSchema = z.object({
  reason: z.string().trim().min(5, 'Provide a brief reason (at least 5 characters).').max(300),
});
export type DiscardEligibilityRunRequest = z.infer<
  typeof DiscardEligibilityRunRequestSchema
>;

/**
 * Transport-neutral v1.0 contract shared between manual Excel imports and future
 * PlaceD automated outputs (docs/PLACED_HANDOFF.md §14.1).
 */
export const EligibilityHandoffRunV1Schema = z.object({
  schemaVersion: z.literal('1.0'),
  producer: HandoffProducerSchema,
  handoffRunCode: z.string().min(4).max(80),
  seasonCode: z.string().min(2).max(40),
  driveCode: z.string().min(2).max(60),
  roleCode: z.string().min(2).max(60),
  sourceRevision: z.string().min(2).max(120),
  academicRegisterRev: z.number().int().min(0).nullable().optional(),
  policyRevision: z.string().min(1).max(120).nullable().optional(),
  asOfUtc: z.iso.datetime(),
  payloadSha256: z.string().regex(/^[0-9a-f]{64}$/),
  entries: z.array(
    z.object({
      rollNumber: z.string().min(1).max(40),
      verdict: HandoffVerdictSchema,
      reasonCodes: z.array(z.string().min(1).max(60)).max(20).default([]),
    }),
  ),
});
export type EligibilityHandoffRunV1 = z.infer<typeof EligibilityHandoffRunV1Schema>;

export const PreviewFilterSchema = z.enum([
  'all',
  'errors',
  'warnings',
  'added',
  'retained',
  'omitted',
  'needs_review',
  'ineligible',
  'eligible',
]);
export type PreviewFilter = z.infer<typeof PreviewFilterSchema>;

/* -------------------------------------------------------------------------- */
/* Spreadsheet Safety Helper (Formula Injection Neutralization)               */
/* -------------------------------------------------------------------------- */

const FORMULA_DANGEROUS_PREFIX = /^[=+\-@\t\r]/;

export function neutralizeSpreadsheetText(raw: string): string {
  if (!raw) return '';
  return FORMULA_DANGEROUS_PREFIX.test(raw) ? `'${raw}` : raw;
}

/* -------------------------------------------------------------------------- */
/* API Response & View Interfaces                                             */
/* -------------------------------------------------------------------------- */

export interface EligibilityDiffSummary {
  totalRows: number;
  validEligibleCount: number;
  addedCount: number;
  retainedCount: number;
  omittedNeedsReviewCount: number;
  explicitNeedsReviewCount: number;
  explicitIneligibleCount: number;
  blockingErrorCount: number;
  warningCount: number;
  netNewInviteForecast: number;
  projectedApprovedRosterCount: number;
  // Explicit server-computed roster impact breakdown (Task 5.2a review refinement C)
  currentlyEligibleCount: number;
  newlyEligibleCount: number;
  retainedInFileCount: number;
  retainedUnlistedCount: number;
  retainedTotalCount: number;
  explicitlyExcludedCount: number;
  explicitlyExcludedFromApprovedCount: number;
  unresolvedCount: number;
  totalEligibleAfterApproval: number;
}

export interface EligibilityRunEntryView {
  id: string;
  rowNumber: number;
  rawRollNumber: string;
  normalizedRollNumber: string;
  uploadedFullName: string | null;
  uploadedBranch: string | null;
  matchedFullName: string | null;
  matchedBranch: string | null;
  verdict: HandoffVerdict;
  validationOutcome: EligibilityValidationOutcome;
  severity: EligibilityValidationSeverity;
  isBlocking: boolean;
  reasonCodes: string[];
  message: string;
  diffBucket: 'ADDED' | 'RETAINED' | 'OMITTED' | 'NEEDS_REVIEW' | 'INELIGIBLE' | 'ERROR';
}

export interface EligibilityRunSummaryView {
  id: string;
  handoffRunCode: string;
  producer: HandoffProducer;
  isVerifiedPlaceDHandoff: boolean;
  metadataTrustLabel: string;
  importMode: EligibilityImportMode;
  status: HandoffRunStatus;
  sourceFilename: string | null;
  sourceRevision: string;
  policyRevision: string | null;
  academicRegisterRev: number | null;
  asOfUtc: string;
  fileSha256: string | null;
  payloadSha256: string;
  expectedBaseRosterRev: number;
  staleWarning: boolean;
  staleReasons: string[];
  diff: EligibilityDiffSummary;
  errorSummary: string | null;
  stagedByName: string;
  stagedByCode: string;
  approvedByName: string | null;
  approvedAt: string | null;
  createdAt: string;
  previewToken?: string | null;
}

export interface EligibilityRunPreviewView {
  run: EligibilityRunSummaryView;
  currentRosterRevisionNo: number;
  isStaleRelativeToCurrentRoster: boolean;
  canApprove: boolean;
  approveBlockers: string[];
  selfConflictBlocked: boolean;
  totalMatchingEntries: number;
  page: number;
  pageSize: number;
  entries: EligibilityRunEntryView[];
}

export interface RosterRevisionSummaryView {
  id: string;
  revisionNo: number;
  sourceHandoffRunId: string | null;
  sourceHandoffRunCode: string | null;
  producer: HandoffProducer | null;
  importMode: EligibilityImportMode | null;
  sourceRevision: string;
  sourcePreparedAt: string;
  academicRegisterRevAtApproval: number | null;
  normalizedSetHash: string;
  approvedCount: number;
  addedCount: number;
  omittedFlaggedCount: number;
  approvedByName: string;
  approvedByCode: string;
  approvedByStatus: 'ACTIVE' | 'SUSPENDED' | 'DEACTIVATED';
  approvedAt: string;
}

export interface RosterRevisionComparisonView {
  baseRevisionNo: number | null;
  targetRevisionNo: number;
  addedRolls: string[];
  explicitlyExcludedRolls: string[];
  omittedFlaggedRolls: string[];
  heldForReviewRolls: string[];
  removedFromSetRolls: string[];
  internalClassificationsRedacted: boolean;
  unchangedCount: number;
  totalTargetMembers: number;
  page: number;
  pageSize: number;
  targetMembers: Array<{
    rollNumber: string;
    fullName: string;
    branch: string;
  }>;
}

export const STALE_REASON_LABELS: Record<string, string> = {
  ACADEMIC_SYNC: 'Academic Register Update',
  ACADEMIC_CORRECTION: 'Academic Correction Reconciled',
  OMITTED_FROM_IMPORT: 'Omitted from Full Replacement',
  OFFER_CHANGE: 'Verified Offer Update',
  PENDING_CORRECTION: 'Pending Correction Request',
};

export interface RosterEntryView {
  id: string;
  rollNumber: string;
  fullName: string;
  branch: string;
  status: RosterEntryStatus;
  sourceRegisterRev: number | null;
  latestRevisionNo: number | null;
  flagReason: string | null;
  staleSyncPending: boolean;
  staleReasonTypes: string[];
  hasExistingApplication: boolean;
  updatedAt: string;
}

export interface RoleEligibilityWorkspaceView {
  driveId: string;
  driveRoleId: string;
  roleCode: string;
  roleTitle: string;
  seasonId: string;
  seasonCode: string;
  activeRosterRevisionNo: number | null;
  uploadLimits: ExcelUploadLimits;
  canManage: boolean;
  peerDataHiddenForSelfConflict: boolean;
  isReadOnlyCrossDrive: boolean;
  counts: {
    eligibleApproved: number;
    eligibleReadyCount: number;
    staleSyncReviewCount: number;
    omittedNeedsReview: number;
    needsReview: number;
    ineligibleInternal: number;
    removedWithReason: number;
  } | null;
  rosterEntries: RosterEntryView[];
  totalRosterEntries: number;
  rosterPage: number;
  rosterPageSize: number;
  rosterSortBy: RosterSortField;
  rosterSortDir: RosterSortDir;
  revisions: RosterRevisionSummaryView[];
  stagedRuns: EligibilityRunSummaryView[];
}
