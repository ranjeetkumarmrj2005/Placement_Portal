import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { PermissionAction, RoleCode } from '@placemd/contracts';
import {
  and,
  applications,
  auditEvents,
  desc,
  driveAssignments,
  driveRoles,
  drives,
  eq,
  inArray,
  isNull,
  rosterEntries,
  seasonMemberships,
  sessions,
  sql,
  type DatabaseClient,
  userRoleAssignments,
  users,
} from '@placemd/db';
import { DB_CLIENT_TOKEN } from '../tokens.js';
import type { RequestAuthContext } from './decorators.js';
import { AccessError } from './errors.js';
import { runWithDenialAudit, DenialWithAuditError, writeDenialAuditSafely } from './denial-audit.js';

/**
 * Centralized role-to-permission matrix enforced against `activeRoleContext` ONLY
 * (dual-role users never silently merge Student and Coordinator privileges).
 * Unknown permissions fail closed (false).
 */
const PERMISSION_MATRIX: Readonly<Record<PermissionAction, readonly RoleCode[]>> =
  Object.freeze({
    'session.read': ['STUDENT', 'COORDINATOR', 'ADMIN'],
    'session.switch_context': ['STUDENT', 'COORDINATOR', 'ADMIN'],
    'session.logout': ['STUDENT', 'COORDINATOR', 'ADMIN'],
    'student_record.read': ['STUDENT', 'COORDINATOR', 'ADMIN'],
    'drive.manage_read': ['COORDINATOR', 'ADMIN'],
    'drive.directory_read': ['COORDINATOR', 'ADMIN'],
    'drive.history_read': ['COORDINATOR', 'ADMIN'],
    'drive.create': ['COORDINATOR', 'ADMIN'],
    'drive.update': ['COORDINATOR', 'ADMIN'],
    'drive.role_manage': ['COORDINATOR', 'ADMIN'],
    'drive.role_publish': ['COORDINATOR', 'ADMIN'],
    'drive.role_close': ['COORDINATOR', 'ADMIN'],
    'drive.cancel': ['COORDINATOR', 'ADMIN'],
    'drive.assign_coordinator': ['COORDINATOR', 'ADMIN'],
    'drive.document_read': ['COORDINATOR', 'ADMIN'],
    'drive.document_manage': ['COORDINATOR', 'ADMIN'],
    'eligibility.read': ['COORDINATOR', 'ADMIN'],
    'eligibility.manage': ['COORDINATOR', 'ADMIN'],
    // Task 5.2b bulk academic register sync: ADMIN only (conservative Q02 default)
    'register_sync.read': ['ADMIN'],
    'register_sync.manage': ['ADMIN'],
    'approval_guard.check': ['COORDINATOR', 'ADMIN'],
    'admin.role_assignment.revoke': ['ADMIN'],
    'admin.audit_events.read': ['ADMIN'],
    'registration.read': ['STUDENT'],
    'registration.draft_save': ['STUDENT'],
    'registration.submit': ['STUDENT'],
    'records.read_own': ['STUDENT'],
    'records.correction_submit': ['STUDENT'],
    // Provisional conservative default pending Q02 Coordinator delegation confirmation
    'records.review_queue': ['ADMIN'],
    'records.correction_decide': ['ADMIN'],
    'records.writeback_ack': ['ADMIN'],
    'resumes.read_own': ['STUDENT'],
    'resumes.update_own': ['STUDENT'],
  });

export function isPermissionAllowedForRole(
  permission: PermissionAction,
  role: RoleCode,
): boolean {
  const allowed = PERMISSION_MATRIX[permission];
  if (!allowed) return false;
  return allowed.includes(role);
}

/**
 * Centralized, deny-by-default resource-level & season-level authorization service.
 * Enforces:
 * - Role context separation (Student vs Coordinator vs Admin)
 * - Season-level scoping (global ADMIN has season_id NULL)
 * - Assigned-drive scoping (unassigned drives denied without leaking existence)
 * - Self-approval / self-modification hard ban (`CONFIRMED`, WORKFLOWS.md §2.3)
 * - Coordinator drive-participation conflict-of-interest lock (`Q13` demo default)
 * - Full affected-set bulk conflict check (included + omitted rows)
 */
