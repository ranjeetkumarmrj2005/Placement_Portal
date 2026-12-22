import { z } from 'zod';

/* -------------------------------------------------------------------------- */
/* Standardized Bulk Academic Register Sync Contract (Task 5.2b / PM-14)      */
/* Maps strictly to authoritative fields in docs/PLACED_HANDOFF.md §§2.1–2.2  */
/* -------------------------------------------------------------------------- */

/**
 * Centralized technical & validation bounds for Bulk Academic Register Sync (A17).
 * Institutional policy rules remain strictly external / PENDING CONFIRMATION (Q03/Q11).
 */
export const ACADEMIC_VALIDATION_BOUNDS = Object.freeze({
  minPassingYear: 1995,
  maxPassingYearOffset: 2,
  minSemester: 1,
  maxSemester: 10,
  minAcademicGaps: 0,
  maxAcademicGaps: 20,
  maxCgpa10: 10,
  maxCgpa4: 4,
  maxPercentage: 100,
  maxFieldLength: 200,
  maxShortFieldLength: 120,
  maxSourceRevisionLength: 120,
  workerTimeoutMs: 15_000,
  chunkInsertSize: 500,
});

export const REGISTER_SYNC_SCHEMA_VERSION = '1.0' as const;
export const REGISTER_SYNC_PRIMARY_SHEET_NAME = 'ACADEMIC_REGISTER' as const;
export const REGISTER_SYNC_META_SHEET_NAME = '_REGISTER_META' as const;

export const REGISTER_SYNC_HEADERS_V1 = Object.freeze({
  rollNumber: ['roll number', 'roll_number', 'roll no', 'roll_no'],
  fullName: ['full name', 'full_name', 'student name', 'name'],
  programmeBranch: ['branch', 'programme branch', 'programme_branch', 'department'],
  semesterNumber: ['latest semester', 'semester number', 'semester_number', 'semester', 'sem'],
  semesterCgpa: [
    'semester cgpa',
    'cgpa',
    'cgpa value',
    'cgpa_value',
    'cgpa (upto 6th semester)',
    'cgpa (upto 2nd semester)',
  ],
  hasActiveBacklog: ['active backlog', 'any active backlog?', 'has_active_backlog', 'backlog'],
  tenthPassingYear: ['10th passing year', 'tenth passing year', 'tenth_passing_year'],
  tenthScore: ['10th score', '10th percentage/cgpa', 'tenth score', 'tenth_score'],
  tenthScoreScale: ['10th score scale', 'tenth score scale', 'tenth_score_scale'],
  tenthBoard: ['10th board', 'tenth board', 'tenth_board'],
  twelfthPassingYear: ['12th passing year', 'twelfth passing year', 'twelfth_passing_year'],
  twelfthScore: ['12th score', '12th percentage/cgpa', 'twelfth score', 'twelfth_score'],
  twelfthScoreScale: ['12th score scale', 'twelfth score scale', 'twelfth_score_scale'],
  twelfthBoard: ['12th board', 'twelfth board', 'twelfth_board'],
  isPwd: ['is pwd?', 'is pwd', 'pwd', 'is_pwd'],
  // M.Tech-only verified prior-UG & gap fields (programme_type = M_TECH; never current B.Tech CGPA)
  ugBranch: [
    'prior b.tech branch',
    'prior b.tech branch (m.tech)',
    'b.tech branch',
    'btech branch',
    'ug branch',
    'ug_branch',
  ],
  ugPassingYear: [
    'prior b.tech passing year',
    'prior b.tech passing year (m.tech)',
    'b.tech passing year',
    'btech passing year',
    'ug passing year',
    'ug_passing_year',
  ],
  ugInstitutionName: [
    'prior b.tech institution name',
    'prior b.tech institution name (m.tech)',
    'b.tech institution name',
    'btech institution name',
    'ug institution name',
    'ug_institution_name',
  ],
  ugCgpa: [
    'prior b.tech cgpa',
    'prior b.tech cgpa (m.tech)',
    'prior b.tech cgpa (m.tech only)',
    'b.tech. cgpa',
    'b.tech cgpa',
    'btech cgpa',
    'ug cgpa',
    'ug_cgpa',
  ],
  ugScoreScale: [
    'prior b.tech score scale',
    'prior b.tech score scale (m.tech)',
    'b.tech score scale',
    'btech score scale',
    'ug score scale',
    'ug_score_scale',
  ],
  postUgWorkExperience: [
    'any work experience after graduation?',
    'post-ug work experience',
    'post_ug_work_experience',
    'work experience',
  ],
  academicGaps: ['academic gaps', 'academic_gaps'],
} as const);

