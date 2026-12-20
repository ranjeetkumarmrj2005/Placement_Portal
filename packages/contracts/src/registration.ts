import { z } from 'zod';

/**
 * Exhaustive list of authoritative, verified, or cross-scope fields that a
 * student registration draft/submit request MUST NEVER supply or overwrite.
 * API handlers reject any request containing these keys with 403 RESTRICTED_FIELD
 * and write an immutable audit event.
 */
export const RESTRICTED_REGISTRATION_FIELDS: ReadonlySet<string> = new Set([
  'userId',
  'user_id',
  'actorUserId',
  'actor_user_id',
  'seasonId',
  'season_id',
  'membershipId',
  'seasonMembershipId',
  'season_membership_id',
  'role',
  'activeRoleContext',
  'active_role_context',
  'rollNumber',
  'roll_number',
  'fullName',
  'full_name',
  'institutionalEmail',
  'institutional_email',
  'programmeType',
  'programme_type',
  'programmeBranch',
  'programme_branch',
  'registrationStatus',
  'registration_status',
  'registeredAt',
  'registered_at',
  'registrationReceiptCode',
  'registration_receipt_code',
  'registrationConfirmedAt',
  'registration_confirmed_at',
  'cgpa',
  'cgpaValue',
  'latestCgpa',
  'semesterRecords',
  'hasActiveBacklog',
  'has_active_backlog',
  'tenthPassingYear',
  'tenthScore',
  'tenthScoreScale',
  'tenthBoard',
  'twelfthPassingYear',
  'twelfthScore',
  'twelfthScoreScale',
  'twelfthBoard',
  'ugBranch',
  'ugPassingYear',
  'ugInstitutionName',
  'ugCgpa',
  'ugScoreScale',
  'postUgWorkExperience',
  'academicGaps',
  'bonafideStatus',
  'bonafide_status',
  'bonafideEvidenceRef',
  'bonafideVerifiedByUserId',
  'bonafideVerifiedAt',
  'dateOfBirth',
  'date_of_birth',
  'gender',
  'nationality',
  'isPwd',
  'is_pwd',
  'registerRevision',
  'register_revision',
  'lastSyncedAt',
  'version',
]);

export function findRestrictedRegistrationFields(body: unknown): string[] {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [];
  return Object.keys(body as Record<string, unknown>).filter((key) =>
    RESTRICTED_REGISTRATION_FIELDS.has(key),
  );
}

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::'
  ) {
    return true;
  }

  // IPv6 Unique Local (fc00::/7), Link-Local (fe80::/10), IPv4-mapped loopback/private
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe8') ||
      host.startsWith('fe9') ||
      host.startsWith('fea') ||
      host.startsWith('feb') ||
      host.startsWith('::ffff:127.') ||
      host.startsWith('::ffff:10.') ||
      host.startsWith('::ffff:192.168.') ||
      host.startsWith('::ffff:169.254.')
    ) {
      return true;
    }
  }

  const ipv4 = IPV4_RE.exec(host);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    const c = Number(ipv4[3]);
    const d = Number(ipv4[4]);
    if ([a, b, c, d].some((octet) => octet > 255)) return true;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

/**
 * Pure client/server validator for web resume URLs.
 * Never performs any server-side HTTP fetch.
 */
export function validateSafeHttpsResumeUrl(
  raw: string,
): { ok: true; value: string } | { ok: false; message: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, message: 'Enter a valid https:// web link or leave this field blank.' };
  }
  if (trimmed.length > 2048) {
    return { ok: false, message: 'Resume link must be 2,048 characters or fewer.' };
  }
  if (/\s/.test(trimmed)) {
    return { ok: false, message: 'Resume link must not contain spaces.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, message: 'Enter a complete web link starting with https://' };
  }

  if (parsed.protocol !== 'https:') {
    return { ok: false, message: 'Only secure https:// web links are permitted.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, message: 'Resume link must not include embedded credentials.' };
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return { ok: false, message: 'Local or private network links are not permitted.' };
  }

  return { ok: true, value: parsed.toString() };
}

/**
 * Normalizes a student-supplied mobile number as text (never coerced to a number).
 * Accepts a 10-digit Indian mobile number (6–9 prefix) or standard E.164 (`+...`).
 */
export function normalizeContactNumber(
  raw: string,
): { ok: true; value: string } | { ok: false; message: string } {
  const stripped = raw.trim().replaceAll(/[\s\-()]/g, '');
  if (!stripped) {
    return { ok: false, message: 'Enter your contact mobile number.' };
  }
  if (/^[6-9]\d{9}$/.test(stripped)) {
    return { ok: true, value: `+91${stripped}` };
  }
  if (/^\+[1-9]\d{7,14}$/.test(stripped)) {
    return { ok: true, value: stripped };
  }
  return {
    ok: false,
    message: 'Enter a 10-digit mobile number or an international number starting with +.',
  };
}

const PersonalEmailOptionalSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v === null || v === undefined) return null;
    const trimmed = v.trim().toLowerCase();
    return trimmed === '' ? null : trimmed;
  })
  .refine((v) => v === null || z.email().safeParse(v).success, {
    message: 'Enter a valid personal email address.',
  })
  .refine((v) => v === null || v.length <= 254, {
    message: 'Email address must be 254 characters or fewer.',
  });

