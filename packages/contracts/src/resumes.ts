import { z } from 'zod';
import {
  ProgrammeTypeSchema,
  RegistrationStatusSchema,
  SeasonStatusSchema,
  validateSafeHttpsResumeUrl,
} from './registration.js';

export const ResumeLinkTypeSchema = z.enum([
  'GOOGLE_DRIVE_FILE',
  'GOOGLE_DOCS',
  'GOOGLE_DRIVE_FOLDER',
  'DIRECT_PDF_URL',
  'OTHER_HTTPS_LINK',
  'CLEARED',
]);
export type ResumeLinkType = z.infer<typeof ResumeLinkTypeSchema>;

export const ResumeChangeSourceSchema = z.enum([
  'REGISTRATION_DRAFT',
  'REGISTRATION_SUBMIT',
  'PROFILE_UPDATE',
  'PROFILE_CLEARED',
  'SEED_BACKFILL',
]);
export type ResumeChangeSource = z.infer<typeof ResumeChangeSourceSchema>;

export const RESTRICTED_RESUME_FIELDS: ReadonlySet<string> = new Set([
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
  'registrationStatus',
  'registration_status',
  'registrationReceiptCode',
  'registration_receipt_code',
  'registrationReceiptSnapshot',
  'registration_receipt_snapshot',
  'submittedResumeUrl',
  'submitted_resume_url',
  'version',
  'versionNumber',
  'version_number',
  'linkType',
  'link_type',
  'changeSource',
  'change_source',
]);

export function findRestrictedResumeFields(body: unknown): string[] {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [];
  return Object.keys(body as Record<string, unknown>).filter((key) =>
    RESTRICTED_RESUME_FIELDS.has(key),
  );
}

export interface ResumeLinkClassification {
  linkType: ResumeLinkType;
  label: string;
  hostname: string | null;
  pathPreview: string | null;
  tone: 'teal' | 'info' | 'warning' | 'neutral';
  advisory: string;
  previewAdvisory: string;
  isFolder: boolean;
  isEditableDoc: boolean;
}

/**
 * Classifies a validated `https://` resume URL without performing any server-side
 * fetch and without falsely treating folders, Google Docs, or Drive links as
 * verified immutable PDFs (`Q14` remains pending confirmation).
 */
export function classifyResumeLink(rawUrl: string | null | undefined): ResumeLinkClassification {
  if (!rawUrl || !rawUrl.trim()) {
    return {
      linkType: 'CLEARED',
      label: 'No Link Saved',
      hostname: null,
      pathPreview: null,
      tone: 'neutral',
      advisory: 'Add a secure https:// link so it is ready for future drive applications.',
      previewAdvisory: 'Enter a secure https:// link to preview how it will be classified before saving.',
      isFolder: false,
      isEditableDoc: false,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return {
      linkType: 'OTHER_HTTPS_LINK',
      label: 'Invalid Link',
      hostname: null,
      pathPreview: null,
      tone: 'warning',
      advisory: 'This web address could not be parsed. Replace it with a valid https:// link.',
      previewAdvisory: 'This web address could not be parsed. Replace it with a valid https:// link before saving.',
      isFolder: false,
      isEditableDoc: false,
    };
  }

  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname || '/';
  const shortPath = path.length > 56 ? `${path.slice(0, 53)}...` : path;

  // Exact hostname matching only — prevents `evil-drive.google.com` spoofing
  if (
    host === 'drive.google.com' &&
    /^\/drive\/(?:u\/\d+\/)?folders\/[^/]+/i.test(path)
  ) {
    return {
      linkType: 'GOOGLE_DRIVE_FOLDER',
      label: 'Google Drive Folder',
      hostname: host,
      pathPreview: shortPath,
      tone: 'warning',
      advisory:
        'This points to a folder, not an individual resume PDF. Confirm recruiters can identify the exact file and have viewing permission.',
      previewAdvisory:
        'Folder link detected (not saved yet). This points to a folder rather than an individual PDF; confirm recruiters can identify the exact file and have viewing permission.',
      isFolder: true,
      isEditableDoc: false,
    };
  }

  if (
    host === 'drive.google.com' &&
    (/^\/file\/d\/[^/]+/i.test(path) ||
      (path.toLowerCase() === '/open' && parsed.searchParams.has('id')) ||
      (path.toLowerCase() === '/uc' && parsed.searchParams.has('id')))
  ) {
    return {
      linkType: 'GOOGLE_DRIVE_FILE',
      label: 'Google Drive File',
      hostname: host,
      pathPreview: shortPath,
      tone: 'teal',
      advisory:
        'External Drive file link saved. File type, contents, and recruiter viewing permission cannot be verified automatically.',
      previewAdvisory:
        'External Drive file link detected (not saved yet). File type, contents, and recruiter viewing permission cannot be verified automatically.',
      isFolder: false,
      isEditableDoc: false,
    };
  }

  if (host === 'docs.google.com' && /^\/document\/d\/[^/]+/i.test(path)) {
    return {
      linkType: 'GOOGLE_DOCS',
      label: 'Google Docs Document',
      hostname: host,
      pathPreview: shortPath,
      tone: 'warning',
      advisory:
        'This links to an editable document rather than a frozen PDF. Verify sharing permissions and use a PDF link if a drive requires it.',
      previewAdvisory:
        'Editable document link detected (not saved yet). Consider using a PDF link if a drive requires it, and verify sharing permissions.',
      isFolder: false,
      isEditableDoc: true,
    };
  }

  if (/\.pdf$/i.test(path)) {
    return {
      linkType: 'DIRECT_PDF_URL',
      label: 'PDF Web Link',
      hostname: host,
      pathPreview: shortPath,
      tone: 'teal',
      advisory:
        'Direct PDF web link saved. External file contents can still be replaced or removed outside this portal.',
      previewAdvisory:
        'Direct PDF web link detected (not saved yet). External file contents can still be replaced or removed outside this portal.',
      isFolder: false,
      isEditableDoc: false,
    };
  }

  return {
    linkType: 'OTHER_HTTPS_LINK',
    label: 'External Web Link',
    hostname: host,
    pathPreview: shortPath,
    tone: 'info',
    advisory:
      'External link saved. Confirm it opens your latest resume and that recruiters can view it without extra access requests.',
    previewAdvisory:
      'External link detected (not saved yet). Confirm it opens your latest resume and that recruiters can view it without extra access requests.',
    isFolder: false,
    isEditableDoc: false,
  };
}

export const UpdateResumeLinkRequestSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    idempotencyKey: z
      .string({ error: 'Submission reference is missing.' })
      .trim()
      .min(16)
      .max(128)
      .regex(/^[A-Za-z0-9_-]+$/, 'Invalid submission reference format.'),
    resumeUrl: z.union([z.string(), z.null()]).transform((v, ctx) => {
      if (v === null) return null;
      const trimmed = v.trim();
      if (!trimmed) return null;
      const check = validateSafeHttpsResumeUrl(trimmed);
      if (!check.ok) {
        ctx.addIssue({ code: 'custom', message: check.message });
        return z.NEVER;
      }
      return check.value;
    }),
    displayLabel: z
      .union([z.string(), z.null(), z.undefined()])
      .transform((v) => {
        if (v === null || v === undefined) return null;
        const trimmed = v.trim();
        return trimmed === '' ? null : trimmed;
      })
      .refine((v) => v === null || v.length <= 80, {
        message: 'Label must be 80 characters or fewer.',
      }),
  })
  .strict();
