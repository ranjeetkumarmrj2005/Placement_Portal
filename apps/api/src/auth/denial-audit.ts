import { auditEvents, type DatabaseClient } from '@placemd/db';
import type { RoleCode } from '@placemd/contracts';
import type { AccessError } from './errors.js';

export interface DenialAuditPayload {
  seasonId?: string | null;
  actorUserId?: string | null;
  actingRoleContext: RoleCode | 'SYSTEM_WORKER';
  effectiveDriveId?: string | null;
  targetStudentUserId?: string | null;
  entityType: string;
  entityId: string;
  action: string;
  reason: string;
  metadataRedacted?: Record<string, unknown>;
  requestId?: string;
}

/**
 * Thrown inside a Drizzle `db.transaction(...)` so the transaction rolls back
 * completely (preventing unauthorized writes), while carrying sanitized denial
 * audit metadata to be persisted durably right AFTER rollback (`PM-03`).
 */
export class DenialWithAuditError extends Error {
  readonly accessError: AccessError;
  readonly audit: DenialAuditPayload;

  constructor(accessError: AccessError, audit: DenialAuditPayload) {
    super(accessError.message);
    this.name = 'DenialWithAuditError';
    this.accessError = accessError;
    this.audit = audit;
  }
}

function getPgErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  if ('code' in err && typeof (err as { code: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  if ('cause' in err) {
    return getPgErrorCode((err as { cause: unknown }).cause);
  }
  return undefined;
}

function sanitizeEntityId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'unknown';
  return trimmed.slice(0, 160);
}

/**
 * Persists a single sanitized denial audit event outside any rolled-back transaction.
 * - Handles invalid/non-existent FK targets (`23503`) by retrying with nullable FK
 *   columns cleared and setting `metadataRedacted.unresolved_refs = true` (zero PII leakage).
 * - If audit persistence itself fails due to a DB outage, logs a sanitized diagnostic
 *   and returns `false` without throwing over the caller's fail-closed `AccessError`.
 */
export async function writeDenialAuditSafely(
  db: DatabaseClient['db'] | null | undefined,
  payload: DenialAuditPayload,
): Promise<boolean> {
  if (!db) return false;

  const baseValues = {
    seasonId: payload.seasonId ?? null,
    actorUserId: payload.actorUserId ?? null,
    actingRoleContext: payload.actingRoleContext,
    effectiveDriveId: payload.effectiveDriveId ?? null,
    targetStudentUserId: payload.targetStudentUserId ?? null,
    entityType: payload.entityType.slice(0, 80),
    entityId: sanitizeEntityId(payload.entityId),
    action: payload.action.slice(0, 120),
    reason: payload.reason.slice(0, 500),
    metadataRedacted: payload.metadataRedacted ?? {},
    requestId: payload.requestId ? payload.requestId.slice(0, 120) : undefined,
  };

  try {
    await db.insert(auditEvents).values(baseValues);
    return true;
  } catch (err) {
    const code = getPgErrorCode(err);
    if (code === '23503') {
      try {
        await db.insert(auditEvents).values({
          ...baseValues,
          seasonId: null,
          effectiveDriveId: null,
          targetStudentUserId: null,
          metadataRedacted: {
            ...(payload.metadataRedacted ?? {}),
            unresolved_refs: true,
          },
        });
        return true;
      } catch (retryErr) {
        if (getPgErrorCode(retryErr) === '23503' && baseValues.actorUserId !== null) {
          try {
            await db.insert(auditEvents).values({
              ...baseValues,
              seasonId: null,
              actorUserId: null,
              effectiveDriveId: null,
              targetStudentUserId: null,
              metadataRedacted: {
                ...(payload.metadataRedacted ?? {}),
                unresolved_refs: true,
                unresolved_actor: true,
              },
            });
            return true;
          } catch (finalErr) {
            console.error(
              `[audit] AUDIT_PERSISTENCE_FAILED action=${baseValues.action} requestId=${baseValues.requestId ?? 'none'} code=${getPgErrorCode(finalErr) ?? 'unknown'}`,
            );
            return false;
          }
        }
        console.error(
          `[audit] AUDIT_PERSISTENCE_FAILED action=${baseValues.action} requestId=${baseValues.requestId ?? 'none'} code=${getPgErrorCode(retryErr) ?? 'unknown'}`,
        );
        return false;
      }
    }

    console.error(
      `[audit] AUDIT_PERSISTENCE_FAILED action=${baseValues.action} requestId=${baseValues.requestId ?? 'none'} code=${code ?? 'unknown'}`,
    );
    return false;
  }
}

/**
 * Runs a transactional operation; if it throws `DenialWithAuditError`, the
 * database transaction rolls back first, then exactly ONE sanitized denial
 * audit event is persisted outside the transaction before rethrowing `AccessError`.
 */
export async function runWithDenialAudit<T>(
  db: DatabaseClient['db'],
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof DenialWithAuditError) {
      await writeDenialAuditSafely(db, err.audit);
      throw err.accessError;
    }
    throw err;
  }
}