const PersonalEmailRequiredSchema = z
  .string({ error: 'Enter your personal email address.' })
  .trim()
  .toLowerCase()
  .min(1, 'Enter your personal email address.')
  .max(254, 'Email address must be 254 characters or fewer.')
  .pipe(z.email({ error: 'Enter a valid personal email address.' }));

const ContactNumberOptionalSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v, ctx) => {
    if (v === null || v === undefined) return null;
    const trimmed = v.trim();
    if (trimmed === '') return null;
    const result = normalizeContactNumber(trimmed);
    if (!result.ok) {
      ctx.addIssue({ code: 'custom', message: result.message });
      return z.NEVER;
    }
    return result.value;
  });

const ContactNumberRequiredSchema = z.string({ error: 'Enter your contact mobile number.' }).transform((v, ctx) => {
  const result = normalizeContactNumber(v);
  if (!result.ok) {
    ctx.addIssue({ code: 'custom', message: result.message });
    return z.NEVER;
  }
  return result.value;
});

const PermanentAddressOptionalSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (v === null || v === undefined) return null;
    const trimmed = v.trim();
    return trimmed === '' ? null : trimmed;
  })
  .refine((v) => v === null || v.length <= 500, {
    message: 'Permanent address must be 500 characters or fewer.',
  });

const ResumeUrlOptionalSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((v, ctx) => {
    if (v === null || v === undefined) return null;
    const trimmed = v.trim();
    if (trimmed === '') return null;
    const result = validateSafeHttpsResumeUrl(trimmed);
    if (!result.ok) {
      ctx.addIssue({ code: 'custom', message: result.message });
      return z.NEVER;
    }
    return result.value;
  });

export const RegistrationDraftSaveRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    personalEmail: PersonalEmailOptionalSchema,
    contactNumber: ContactNumberOptionalSchema,
    permanentAddress: PermanentAddressOptionalSchema,
    currentResumeUrl: ResumeUrlOptionalSchema,
  })
  .strict();
export type RegistrationDraftSaveRequest = z.infer<
  typeof RegistrationDraftSaveRequestSchema
>;

export const RegistrationSubmitRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    idempotencyKey: z
      .string({ error: 'Submission reference is missing.' })
      .trim()
      .min(16)
      .max(128)
      .regex(/^[A-Za-z0-9_-]+$/, 'Invalid submission reference format.'),
    personalEmail: PersonalEmailRequiredSchema,
    contactNumber: ContactNumberRequiredSchema,
    permanentAddress: PermanentAddressOptionalSchema,
    currentResumeUrl: ResumeUrlOptionalSchema,
    confirmedAccurate: z.literal(true, {
      error: 'Please confirm that you reviewed your institutional record and contact details.',
    }),
  })
  .strict();
export type RegistrationSubmitRequest = z.infer<
  typeof RegistrationSubmitRequestSchema
>;

/**
 * Deterministic canonical JSON payload for submission idempotency hashing
 * (browser- and Node-safe; SHA-256 itself runs inside apps/api).
 */
export function canonicalizeRegistrationSubmissionPayload(input: {
  seasonId: string;
  userId: string;
  personalEmail: string;
  contactNumber: string;
  permanentAddress: string | null;
  currentResumeUrl: string | null;
  confirmedAccurate: true;
}): string {
  return JSON.stringify({
    seasonId: input.seasonId,
    userId: input.userId,
    personalEmail: input.personalEmail.trim().toLowerCase(),
    contactNumber: input.contactNumber.trim(),
    permanentAddress: input.permanentAddress ? input.permanentAddress.trim() : null,
    currentResumeUrl: input.currentResumeUrl ? input.currentResumeUrl.trim() : null,
    confirmedAccurate: input.confirmedAccurate,
  });
}

export const SeasonStatusSchema = z.enum(['DRAFT', 'OPEN', 'ARCHIVING', 'ARCHIVED']);
export const RegistrationStatusSchema = z.enum([
  'COHORT_PRELOADED',
  'DRAFT',
  'VERIFIED_ACTIVE',
  'PENDING_VERIFY',
]);
export const ProgrammeTypeSchema = z.enum(['B_TECH', 'M_TECH']);
export const ScoreScaleSchema = z.enum(['PERCENTAGE', 'CGPA_10', 'CGPA_4']);
export const BonafideStatusSchema = z.enum([
  'NOT_SUBMITTED',
  'PENDING_REVIEW',
  'VERIFIED',
  'REJECTED',
]);

