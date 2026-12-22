import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type {
  CancellationImpactSummary,
  DriveDetailView,
  DriveDirectoryResponse,
  StaffOptionsResponse,
} from '@placemd/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  CurrentAuth,
  RequirePermission,
  type RequestAuthContext,
} from '../auth/decorators.js';
import { DrivesService } from './drives.service.js';

function reqId(req: FastifyRequest): string | undefined {
  return typeof req.id === 'string' ? req.id : undefined;
}

/**
 * Task 5.1 — Central Recruitment Directory, Drive & Role Preparation,
 * Direct PDF JD Attachments, Equal Coordinator Management, Common & Role-Specific
 * Deadlines (incl. Reopening Expired Windows), Selective Cancellation, and
 * Revision Foundations.
 *
 * Private cache-control (`private, no-store, max-age=0`, `Vary: ..., Cookie`)
 * is enforced globally by `registerPrivateCachePolicy` (`PM-02`).
 * Task 4.1 `GET /api/access/drives/:driveId` (`drive.manage_read`) stays intact.
 */
@Controller('drives')
export class DrivesController {
  constructor(@Inject(DrivesService) private readonly drives: DrivesService) {}

  @RequirePermission('drive.directory_read')
  @Get()
  listDrives(
    @CurrentAuth() auth: RequestAuthContext,
    @Query() query: Record<string, unknown>,
    @Req() req: FastifyRequest,
  ): Promise<DriveDirectoryResponse> {
    return this.drives.listDrives(auth, query, reqId(req));
  }

  @RequirePermission('drive.directory_read')
  @Get('staff-options')
  getStaffOptions(
    @CurrentAuth() auth: RequestAuthContext,
    @Req() req: FastifyRequest,
  ): Promise<StaffOptionsResponse> {
    return this.drives.getStaffOptions(auth, reqId(req));
  }