export type RegisterSyncColumnKey = keyof typeof REGISTER_SYNC_HEADERS_V1;

export const REGISTER_SYNC_TEMPLATE_COLUMNS = Object.freeze([
  'Roll Number',
  'Full Name',
  'Branch',
  'Latest Semester',
  'Semester CGPA',
  'Active Backlog',
  '10th Passing Year',
  '10th Score',
  '10th Score Scale',
  '10th Board',
  '12th Passing Year',
  '12th Score',
  '12th Score Scale',
  '12th Board',
  'Is PwD',
  'Prior B.Tech Branch',
  'Prior B.Tech Passing Year',
  'Prior B.Tech Institution Name',
  'Prior B.Tech CGPA',
  'Prior B.Tech Score Scale',
  'Post-UG Work Experience',
  'Academic Gaps',
] as const);

/**
 * PlaceD-derived read-only headers explicitly rejected if present in an Academic
 * Register Sync workbook (preserves strict PlaceMD–PlaceD separation).
 */
export const PLACED_DERIVED_FORBIDDEN_HEADERS = Object.freeze([
  'min elligible ctc',
  'min eligible ctc',
  'legacy_min_eligible_ctc_raw',
  'blocking',
  'non blocking',
  'blocking_offer_raw',
  'non_blocking_offer_raw',
  'elligible for internship ?',
  'eligible for internship ?',
  'eligible for internship',
  'eligible_for_internship_raw',
  'blocked due to offer limit reached',
  'blocked_offer_limit_raw',
  'eligibility verdict',
  'eligibility status',
  'verdict',
  'placed reason code',
] as const);

/**
 * Protected / non-register headers rejected from Academic Register Sync.
 */
export const UNAUTHORIZED_REGISTER_HEADERS = Object.freeze([
  'email address',
  'college email id',
  'institutional email',
  'personal email id',
  'personal email',
  'contact number',
  'phone',
  'date of birth',
  'dob',
  'gender',
  'nationality',
  'permanent address',
  'resume link',
  'resume url',
  'bonafide status',
  'verified offer',
  'offer ctc',
  'role',
  'admin',
  'password',
  'season',
  'drive id',
  'role id',
] as const);

export const MTECH_ONLY_REGISTER_FIELDS: ReadonlySet<RegisterSyncColumnKey> = new Set([
  'ugBranch',
  'ugPassingYear',
  'ugInstitutionName',
  'ugCgpa',
  'ugScoreScale',
  'postUgWorkExperience',
  'academicGaps',
]);

/* -------------------------------------------------------------------------- */
/* Enums & Friendly Institutional Labels                                      */
/* -------------------------------------------------------------------------- */

export const RegisterSyncBatchStatusSchema = z.enum([
  'STAGED_PREVIEW',
  'CONFIRMED',
  'REJECTED',
  'CANCELLED',
]);
export type RegisterSyncBatchStatus = z.infer<typeof RegisterSyncBatchStatusSchema>;

export const RegisterSyncValidationOutcomeSchema = z.enum([
  'MATCHED_CHANGED',
  'MATCHED_UNCHANGED',
  'DUPLICATE_IN_FILE',
  'UNKNOWN_ROLL_NUMBER',
  'WRONG_SEASON',
  'MALFORMED_IDENTIFIER',
  'AMBIGUOUS_MATCH',
  'INVALID_VALUE',
  'MISSING_SCORE_SCALE',
  'PROGRAMME_FIELD_NOT_APPLICABLE',
  'CORRECTION_CONFLICT',
  'SELF_CONFLICT_BLOCKED',
]);
export type RegisterSyncValidationOutcome = z.infer<
  typeof RegisterSyncValidationOutcomeSchema
>;

export const RegisterSyncSeveritySchema = z.enum(['OK', 'WARNING', 'BLOCKING_ERROR']);
export type RegisterSyncSeverity = z.infer<typeof RegisterSyncSeveritySchema>;