export type UpdateResumeLinkRequest = z.infer<typeof UpdateResumeLinkRequestSchema>;

export function canonicalizeResumePayload(input: {
  seasonId: string;
  userId: string;
  resumeUrl: string | null;
  displayLabel: string | null;
}): string {
  return JSON.stringify({
    seasonId: input.seasonId,
    userId: input.userId,
    resumeUrl: input.resumeUrl,
    displayLabel: input.displayLabel,
  });
}

export const ResumeLinkVersionItemSchema = z.object({
  id: z.uuid(),
  versionNumber: z.number().int().min(1),
  resumeUrl: z.string().nullable(),
  linkType: ResumeLinkTypeSchema,
  linkLabel: z.string(),
  hostname: z.string().nullable(),
  pathPreview: z.string().nullable(),
  displayLabel: z.string().nullable(),
  changeSource: ResumeChangeSourceSchema,
  createdAt: z.iso.datetime(),
});
export type ResumeLinkVersionItem = z.infer<typeof ResumeLinkVersionItemSchema>;

export const ApplicationResumeReferenceSchema = z.object({
  applicationId: z.uuid(),
  receiptCode: z.string(),
  driveCode: z.string(),
  companyName: z.string(),
  roleCode: z.string(),
  roleTitle: z.string(),
  applicationStatus: z.string(),
  versionNumber: z.number().int().min(1),
  submittedResumeUrl: z.string(),
  hostname: z.string().nullable(),
  linkLabel: z.string(),
  submittedAt: z.iso.datetime(),
});
export type ApplicationResumeReference = z.infer<typeof ApplicationResumeReferenceSchema>;

export const StudentResumesViewSchema = z.object({
  season: z.object({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
    status: SeasonStatusSchema,
  }),
  cohortStatus: z.enum(['PRELOADED', 'NOT_IN_COHORT']),
  profile: z
    .object({
      membershipId: z.uuid(),
      membershipVersion: z.number().int().min(1),
      rollNumber: z.string(),
      fullName: z.string(),
      programmeType: ProgrammeTypeSchema,
      programmeBranch: z.string(),
      registrationStatus: RegistrationStatusSchema,
      currentResumeUrl: z.string().nullable(),
      currentDisplayLabel: z.string().nullable(),
      currentLinkInfo: z.object({
        linkType: ResumeLinkTypeSchema,
        label: z.string(),
        hostname: z.string().nullable(),
        pathPreview: z.string().nullable(),
        tone: z.enum(['teal', 'info', 'warning', 'neutral']),
        advisory: z.string(),
        isFolder: z.boolean(),
        isEditableDoc: z.boolean(),
      }),
      updatedAt: z.iso.datetime(),
      registrationSnapshotResumeUrl: z.string().nullable(),
      registrationSnapshotCapturedAt: z.iso.datetime().nullable(),
    })
    .nullable(),
  versions: z.array(ResumeLinkVersionItemSchema),
  applicationReferences: z.array(ApplicationResumeReferenceSchema),
});
export type StudentResumesView = z.infer<typeof StudentResumesViewSchema>;
