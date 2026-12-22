import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type {
  EligibilityRunPreviewView,
  RoleEligibilityWorkspaceView,
  RosterRevisionComparisonView,
} from '@placemd/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  CurrentAuth,
  RequirePermission,
  type RequestAuthContext,
} from '../auth/decorators.js';
import { XLSX_MIME_TYPE } from '../excel/excel-limits.js';
import { EligibilityService } from './eligibility.service.js';

function reqId(req: FastifyRequest): string | undefined {
  return typeof req.id === 'string' ? req.id : undefined;
}

@Controller('drives/:driveId/roles/:roleId/eligibility')
export class EligibilityController {
  constructor(
    @Inject(EligibilityService) private readonly eligibility: EligibilityService,
  ) {}

  @RequirePermission('eligibility.read')
  @Get()
  getWorkspace(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('roleId') roleId: string,
    @Query() query: Record<string, unknown>,
  ): Promise<RoleEligibilityWorkspaceView> {
    return this.eligibility.getWorkspace(auth, driveId, roleId, query);
  }

  @RequirePermission('eligibility.manage')
  @Get('template')
  async downloadTemplate(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('roleId') roleId: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const file = await this.eligibility.downloadTemplate(auth, driveId, roleId, reqId(req));
    reply
      .header('Content-Type', XLSX_MIME_TYPE)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', `attachment; filename="${file.filename}"`)
      .header('Content-Length', String(file.buffer.length))
      .send(file.buffer);
  }

  @RequirePermission('eligibility.manage')
  @Post('runs/stage')
  @HttpCode(HttpStatus.OK)
  stageImport(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('roleId') roleId: string,
    @Headers('x-eligibility-meta') metaHeader: string | undefined,
    @Body() rawBody: unknown,
    @Req() req: FastifyRequest,
  ): Promise<EligibilityRunPreviewView> {
    return this.eligibility.stageImport(
      auth,
      driveId,
      roleId,
      metaHeader,
      rawBody,
      reqId(req),
    );
  }

  @RequirePermission('eligibility.manage')
  @Get('runs/:runId/preview')
  getRunPreview(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('roleId') roleId: string,
    @Param('runId') runId: string,
    @Query() query: Record<string, unknown>,
    @Req() req: FastifyRequest,
  ): Promise<EligibilityRunPreviewView> {
    return this.eligibility.getRunPreview(auth, driveId, roleId, runId, query, reqId(req));
  }

  @RequirePermission('eligibility.manage')
  @Get('runs/:runId/report')
  async downloadValidationReport(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('roleId') roleId: string,
    @Param('runId') runId: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const file = await this.eligibility.downloadValidationReport(
      auth,
      driveId,
      roleId,
      runId,
      reqId(req),
    );
    reply
      .header('Content-Type', XLSX_MIME_TYPE)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', `attachment; filename="${file.filename}"`)
      .header('Content-Length', String(file.buffer.length))
      .send(file.buffer);
  }

  @RequirePermission('eligibility.manage')
  @Post('runs/:runId/confirm')
  @HttpCode(HttpStatus.OK)
  confirmRun(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('roleId') roleId: string,
    @Param('runId') runId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<{
    workspace: RoleEligibilityWorkspaceView;
    revisionNo: number;
    idempotentReplay: boolean;
  }> {
    return this.eligibility.confirmRun(auth, driveId, roleId, runId, body, reqId(req));
  }

  @RequirePermission('eligibility.manage')
  @Post('runs/:runId/discard')
  @HttpCode(HttpStatus.OK)
  discardRun(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('roleId') roleId: string,
    @Param('runId') runId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<RoleEligibilityWorkspaceView> {
    return this.eligibility.discardRun(auth, driveId, roleId, runId, body, reqId(req));
  }

  @RequirePermission('eligibility.read')
  @Get('revisions/:targetRevNo/compare')
  compareRevisions(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('driveId') driveId: string,
    @Param('roleId') roleId: string,
    @Param('targetRevNo') targetRevNo: string,
    @Query('base') baseRevNo?: string,
    @Query() query?: Record<string, unknown>,
  ): Promise<RosterRevisionComparisonView> {
    return this.eligibility.compareRevisions(auth, driveId, roleId, targetRevNo, baseRevNo, query);
  }
}
