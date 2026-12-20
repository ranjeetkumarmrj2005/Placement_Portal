import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { RevokeRoleRequestSchema } from '@placemd/contracts';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AuthorizationService } from './authorization.service.js';
import {
  CurrentAuth,
  RequirePermission,
  RequireRoles,
  type RequestAuthContext,
} from './decorators.js';

const UuidParamSchema = z.uuid();

/**
 * Task 4.1 access-enforcement endpoints verifying resource-level, season-level,
 * drive-level, dual-role, self-action, and administrative revocation guards.
 * Deliberately performs zero academic/offer/registration mutations (Stages 4.2–7.4).
 */
@Controller()
export class AccessController {
  constructor(private readonly authorization: AuthorizationService) {}

  @RequirePermission('student_record.read')
  @Get('access/seasons/:seasonId/students/:studentUserId/record')
  async getStudentRecord(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('seasonId') seasonIdRaw: string,
    @Param('studentUserId') studentUserIdRaw: string,
    @Req() req: FastifyRequest,
  ) {
    const seasonId = UuidParamSchema.parse(seasonIdRaw);
    const studentUserId = UuidParamSchema.parse(studentUserIdRaw);
    return this.authorization.getAuthorizedStudentRecord(
      auth,
      seasonId,
      studentUserId,
      typeof req.id === 'string' ? req.id : undefined,
    );
  }

  @RequirePermission('drive.manage_read')
  @Get('access/drives/:driveId')
  async getManagedDrive(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveIdRaw: string,
    @Req() req: FastifyRequest,
  ) {
    const driveId = UuidParamSchema.parse(driveIdRaw);
    return this.authorization.assertAndGetManagedDrive(
      auth,
      driveId,
      typeof req.id === 'string' ? req.id : undefined,
    );
  }

  @RequirePermission('approval_guard.check')
  @Post('access/seasons/:seasonId/students/:studentUserId/approval-check')
  @HttpCode(HttpStatus.OK)
  async checkApprovalGuard(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('seasonId') seasonIdRaw: string,
    @Param('studentUserId') studentUserIdRaw: string,
    @Req() req: FastifyRequest,
  ) {
    const seasonId = UuidParamSchema.parse(seasonIdRaw);
    const studentUserId = UuidParamSchema.parse(studentUserIdRaw);
    const requestId = typeof req.id === 'string' ? req.id : undefined;

    await this.authorization.assertSeasonRole(
      auth,
      seasonId,
      ['COORDINATOR', 'ADMIN'],
      requestId,
    );
    await this.authorization.assertNotSelfAction(auth, studentUserId, {
      entityType: 'approval_guard',
      entityId: `${seasonId}:${studentUserId}`,
      seasonId,
      requestId,
    });

    return {
      permitted: true,
      seasonId,
      targetStudentUserId: studentUserId,
      actingRoleContext: auth.activeRoleContext,
    };
  }

  @RequireRoles('ADMIN')
  @RequirePermission('admin.role_assignment.revoke')
  @Post('admin/role-assignments/:assignmentId/revoke')
  @HttpCode(HttpStatus.OK)
  async revokeRoleAssignment(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('assignmentId') assignmentIdRaw: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ) {
    const assignmentId = UuidParamSchema.parse(assignmentIdRaw);
    const dto = RevokeRoleRequestSchema.parse(body);
    return this.authorization.revokeRoleAssignment(
      auth,
      assignmentId,
      dto.reason,
      typeof req.id === 'string' ? req.id : undefined,
    );
  }

  @RequireRoles('ADMIN')
  @RequirePermission('admin.audit_events.read')
  @Get('admin/audit-events')
  async getAuditEvents(
    @CurrentAuth() auth: RequestAuthContext,
    @Query('limit') limitRaw?: string,
  ) {
    const parsedLimit = limitRaw ? Number(limitRaw) : 50;
    const limit = Number.isFinite(parsedLimit) ? parsedLimit : 50;
    return this.authorization.listRecentAuditEvents(auth, limit);
  }
}