export const StudentSeasonSummarySchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  status: SeasonStatusSchema,
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  registrationStatus: z.union([RegistrationStatusSchema, z.literal('NOT_IN_COHORT')]),
});
export type StudentSeasonSummary = z.infer<typeof StudentSeasonSummarySchema>;

export const SemesterRecordSummarySchema = z.object({
  programmeType: ProgrammeTypeSchema,
  semesterNumber: z.number().int().min(1).max(10),
  cgpaValue: z.string(),
  isLatest: z.boolean(),
  registerRevision: z.number().int().min(1),
  verifiedAt: z.iso.datetime(),
});

/**
 * Minimal immutable point-in-time snapshot captured at season registration submit.
 * Intentionally stores `permanentAddressProvided` boolean instead of duplicating
 * raw permanent address text, and freezes `submittedResumeUrl` separately from
 * later profile resume updates (`Task 4.4`) or academic corrections (`Task 4.3`).
 */
export const RegistrationSubmissionSnapshotSchema = z.object({
  snapshotVersion: z.literal(1),
  rollNumber: z.string(),
  fullName: z.string(),
  programmeType: ProgrammeTypeSchema,
  programmeBranch: z.string(),
  latestCgpa: z.string().nullable(),
  latestSemesterNumber: z.number().int().nullable(),
  hasActiveBacklog: z.boolean().nullable(),
  registerRevisionAtSubmit: z.number().int().nonnegative(),
  bonafideStatusAtSubmit: BonafideStatusSchema,
  registrationStatusAtSubmit: RegistrationStatusSchema,
  personalEmail: z.string(),
  contactNumber: z.string(),
  permanentAddressProvided: z.boolean(),
  submittedResumeUrl: z.string().nullable(),
  reviewAcknowledged: z.literal(true),
  reviewAcknowledgedAt: z.iso.datetime(),
});
export type RegistrationSubmissionSnapshot = z.infer<
  typeof RegistrationSubmissionSnapshotSchema
>;

export const RegistrationReceiptSchema = z.object({
  membershipId: z.uuid(),
  seasonId: z.uuid(),
  seasonCode: z.string(),
  seasonName: z.string(),
  registrationStatus: RegistrationStatusSchema,
  receiptCode: z.string().nullable(),
  registeredAt: z.iso.datetime().nullable(),
  confirmedAt: z.iso.datetime().nullable(),
  submittedSnapshot: RegistrationSubmissionSnapshotSchema.nullable(),
  version: z.number().int().min(1),
  idempotentReplay: z.boolean(),
});
export type RegistrationReceipt = z.infer<typeof RegistrationReceiptSchema>;

export const SeasonRegistrationViewSchema = z.object({
  season: z.object({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
    status: SeasonStatusSchema,
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
  }),
  cohortStatus: z.enum(['PRELOADED', 'NOT_IN_COHORT']),
  authoritative: z
    .object({
      fullName: z.string(),
      institutionalEmail: z.string(),
      rollNumber: z.string(),
      programmeType: ProgrammeTypeSchema,
      programmeBranch: z.string(),
      latestCgpa: z.string().nullable(),
      latestSemesterNumber: z.number().int().nullable(),
      semesterRecords: z.array(SemesterRecordSummarySchema),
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
      registerRevision: z.number().int().nonnegative(),
      lastSyncedAt: z.iso.datetime().nullable(),
    })
    .nullable(),
  verification: z
    .object({
      bonafideStatus: BonafideStatusSchema,
      bonafideVerifiedAt: z.iso.datetime().nullable(),
      dateOfBirth: z.string().nullable(),
      gender: z.string().nullable(),
      nationality: z.string().nullable(),
      isPwd: z.boolean().nullable(),
    })
    .nullable(),
  studentEditable: z
    .object({
      personalEmail: z.string().nullable(),
      contactNumber: z.string().nullable(),
      permanentAddress: z.string().nullable(),
      currentResumeUrl: z.string().nullable(),
    })
    .nullable(),
  workflow: z
    .object({
      membershipId: z.uuid(),
      registrationStatus: RegistrationStatusSchema,
      version: z.number().int().min(1),
      draftSavedAt: z.iso.datetime().nullable(),
      registeredAt: z.iso.datetime().nullable(),
      confirmedAt: z.iso.datetime().nullable(),
      receiptCode: z.string().nullable(),
      submittedSnapshot: RegistrationSubmissionSnapshotSchema.nullable(),
      canEditDraft: z.boolean(),
      canSubmit: z.boolean(),
    })
    .nullable(),
});
export type SeasonRegistrationView = z.infer<typeof SeasonRegistrationViewSchema>;
