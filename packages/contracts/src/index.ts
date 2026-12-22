import { z } from 'zod';
import { AppModeSchema } from './mode.js';

export * from './mode.js';

/**
 * Health endpoint contracts shared between apps/api and apps/web.
 */
export const ServiceCheckStatusSchema = z.enum(['ok', 'degraded', 'unavailable']);
export type ServiceCheckStatus = z.infer<typeof ServiceCheckStatusSchema>;

export const LivenessResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.string(),
  mode: AppModeSchema,
  timestamp: z.iso.datetime(),
});
export type LivenessResponse = z.infer<typeof LivenessResponseSchema>;

export const ReadinessResponseSchema = z.object({
  status: z.enum(['ready', 'degraded']),
  service: z.string(),
  mode: AppModeSchema,
  checks: z.object({
    database: z.object({
      status: ServiceCheckStatusSchema,
      latencyMs: z.number().nonnegative().optional(),
      serverTime: z.string().optional(),
      detail: z.string().optional(),
    }),
  }),
  timestamp: z.iso.datetime(),
});
export type ReadinessResponse = z.infer<typeof ReadinessResponseSchema>;

export const ApiErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
  requestId: z.string().optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export * from './auth.js';
export * from './registration.js';
export * from './records.js';
export * from './resumes.js';
export * from './drives.js';
export * from './eligibility.js';
export * from './register-sync.js';

export const LOG_REDACTION_PATHS: readonly string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  '*.password',
  '*.secret',
  '*.token',
  '*.idToken',
  '*.accessToken',
  '*.resume_url',
  '*.resumeUrl',
  '*.frozen_url',
  '*.frozenUrl',
  '*.personal_email',
  '*.personalEmail',
  '*.phone',
  '*.contact_number',
  '*.contactNumber',
  '*.address',
  '*.permanent_address',
  '*.permanentAddress',
  '*.current_resume_url',
  '*.currentResumeUrl',
  '*.submittedResumeUrl',
  '*.registration_receipt_snapshot',
  '*.registrationReceiptSnapshot',
  '*.submittedSnapshot',
  '*.proposedValue',
  '*.currentValueSnapshot',
  '*.evidenceRef',
  '*.reviewReason',
  '*.ackId',
  '*.idempotencyKey',
  '*.registrationIdempotencyKey',
  '*.answers',
  '*.recruiterContactEmail',
  '*.recruiterContactPhone',
  '*.recruiter_contact_email',
  '*.recruiter_contact_phone',
  '*.supportingRefUrl',
  '*.supporting_ref_url',
  '*.storageKey',
  '*.storage_key',
  '*.previewToken',
  '*.preview_token',
  '*.rawRollNumber',
];