@Injectable()
export class AuthorizationService {
  constructor(
    @Inject(DB_CLIENT_TOKEN) private readonly dbClient: DatabaseClient | null,
  ) {}

  private requireDb(): DatabaseClient {
    if (!this.dbClient) {
      throw new AccessError(
        HttpStatus.SERVICE_UNAVAILABLE,
        'DATABASE_UNAVAILABLE',
        'Authorization service is temporarily unavailable.',
      );
    }
    return this.dbClient;
  }

  private async logDenial(params: {
    actor: RequestAuthContext;
    seasonId?: string | null;
    driveId?: string | null;
    targetStudentUserId?: string | null;
    entityType: string;
    entityId: string;
    action: string;
    reason: string;
    requestId?: string;
  }): Promise<void> {
    if (!this.dbClient) return;
    await writeDenialAuditSafely(this.dbClient.db, {
      seasonId: params.seasonId ?? null,
      actorUserId: params.actor.userId,
      actingRoleContext: params.actor.activeRoleContext,
      effectiveDriveId: params.driveId ?? null,
      targetStudentUserId: params.targetStudentUserId ?? null,
      entityType: params.entityType,
      entityId: params.entityId,
      action: params.action,
      reason: params.reason,
      requestId: params.requestId,
    });
  }

  hasActiveSeasonGrant(
    actor: RequestAuthContext,
    seasonId: string,
    role: RoleCode,
  ): boolean {
    if (actor.activeRoleContext !== role) return false;
    if (role === 'ADMIN') {
      return actor.availableRoles.some(
        (g) => g.role === 'ADMIN' && g.seasonId === null,
      );
    }
    return actor.availableRoles.some(
      (g) => g.role === role && g.seasonId === seasonId,
    );
  }

