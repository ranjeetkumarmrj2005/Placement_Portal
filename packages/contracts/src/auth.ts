import { z } from 'zod';
import { AppModeSchema, type AppMode, type NodeEnv } from './mode.js';

export const RoleCodeSchema = z.enum(['STUDENT', 'COORDINATOR', 'ADMIN']);
export type RoleCode = z.infer<typeof RoleCodeSchema>;

/**
 * Explicit permission catalog enforced server-side (deny-by-default).
 * Matches docs/WORKFLOWS.md §1 without finalizing pending policies (Q01–Q19).
 */
export const PermissionActionSchema = z.enum([
  'session.read',
  'session.switch_context',
  'session.logout',
  'student_record.read',
  'drive.manage_read',
  'drive.directory_read',
  'drive.history_read',
  'drive.create',
  'drive.update',
  'drive.role_manage',
  'drive.role_publish',
  'drive.role_close',
  'drive.cancel',
  'drive.assign_coordinator',
  'drive.document_read',
  'drive.document_manage',
  'eligibility.read',
  'eligibility.manage',
  'register_sync.read',
  'register_sync.manage',
  'approval_guard.check',
  'admin.role_assignment.revoke',
  'admin.audit_events.read',
  'registration.read',
  'registration.draft_save',
  'registration.submit',
  'records.read_own',
  'records.correction_submit',
  'records.review_queue',
  'records.correction_decide',
  'records.writeback_ack',
  'resumes.read_own',
  'resumes.update_own',
]);
export type PermissionAction = z.infer<typeof PermissionActionSchema>;

export const ActiveRoleGrantSchema = z.object({
  assignmentId: z.uuid(),
  role: RoleCodeSchema,
  seasonId: z.uuid().nullable(),
  canCreateDrives: z.boolean(),
});
export type ActiveRoleGrant = z.infer<typeof ActiveRoleGrantSchema>;

export const SessionUserSummarySchema = z.object({
  id: z.uuid(),
  canonicalCode: z.string(),
  fullName: z.string(),
  institutionalEmail: z.email(),
  isSyntheticDemo: z.boolean(),
});
export type SessionUserSummary = z.infer<typeof SessionUserSummarySchema>;

export const SessionResponseSchema = z.object({
  user: SessionUserSummarySchema,
  activeRoleContext: RoleCodeSchema,
  availableRoles: z.array(ActiveRoleGrantSchema),
  csrfToken: z.string().min(32),
  expiresAt: z.iso.datetime(),
  mode: AppModeSchema,
});
export type SessionResponse = z.infer<typeof SessionResponseSchema>;

export const SwitchRoleContextRequestSchema = z.object({
  role: RoleCodeSchema,
  seasonId: z.uuid().nullable().optional(),
});
export type SwitchRoleContextRequest = z.infer<typeof SwitchRoleContextRequestSchema>;

/**
 * Strictly isolated synthetic development/test login contract.
 * Refuses to boot or respond in staging/production or when ENABLE_DEV_AUTH !== true.
 */
export const DevLoginRequestSchema = z.union([
  z.object({
    canonicalCode: z.string().min(1).max(64),
    activeRoleContext: RoleCodeSchema.optional(),
  }),
  z.object({
    idpIssuer: z.string().min(1).max(255),
    idpSubject: z.string().min(1).max(255),
    activeRoleContext: RoleCodeSchema.optional(),
  }),
]);
export type DevLoginRequest = z.infer<typeof DevLoginRequestSchema>;

export const RevokeRoleRequestSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});
export type RevokeRoleRequest = z.infer<typeof RevokeRoleRequestSchema>;

export const OidcStatusResponseSchema = z.object({
  configured: z.boolean(),
  provider: z.string().nullable(),
  mode: AppModeSchema,
  policyRef: z.literal('Q09'),
  detail: z.string(),
});
export type OidcStatusResponse = z.infer<typeof OidcStatusResponseSchema>;

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

/**
 * Strict loopback-host check used to prevent synthetic demo authentication
 * from binding to wildcard or non-local interfaces (`PM-01`).
 */
export function isLoopbackHost(rawHost: string): boolean {
  const trimmed = rawHost.trim().toLowerCase();
  if (!trimmed) return false;
  const unbracketed =
    trimmed.startsWith('[') && trimmed.endsWith(']')
      ? trimmed.slice(1, -1)
      : trimmed;
  return LOOPBACK_HOSTS.has(unbracketed);
}

/**
 * Fail-closed guard ensuring synthetic dev authentication can NEVER be enabled
 * in production or staging environments, and when enabled MUST bind strictly
 * to a loopback host (never `0.0.0.0`, `::`, or LAN/public addresses).
 */
export function assertSafeDevAuth(
  nodeEnv: NodeEnv,
  appMode: AppMode,
  enableDevAuth: boolean,
  apiHost?: string,
): void {
  if (!enableDevAuth) return;
  if (nodeEnv === 'production' || appMode !== 'demo') {
    throw new Error(
      `SECURITY_VIOLATION: ENABLE_DEV_AUTH=true is strictly forbidden when NODE_ENV=${nodeEnv} or APP_MODE=${appMode}.`,
    );
  }
  if (apiHost !== undefined && !isLoopbackHost(apiHost)) {
    throw new Error(
      `SECURITY_VIOLATION: ENABLE_DEV_AUTH=true requires a loopback API_HOST (127.0.0.1, localhost, or ::1); got "${apiHost}".`,
    );
  }
}

export const SESSION_COOKIE_NAME_DEV = 'placemd_session';
export const SESSION_COOKIE_NAME_SECURE = '__Host-placemd_session';
export const CSRF_HEADER_NAME = 'x-csrf-token';