export const RegisterSyncPreviewFilterSchema = z.enum([
  'all',
  'changed',
  'unchanged',
  'errors',
  'conflicts',
  'warnings',
]);
export type RegisterSyncPreviewFilter = z.infer<typeof RegisterSyncPreviewFilterSchema>;

export const RegisterSyncSortFieldSchema = z.enum([
  'rowNumber',
  'rollNumber',
  'fullName',
  'outcome',
]);
export type RegisterSyncSortField = z.infer<typeof RegisterSyncSortFieldSchema>;

export const REGISTER_SYNC_BATCH_STATUS_LABELS: Record<RegisterSyncBatchStatus, string> = {
  STAGED_PREVIEW: 'Ready for Review',
  CONFIRMED: 'Applied',
  REJECTED: 'Blocked Errors',
  CANCELLED: 'Cancelled',
};

export const REGISTER_SYNC_OUTCOME_LABELS: Record<RegisterSyncValidationOutcome, string> = {
  MATCHED_CHANGED: 'Record Changed',
  MATCHED_UNCHANGED: 'No Change',
  DUPLICATE_IN_FILE: 'Duplicate in File',
  UNKNOWN_ROLL_NUMBER: 'Unknown Roll Number',
  WRONG_SEASON: 'Wrong Season',
  MALFORMED_IDENTIFIER: 'Invalid / Formula Value',
  AMBIGUOUS_MATCH: 'Name Mismatch',
  INVALID_VALUE: 'Invalid Field Value',
  MISSING_SCORE_SCALE: 'Missing Score Scale',
  PROGRAMME_FIELD_NOT_APPLICABLE: 'M.Tech Field on B.Tech',
  CORRECTION_CONFLICT: 'Open Correction Conflict',
  SELF_CONFLICT_BLOCKED: 'Self-Impact Blocked',
};

export const REGISTER_FIELD_LABELS: Record<string, string> = {
  programme_branch: 'Branch',
  semester_cgpa: 'Semester CGPA',
  has_active_backlog: 'Active Backlog',
  tenth_passing_year: '10th Passing Year',
  tenth_score: '10th Score',
  tenth_board: '10th Board',
  twelfth_passing_year: '12th Passing Year',
  twelfth_score: '12th Score',
  twelfth_board: '12th Board',
  is_pwd: 'PwD Status',
  ug_branch: 'Prior B.Tech Branch (M.Tech only)',
  ug_passing_year: 'Prior B.Tech Passing Year (M.Tech only)',
  ug_institution_name: 'Prior B.Tech Institution (M.Tech only)',
  ug_cgpa: 'Prior B.Tech CGPA (M.Tech only)',
  post_ug_work_experience: 'Work Experience',
  academic_gaps: 'Academic Gaps',
};

/* -------------------------------------------------------------------------- */
/* Request Schemas                                                            */
/* -------------------------------------------------------------------------- */

export const StageRegisterSyncMetaSchema = z.object({
  seasonId: z.uuid(),
  originalFilename: z.string().trim().min(5).max(180),
  sourceRevision: z
    .string()
    .trim()
    .min(2, 'Enter a source revision label (e.g. Academic-2026-27-r1).')
    .max(120),
  academicRegisterRev: z.number().int().min(0).max(1_000_000).nullable().optional(),
  preparedAtUtc: z.iso.datetime().nullable().optional(),
  sheetName: z.string().trim().max(80).nullable().optional(),
});
export type StageRegisterSyncMeta = z.infer<typeof StageRegisterSyncMetaSchema>;

export const ConfirmRegisterSyncRequestSchema = z
  .object({
    seasonId: z.uuid(),
    expectedBaseRevision: z.number().int().min(0),
    previewToken: z.string().trim().min(32).max(128),
    fileSha256: z.string().regex(/^[0-9a-f]{64}$/i, 'Invalid file digest.'),
    confirmReviewed: z.literal(true),
    // A02: Separate explicit stale-source override requiring a documented reason.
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
        message: 'Provide a clear reason (at least 10 characters) to apply a known stale academic source.',
      });
    }
  });
export type ConfirmRegisterSyncRequest = z.infer<typeof ConfirmRegisterSyncRequestSchema>;