  @RequirePermission('drive.create')
  @Post()
  @HttpCode(HttpStatus.OK)
  createDrive(
    @CurrentAuth() auth: RequestAuthContext,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<{ drive: DriveDetailView; idempotentReplay: boolean }> {
    return this.drives.createDrive(auth, body, reqId(req));
  }

  @RequirePermission('drive.directory_read')
  @Get(':driveId')
  getDriveDetail(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Req() req: FastifyRequest,
  ): Promise<DriveDetailView> {
    return this.drives.getDriveDetail(auth, driveId, reqId(req));
  }

  @RequirePermission('drive.update')
  @Patch(':driveId')
  updateDrive(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<DriveDetailView> {
    return this.drives.updateDrive(auth, driveId, body, reqId(req));
  }

  @RequirePermission('drive.role_manage')
  @Post(':driveId/roles')
  @HttpCode(HttpStatus.OK)
  createRole(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<DriveDetailView> {
    return this.drives.createRole(auth, driveId, body, reqId(req));
  }

  @RequirePermission('drive.role_manage')
  @Patch(':driveId/roles/:roleId')
  updateRole(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('roleId') roleId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<DriveDetailView> {
    return this.drives.updateRole(auth, driveId, roleId, body, reqId(req));
  }

  @RequirePermission('drive.role_publish')
  @Post(':driveId/roles/:roleId/publish')
  @HttpCode(HttpStatus.OK)
  publishRole(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('roleId') roleId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<DriveDetailView> {
    return this.drives.publishRole(auth, driveId, roleId, body, reqId(req));
  }

  @RequirePermission('drive.role_publish')
  @Post(':driveId/deadline/common')
  @HttpCode(HttpStatus.OK)
  setCommonDeadline(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<DriveDetailView> {
    return this.drives.setCommonDeadline(auth, driveId, body, reqId(req));
  }

  @RequirePermission('drive.role_publish')
  @Post(':driveId/roles/:roleId/deadline')
  @HttpCode(HttpStatus.OK)
  changeDeadline(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('roleId') roleId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<DriveDetailView> {
    return this.drives.changeDeadline(auth, driveId, roleId, body, reqId(req));
  }

  @RequirePermission('drive.role_close')
  @Post(':driveId/roles/:roleId/close')
  @HttpCode(HttpStatus.OK)
  closeRole(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('roleId') roleId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<DriveDetailView> {
    return this.drives.closeRole(auth, driveId, roleId, body, reqId(req));
  }

  @RequirePermission('drive.cancel')
  @Get(':driveId/cancellation-impact')
  getDriveCancellationImpact(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Req() req: FastifyRequest,
  ): Promise<CancellationImpactSummary> {
    return this.drives.getCancellationImpact(auth, driveId, null, reqId(req));
  }

  @RequirePermission('drive.cancel')
  @Get(':driveId/roles/:roleId/cancellation-impact')
  getRoleCancellationImpact(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('roleId') roleId: string,
    @Req() req: FastifyRequest,
  ): Promise<CancellationImpactSummary> {
    return this.drives.getCancellationImpact(auth, driveId, roleId, reqId(req));
  }

  @RequirePermission('drive.cancel')
  @Post(':driveId/cancel')
  @HttpCode(HttpStatus.OK)
  cancelDrive(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<{ drive: DriveDetailView; impact: CancellationImpactSummary }> {
    return this.drives.cancelDriveOrRole(auth, driveId, null, body, reqId(req));
  }

  @RequirePermission('drive.cancel')
  @Post(':driveId/roles/:roleId/cancel')
  @HttpCode(HttpStatus.OK)
  cancelRole(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('roleId') roleId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<{ drive: DriveDetailView; impact: CancellationImpactSummary }> {
    return this.drives.cancelDriveOrRole(auth, driveId, roleId, body, reqId(req));
  }

  @RequirePermission('drive.assign_coordinator')
  @Post(':driveId/assignments')
  @HttpCode(HttpStatus.OK)
  assignCoordinator(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<DriveDetailView> {
    return this.drives.assignCoordinator(auth, driveId, body, reqId(req));
  }

  @RequirePermission('drive.assign_coordinator')
  @Post(':driveId/assignments/:assignmentId/revoke')
  @HttpCode(HttpStatus.OK)
  revokeAssignment(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('assignmentId') assignmentId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<DriveDetailView> {
    return this.drives.revokeAssignment(auth, driveId, assignmentId, body, reqId(req));
  }

  /* ------------------------------------------------------------------------ */
  /* Direct PDF JD & Supporting Document Endpoints (Section A)                */
  /* ------------------------------------------------------------------------ */

  @RequirePermission('drive.document_manage')
  @Post(':driveId/documents')
  @HttpCode(HttpStatus.OK)
  uploadDocument(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Headers('x-document-meta') metaHeader: string | undefined,
    @Body() rawBody: unknown,
    @Req() req: FastifyRequest,
  ): Promise<DriveDetailView> {
    return this.drives.uploadDocument(auth, driveId, metaHeader, rawBody, reqId(req));
  }

  @RequirePermission('drive.document_manage')
  @Post(':driveId/documents/:documentId/replace')
  @HttpCode(HttpStatus.OK)
  replaceDocument(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('documentId') documentId: string,
    @Headers('x-document-meta') metaHeader: string | undefined,
    @Body() rawBody: unknown,
    @Req() req: FastifyRequest,
  ): Promise<DriveDetailView> {
    return this.drives.replaceDocument(
      auth,
      driveId,
      documentId,
      metaHeader,
      rawBody,
      reqId(req),
    );
  }

  @RequirePermission('drive.document_manage')
  @Patch(':driveId/documents/:documentId')
  updateDocument(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('documentId') documentId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<DriveDetailView> {
    return this.drives.updateDocument(auth, driveId, documentId, body, reqId(req));
  }

  @RequirePermission('drive.document_manage')
  @Post(':driveId/documents/:documentId/archive')
  @HttpCode(HttpStatus.OK)
  archiveDocument(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('documentId') documentId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<DriveDetailView> {
    return this.drives.archiveDocument(auth, driveId, documentId, body, reqId(req));
  }

  @RequirePermission('drive.document_read')
  @Get(':driveId/documents/:documentId/versions/:versionNo/preview')
  async previewDocumentVersion(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('documentId') documentId: string,
    @Param('versionNo') versionNo: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const file = await this.drives.readDocumentVersion(
      auth,
      driveId,
      documentId,
      versionNo,
      'PREVIEW',
      reqId(req),
    );
    reply
      .header('Content-Type', 'application/pdf')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', `inline; filename="${file.filename}"`)
      .header(
        'Content-Security-Policy',
        "default-src 'none'; frame-ancestors 'self'; object-src 'self'",
      )
      .header('Content-Length', String(file.buffer.length))
      .send(file.buffer);
  }

  @RequirePermission('drive.document_read')
  @Get(':driveId/documents/:documentId/versions/:versionNo/download')
  async downloadDocumentVersion(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('documentId') documentId: string,
    @Param('versionNo') versionNo: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const file = await this.drives.readDocumentVersion(
      auth,
      driveId,
      documentId,
      versionNo,
      'DOWNLOAD',
      reqId(req),
    );
    reply
      .header('Content-Type', 'application/pdf')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', `attachment; filename="${file.filename}"`)
      .header('Content-Length', String(file.buffer.length))
      .send(file.buffer);
  }
}