  async assertSeasonRole(
    actor: RequestAuthContext,
    seasonId: string,
    allowedRoles: readonly RoleCode[],
    requestId?: string,
  ): Promise<void> {
    if (!allowedRoles.includes(actor.activeRoleContext)) {
      await this.logDenial({
        actor,
        seasonId,
        entityType: 'placement_season',
        entityId: seasonId,
        action: 'INSUFFICIENT_ROLE_DENIED',
        reason: `Active role ${actor.activeRoleContext} not in allowed list.`,
        requestId,
      });
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'INSUFFICIENT_ROLE',
        'Your current role context does not permit this operation.',
      );
    }
    if (!this.hasActiveSeasonGrant(actor, seasonId, actor.activeRoleContext)) {
      await this.logDenial({
        actor,
        seasonId,
        entityType: 'placement_season',
        entityId: seasonId,
        action: 'CROSS_SEASON_ACCESS_DENIED',
        reason: `Active role ${actor.activeRoleContext} has no grant for season.`,
        requestId,
      });
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'CROSS_SEASON_ACCESS_FORBIDDEN',
        'You do not have access to this placement season.',
      );
    }
  }

  /**
   * CONFIRMED hard ban: no actor (including dual-role coordinators and admins)
   * may independently approve or modify their own eligibility, academic,
   * outcome, offer, or role-grant records.
   */
  async assertNotSelfAction(
    actor: RequestAuthContext,
    targetUserId: string,
    context: {
      entityType: string;
      entityId: string;
      seasonId?: string | null;
      driveId?: string | null;
      requestId?: string;
    },
  ): Promise<void> {
    if (actor.userId === targetUserId) {
      await this.logDenial({
        actor,
        seasonId: context.seasonId,
        driveId: context.driveId,
        targetStudentUserId: targetUserId,
        entityType: context.entityType,
        entityId: context.entityId,
        action: 'SELF_ACTION_DENIED',
        reason: 'Self-approval or self-modification is strictly prohibited.',
        requestId: context.requestId,
      });
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'SELF_ACTION_FORBIDDEN',
        'You cannot approve or modify your own record. Independent review is required.',
      );
    }
  }

  /**
   * Reusable bulk-operation conflict check (WORKFLOWS.md §2.4):
   * pass the UNION of included AND omitted affected student user IDs.
   */
  async assertBulkNoSelfImpact(
    actor: RequestAuthContext,
    affectedStudentUserIds: readonly string[],
    context: {
      entityType: string;
      entityId: string;
      seasonId?: string | null;
      driveId?: string | null;
      requestId?: string;
    },
  ): Promise<void> {
    if (affectedStudentUserIds.includes(actor.userId)) {
      await this.assertNotSelfAction(actor, actor.userId, context);
    }
  }

  /**
   * Resource-level & season-level read guard for student academic/registration summary.
   * Returns only minimal non-sensitive fields matching the caller's authority.
   */
  async getAuthorizedStudentRecord(
    actor: RequestAuthContext,
    seasonId: string,
    targetStudentUserId: string,
    requestId?: string,
  ): Promise<{
    seasonId: string;
    userId: string;
    rollNumber: string;
    fullName: string;
    programmeType: string;
    programmeBranch: string;
    registrationStatus: string;
  }> {
    const { db } = this.requireDb();

    if (actor.activeRoleContext === 'STUDENT') {
      if (!this.hasActiveSeasonGrant(actor, seasonId, 'STUDENT')) {
        await this.logDenial({
          actor,
          seasonId,
          targetStudentUserId,
          entityType: 'season_membership',
          entityId: `${seasonId}:${targetStudentUserId}`,
          action: 'CROSS_SEASON_ACCESS_DENIED',
          reason: 'Student lacks grant for requested season.',
          requestId,
        });
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'CROSS_SEASON_ACCESS_FORBIDDEN',
          'You do not have access to this placement season.',
        );
      }
      if (actor.userId !== targetStudentUserId) {
        await this.logDenial({
          actor,
          seasonId,
          targetStudentUserId,
          entityType: 'season_membership',
          entityId: `${seasonId}:${targetStudentUserId}`,
          action: 'CROSS_STUDENT_ACCESS_DENIED',
          reason: 'Student attempted to access another student record.',
          requestId,
        });
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'CROSS_STUDENT_ACCESS_FORBIDDEN',
          'You can only view your own placement record.',
        );
      }
    } else if (actor.activeRoleContext === 'COORDINATOR') {
      if (!this.hasActiveSeasonGrant(actor, seasonId, 'COORDINATOR')) {
        await this.logDenial({
          actor,
          seasonId,
          targetStudentUserId,
          entityType: 'season_membership',
          entityId: `${seasonId}:${targetStudentUserId}`,
          action: 'CROSS_SEASON_ACCESS_DENIED',
          reason: 'Coordinator lacks grant for requested season.',
          requestId,
        });
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'CROSS_SEASON_ACCESS_FORBIDDEN',
          'You do not have coordinator access to this placement season.',
        );
      }

      // Coordinators may view only students linked to an active non-conflicted assigned drive
      const assignedDrives = await db
        .select({ driveId: driveAssignments.driveId })
        .from(driveAssignments)
        .innerJoin(drives, eq(drives.id, driveAssignments.driveId))
        .where(
          and(
            eq(driveAssignments.userId, actor.userId),
            eq(drives.seasonId, seasonId),
            eq(driveAssignments.status, 'ACTIVE'),
            isNull(driveAssignments.revokedAt),
          ),
        );

      const assignedDriveIds = assignedDrives.map((d) => d.driveId);
      if (assignedDriveIds.length === 0) {
        await this.logDenial({
          actor,
          seasonId,
          targetStudentUserId,
          entityType: 'season_membership',
          entityId: `${seasonId}:${targetStudentUserId}`,
          action: 'CROSS_DRIVE_ACCESS_DENIED',
          reason: 'Coordinator holds no active drive assignments in season.',
          requestId,
        });
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'UNASSIGNED_DRIVE_FORBIDDEN',
          'You are not assigned to a drive covering this student record.',
        );
      }

      const [membershipTarget] = await db
        .select({ id: seasonMemberships.id })
        .from(seasonMemberships)
        .where(
          and(
            eq(seasonMemberships.seasonId, seasonId),
            eq(seasonMemberships.userId, targetStudentUserId),
          ),
        )
        .limit(1);

      const isCovered = membershipTarget
        ? await this.isMembershipInAnyDrive(db, membershipTarget.id, assignedDriveIds)
        : false;

      if (!isCovered) {
        await this.logDenial({
          actor,
          seasonId,
          targetStudentUserId,
          entityType: 'season_membership',
          entityId: `${seasonId}:${targetStudentUserId}`,
          action: 'CROSS_DRIVE_ACCESS_DENIED',
          reason: 'Student is not on any assigned drive roster or application.',
          requestId,
        });
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'UNASSIGNED_DRIVE_FORBIDDEN',
          'You are not assigned to a drive covering this student record.',
        );
      }
    } else if (actor.activeRoleContext === 'ADMIN') {
      if (!this.hasActiveSeasonGrant(actor, seasonId, 'ADMIN')) {
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'INSUFFICIENT_ROLE',
          'Active administrator grant required.',
        );
      }
      await db.insert(auditEvents).values({
        seasonId,
        actorUserId: actor.userId,
        actingRoleContext: 'ADMIN',
        targetStudentUserId,
        entityType: 'season_membership',
        entityId: `${seasonId}:${targetStudentUserId}`,
        action: 'ADMIN_STUDENT_RECORD_READ',
        requestId,
      });
    } else {
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'INSUFFICIENT_ROLE',
        'Access denied.',
      );
    }

    const [record] = await db
      .select({
        seasonId: seasonMemberships.seasonId,
        userId: seasonMemberships.userId,
        rollNumber: seasonMemberships.rollNumber,
        fullName: users.fullName,
        programmeType: seasonMemberships.programmeType,
        programmeBranch: seasonMemberships.programmeBranch,
        registrationStatus: seasonMemberships.registrationStatus,
      })
      .from(seasonMemberships)
      .innerJoin(users, eq(users.id, seasonMemberships.userId))
      .where(
        and(
          eq(seasonMemberships.seasonId, seasonId),
          eq(seasonMemberships.userId, targetStudentUserId),
        ),
      )
      .limit(1);

    if (!record) {
      throw new AccessError(
        HttpStatus.NOT_FOUND,
        'RECORD_NOT_FOUND',
        'Student record was not found in this season.',
      );
    }
    return record;
  }

  private async isMembershipInAnyDrive(
    db: DatabaseClient['db'],
    seasonMembershipId: string,
    driveIds: string[],
  ): Promise<boolean> {
    if (driveIds.length === 0) return false;
    const roleRows = await db
      .select({ id: driveRoles.id })
      .from(driveRoles)
      .where(inArray(driveRoles.driveId, driveIds));
    const roleIds = roleRows.map((r) => r.id);
    if (roleIds.length === 0) return false;

    const [inRoster] = await db
      .select({ id: rosterEntries.id })
      .from(rosterEntries)
      .where(
        and(
          eq(rosterEntries.seasonMembershipId, seasonMembershipId),
          inArray(rosterEntries.driveRoleId, roleIds),
        ),
      )
      .limit(1);
    if (inRoster) return true;

    const [inApp] = await db
      .select({ id: applications.id })
      .from(applications)
      .where(
        and(
          eq(applications.seasonMembershipId, seasonMembershipId),
          inArray(applications.driveRoleId, roleIds),
        ),
      )
      .limit(1);
    return Boolean(inApp);
  }

  /**
   * Drive-level read/manage guard enforcing assigned-drive scoping + Q13
   * demo-default conflict-of-interest lock. Never leaks unassigned drive existence.
   */
  async assertAndGetManagedDrive(
    actor: RequestAuthContext,
    driveId: string,
    requestId?: string,
  ): Promise<{
    id: string;
    driveCode: string;
    seasonId: string;
    companyName: string;
    status: string;
  }> {
    const { db } = this.requireDb();

    if (actor.activeRoleContext === 'STUDENT') {
      await this.logDenial({
        actor,
        driveId,
        entityType: 'drive',
        entityId: driveId,
        action: 'INSUFFICIENT_ROLE_DENIED',
        reason: 'Student context attempted drive management access.',
        requestId,
      });
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'INSUFFICIENT_ROLE',
        'Students cannot access drive management views.',
      );
    }

    const [drive] = await db
      .select({
        id: drives.id,
        driveCode: drives.driveCode,
        seasonId: drives.seasonId,
        companyName: drives.companyName,
        status: drives.status,
      })
      .from(drives)
      .where(eq(drives.id, driveId))
      .limit(1);

    if (!drive) {
      // Do not leak whether arbitrary UUIDs exist to Coordinators
      if (actor.activeRoleContext === 'COORDINATOR') {
        await this.logDenial({
          actor,
          driveId: null,
          entityType: 'drive',
          entityId: driveId,
          action: 'UNASSIGNED_DRIVE_DENIED',
          reason: 'Coordinator requested inaccessible or unknown drive identifier.',
          requestId,
        });
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'UNASSIGNED_DRIVE_FORBIDDEN',
          'You are not assigned to manage this drive.',
        );
      }
      throw new AccessError(HttpStatus.NOT_FOUND, 'DRIVE_NOT_FOUND', 'Drive not found.');
    }

    if (actor.activeRoleContext === 'ADMIN') {
      if (!this.hasActiveSeasonGrant(actor, drive.seasonId, 'ADMIN')) {
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'INSUFFICIENT_ROLE',
          'Active administrator grant required.',
        );
      }
      return drive;
    }

    // COORDINATOR context
    if (!this.hasActiveSeasonGrant(actor, drive.seasonId, 'COORDINATOR')) {
      await this.logDenial({
        actor,
        seasonId: drive.seasonId,
        driveId: drive.id,
        entityType: 'drive',
        entityId: drive.id,
        action: 'CROSS_SEASON_ACCESS_DENIED',
        reason: 'Coordinator lacks role grant in drive season.',
        requestId,
      });
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'CROSS_SEASON_ACCESS_FORBIDDEN',
        'You do not have coordinator access to this placement season.',
      );
    }

    const [assignment] = await db
      .select({
        id: driveAssignments.id,
        status: driveAssignments.status,
      })
      .from(driveAssignments)
      .where(
        and(
          eq(driveAssignments.driveId, drive.id),
          eq(driveAssignments.userId, actor.userId),
          isNull(driveAssignments.revokedAt),
        ),
      )
      .limit(1);

    if (!assignment) {
      await this.logDenial({
        actor,
        seasonId: drive.seasonId,
        driveId: drive.id,
        entityType: 'drive',
        entityId: drive.id,
        action: 'UNASSIGNED_DRIVE_DENIED',
        reason: 'Coordinator attempted to access unassigned drive.',
        requestId,
      });
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'UNASSIGNED_DRIVE_FORBIDDEN',
        'You are not assigned to manage this drive.',
      );
    }

    if (assignment.status === 'LOCKED_CONFLICT_OF_INTEREST') {
      await this.logDenial({
        actor,
        seasonId: drive.seasonId,
        driveId: drive.id,
        entityType: 'drive',
        entityId: drive.id,
        action: 'COI_DRIVE_ACCESS_DENIED',
        reason: 'Coordinator assignment is locked due to conflict of interest.',
        requestId,
      });
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'CONFLICT_OF_INTEREST_DRIVE_LOCK',
        'Coordinator access is locked for this drive due to a conflict of interest.',
      );
    }

    // Live Q13 demo-default check: block if actor participates as student in any role under drive
    const [ownMembership] = await db
      .select({ id: seasonMemberships.id })
      .from(seasonMemberships)
      .where(
        and(
          eq(seasonMemberships.seasonId, drive.seasonId),
          eq(seasonMemberships.userId, actor.userId),
        ),
      )
      .limit(1);

    if (
      ownMembership &&
      (await this.isMembershipInAnyDrive(db, ownMembership.id, [drive.id]))
    ) {
      await this.logDenial({
        actor,
        seasonId: drive.seasonId,
        driveId: drive.id,
        targetStudentUserId: actor.userId,
        entityType: 'drive',
        entityId: drive.id,
        action: 'COI_DRIVE_ACCESS_DENIED',
        reason: 'Dual-role coordinator participates in this drive (Q13 demo default).',
        requestId,
      });
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'CONFLICT_OF_INTEREST_DRIVE_LOCK',
        'Coordinator access is blocked for drives in which you participate.',
      );
    }

    return drive;
  }

  /**
   * Admin-only role revocation that immediately invalidates active sessions holding
   * that role context. Prevents Admin self-revocation.
   */
  async revokeRoleAssignment(
    actor: RequestAuthContext,
    assignmentId: string,
    reason: string,
    requestId?: string,
  ): Promise<{ revokedAssignmentId: string; revokedSessionsCount: number }> {
    const { db } = this.requireDb();
    if (actor.activeRoleContext !== 'ADMIN') {
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'INSUFFICIENT_ROLE',
        'Only an active Administrator can revoke role grants.',
      );
    }

    return runWithDenialAudit(db, () =>
      db.transaction(async (tx) => {
        // RA-03: Discover candidate active global ADMIN grant(s) for the acting administrator
        // and lock BOTH actor grant(s) and target assignment in strict ascending UUID order
        // (FOR UPDATE) to prevent deadlocks and ensure a revoked actor cannot finish revoking.
        const candidateActorGrants = await tx
          .select({ id: userRoleAssignments.id })
          .from(userRoleAssignments)
          .where(
            and(
              eq(userRoleAssignments.userId, actor.userId),
              isNull(userRoleAssignments.seasonId),
              eq(userRoleAssignments.role, 'ADMIN'),
              isNull(userRoleAssignments.revokedAt),
            ),
          );

        const candidateActorIds = candidateActorGrants.map((g) => g.id);
        if (candidateActorIds.length === 0) {
          throw new DenialWithAuditError(
            new AccessError(
              HttpStatus.FORBIDDEN,
              'ROLE_GRANT_REVOKED',
              'Active Administrator authorization is required to revoke role grants.',
            ),
            {
              actorUserId: actor.userId,
              actingRoleContext: 'ADMIN',
              entityType: 'user_role_assignment',
              entityId: assignmentId,
              action: 'ROLE_REVOCATION_DENIED',
              reason: 'Acting administrator lacked an active global ADMIN grant.',
              requestId,
            },
          );
        }

        const idsToLock = Array.from(new Set([...candidateActorIds, assignmentId])).sort();
        const lockedRows: Array<typeof userRoleAssignments.$inferSelect> = [];
        for (const lockId of idsToLock) {
          const [row] = await tx
            .select()
            .from(userRoleAssignments)
            .where(eq(userRoleAssignments.id, lockId))
            .for('update')
            .limit(1);
          if (row) lockedRows.push(row);
        }

        const activeActorGrant = lockedRows.find(
          (row) =>
            row.userId === actor.userId &&
            row.seasonId === null &&
            row.role === 'ADMIN' &&
            row.revokedAt === null,
        );
        if (!activeActorGrant) {
          throw new DenialWithAuditError(
            new AccessError(
              HttpStatus.FORBIDDEN,
              'ROLE_GRANT_REVOKED',
              'Your Administrator authorization was revoked before this action completed.',
            ),
            {
              actorUserId: actor.userId,
              actingRoleContext: 'ADMIN',
              entityType: 'user_role_assignment',
              entityId: assignmentId,
              action: 'ROLE_REVOCATION_DENIED',
              reason: 'Acting administrator grant was revoked prior to acquiring transaction lock.',
              requestId,
            },
          );
        }

        const grant = lockedRows.find((row) => row.id === assignmentId);
        if (!grant) {
          throw new AccessError(
            HttpStatus.NOT_FOUND,
            'ROLE_ASSIGNMENT_NOT_FOUND',
            'Role assignment was not found.',
          );
        }

        // Block self-revocation / self-modification of own governance grant
        if (grant.userId === actor.userId) {
          throw new DenialWithAuditError(
            new AccessError(
              HttpStatus.FORBIDDEN,
              'SELF_ACTION_FORBIDDEN',
              'You cannot revoke your own role assignment.',
            ),
            {
              seasonId: grant.seasonId,
              actorUserId: actor.userId,
              actingRoleContext: 'ADMIN',
              targetStudentUserId: grant.userId,
              entityType: 'user_role_assignment',
              entityId: grant.id,
              action: 'SELF_ACTION_DENIED',
              reason: 'Administrator attempted to revoke own role assignment.',
              requestId,
            },
          );
        }

        if (!grant.revokedAt) {
          await tx
            .update(userRoleAssignments)
            .set({
              revokedAt: sql`clock_timestamp()`,
              revokeReason: reason,
            })
            .where(eq(userRoleAssignments.id, grant.id));
        }

        // Lock target sessions in deterministic ascending ID order before updating
        const sessionsToRevoke = await tx
          .select({ id: sessions.id })
          .from(sessions)
          .where(
            and(
              eq(sessions.userId, grant.userId),
              eq(sessions.activeRoleContext, grant.role),
              isNull(sessions.revokedAt),
            ),
          )
          .orderBy(sessions.id)
          .for('update');

        let revokedSessionsCount = 0;
        if (sessionsToRevoke.length > 0) {
          const revokedSessions = await tx
            .update(sessions)
            .set({ revokedAt: sql`clock_timestamp()` })
            .where(
              and(
                eq(sessions.userId, grant.userId),
                eq(sessions.activeRoleContext, grant.role),
                isNull(sessions.revokedAt),
              ),
            )
            .returning({ id: sessions.id });
          revokedSessionsCount = revokedSessions.length;
        }

        await tx.insert(auditEvents).values({
          seasonId: grant.seasonId,
          actorUserId: actor.userId,
          actingRoleContext: 'ADMIN',
          targetStudentUserId: grant.userId,
          entityType: 'user_role_assignment',
          entityId: grant.id,
          action: 'ROLE_GRANT_REVOKED',
          reason,
          metadataRedacted: {
            revoked_role: grant.role,
            revoked_sessions_count: revokedSessionsCount,
            actor_grant_id: activeActorGrant.id,
          },
          requestId,
        });

        return {
          revokedAssignmentId: grant.id,
          revokedSessionsCount,
        };
      }),
    );
  }

  async listRecentAuditEvents(
    actor: RequestAuthContext,
    limit: number,
  ): Promise<
    Array<{
      id: string;
      seasonId: string | null;
      actorUserId: string | null;
      actingRoleContext: string;
      effectiveDriveId: string | null;
      targetStudentUserId: string | null;
      entityType: string;
      entityId: string;
      action: string;
      reason: string | null;
      metadataRedacted: Record<string, unknown>;
      occurredAt: string;
    }>
  > {
    if (actor.activeRoleContext !== 'ADMIN') {
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'INSUFFICIENT_ROLE',
        'Audit history is restricted to Administrators.',
      );
    }
    const { db } = this.requireDb();
    const safeLimit = Math.min(Math.max(1, Math.trunc(limit)), 100);
    const rows = await db
      .select()
      .from(auditEvents)
      .orderBy(desc(auditEvents.occurredAt))
      .limit(safeLimit);

    return rows.map((r) => ({
      id: r.id,
      seasonId: r.seasonId,
      actorUserId: r.actorUserId,
      actingRoleContext: r.actingRoleContext,
      effectiveDriveId: r.effectiveDriveId,
      targetStudentUserId: r.targetStudentUserId,
      entityType: r.entityType,
      entityId: r.entityId,
      action: r.action,
      reason: r.reason,
      metadataRedacted: r.metadataRedacted,
      occurredAt: r.occurredAt.toISOString(),
    }));
  }
}