export const CancelRegisterSyncRequestSchema = z.object({
  reason: z.string().trim().min(5, 'Provide a brief reason (at least 5 characters).').max(300),
});
export type CancelRegisterSyncRequest = z.infer<typeof CancelRegisterSyncRequestSchema>;

/* -------------------------------------------------------------------------- */
/* View Interfaces                                                            */
/* -------------------------------------------------------------------------- */

export interface RegisterFieldDiff {
  fieldName: string;
  label: string;
  semesterNumber: number | null;
  previousDisplay: string;
  proposedDisplay: string;
  previousValue: string | null;
  previousScale: string | null;
  proposedValue: string;
  proposedScale: string | null;
}

export interface RegisterSyncSummaryCounts {
  totalRows: number;
  matchedStudents: number;
  changedStudents: number;
  unchangedStudents: number;
  omittedUntouchedCount: number;
  blockingErrorCount: number;
  conflictCount: number;
  warningCount: number;
  selfConflictCount: number;
  totalFieldChanges: number;
  affectedStudentsWithActiveDrives: number;
  affectedDrivesCount: number;
  affectedRolesCount: number;
}

export interface RegisterSyncAffectedDriveView {
  driveId: string;
  driveCode: string;
  companyName: string;
  roles: Array<{
    roleId: string;
    roleCode: string;
    title: string;
    status: string;
    affectedStudentsCount: number;
  }>;
}

export interface RegisterSyncBatchSummaryView {
  id: string;
  batchCode: string;
  seasonId: string;
  seasonCode: string;
  sourceFilename: string | null;
  sourceRevision: string;
  academicRegisterRev: number | null;
  asOfUtc: string | null;
  fileSha256: string;
  expectedBaseRevision: number;
  status: RegisterSyncBatchStatus;
  staleWarning: boolean;
  externalSourceRegressed: boolean;
  staleOverrideApplied: boolean;
  staleOverrideReason: string | null;
  staleReasons: string[];
  errorSummary: string | null;
  counts: RegisterSyncSummaryCounts;
  appliedCounts: RegisterSyncSummaryCounts | null;
  stagedByName: string;
  stagedByCode: string;
  confirmedByName: string | null;
  confirmedAt: string | null;
  rejectedReason: string | null;
  createdAt: string;
  previewToken: string | null;
}

export interface RegisterSyncEntryView {
  id: string;
  rowNumber: number;
  rawRollNumber: string;
  normalizedRollNumber: string;
  uploadedFullName: string | null;
  matchedFullName: string | null;
  matchedBranch: string | null;
  programmeType: 'B_TECH' | 'M_TECH' | null;
  validationOutcome: RegisterSyncValidationOutcome;
  severity: RegisterSyncSeverity;
  isBlocking: boolean;
  hasChanges: boolean;
  hasCorrectionConflict: boolean;
  diffs: RegisterFieldDiff[];
  conflictCorrectionIds: string[];
  affectedRolesCount: number;
  message: string;
  reasonCodes: string[];
}

export interface RegisterSyncPreviewView {
  batch: RegisterSyncBatchSummaryView;
  currentSeasonMaxRevision: number;
  currentSeasonAcademicChangeSeq: number;
  isStaleRelativeToLiveRegister: boolean;
  affectedDrivesChanged: boolean;
  staleRowsSummary: string[];
  canConfirm: boolean;
  confirmBlockers: string[];
  selfConflictBlocked: boolean;
  affectedDrives: RegisterSyncAffectedDriveView[];
  totalMatchingEntries: number;
  page: number;
  pageSize: number;
  sortBy: RegisterSyncSortField;
  sortDir: 'asc' | 'desc';
  entries: RegisterSyncEntryView[];
}

export interface RegisterSyncSeasonOption {
  id: string;
  code: string;
  name: string;
  status: string;
  studentCount: number;
  maxRegisterRevision: number;
  academicChangeSeq: number;
  openCorrectionCount: number;
}

export interface RegisterSyncWorkspaceView {
  seasons: RegisterSyncSeasonOption[];
  selectedSeason: RegisterSyncSeasonOption | null;
  uploadLimits: {
    maxFileBytes: number;
    maxZipEntries: number;
    maxCompressionRatio: number;
    maxUncompressedBytes: number;
    maxDataRows: number;
  };
  batches: RegisterSyncBatchSummaryView[];
}
