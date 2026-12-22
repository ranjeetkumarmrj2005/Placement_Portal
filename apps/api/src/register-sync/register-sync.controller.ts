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
  RegisterSyncPreviewView,
  RegisterSyncWorkspaceView,
} from '@placemd/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  CurrentAuth,
  RequirePermission,
  type RequestAuthContext,
} from '../auth/decorators.js';
import { XLSX_MIME_TYPE } from '../excel/excel-limits.js';
import { RegisterSyncService } from './register-sync.service.js';

function reqId(req: FastifyRequest): string | undefined {
  return typeof req.id === 'string' ? req.id : undefined;
}

/**
 * Administrator-only Bulk Verified Academic Register Sync API (Task 5.2b / PM-14).
 * Distinct from Coordinator Eligibility Roster Import; zero PlaceD rule evaluation.
 */
@Controller('admin/register-sync')
export class RegisterSyncController {
  constructor(
    @Inject(RegisterSyncService) private readonly registerSync: RegisterSyncService,
  ) {}

  @RequirePermission('register_sync.read')
  @Get()
  getWorkspace(
    @CurrentAuth() auth: RequestAuthContext,
    @Query('seasonId') seasonId?: string,
  ): Promise<RegisterSyncWorkspaceView> {
    return this.registerSync.getWorkspace(auth, seasonId);
  }

  @RequirePermission('register_sync.manage')
  @Get('template')
  async downloadTemplate(
    @CurrentAuth() auth: RequestAuthContext,
    @Query('seasonId') seasonId: string | undefined,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const file = await this.registerSync.downloadTemplate(auth, seasonId);
    reply
      .header('Content-Type', XLSX_MIME_TYPE)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', `attachment; filename="${file.filename}"`)
      .header('Content-Length', String(file.buffer.length))
      .send(file.buffer);
  }

  @RequirePermission('register_sync.manage')
  @Post('batches/stage')
  @HttpCode(HttpStatus.OK)
  stageBatch(
    @CurrentAuth() auth: RequestAuthContext,
    @Headers('x-register-sync-meta') metaHeader: string | undefined,
    @Body() rawBody: unknown,
    @Req() req: FastifyRequest,
  ): Promise<RegisterSyncPreviewView> {
    return this.registerSync.stageBatch(auth, metaHeader, rawBody, reqId(req));
  }

  @RequirePermission('register_sync.read')
  @Get('batches/:batchId/preview')
  getBatchPreview(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('batchId') batchId: string,
    @Query() query: Record<string, unknown>,
  ): Promise<RegisterSyncPreviewView> {
    return this.registerSync.getBatchPreview(auth, batchId, query);
  }

  @RequirePermission('register_sync.manage')
  @Get('batches/:batchId/report')
  async downloadValidationReport(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('batchId') batchId: string,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const file = await this.registerSync.downloadValidationReport(auth, batchId);
    reply
      .header('Content-Type', XLSX_MIME_TYPE)
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', `attachment; filename="${file.filename}"`)
      .header('Content-Length', String(file.buffer.length))
      .send(file.buffer);
  }

  @RequirePermission('register_sync.manage')
  @Post('batches/:batchId/confirm')
  @HttpCode(HttpStatus.OK)
  confirmBatch(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('batchId') batchId: string,
    @Body() rawBody: unknown,
    @Req() req: FastifyRequest,
  ): Promise<{
    workspace: RegisterSyncWorkspaceView;
    batch: RegisterSyncPreviewView['batch'];
    idempotentReplay: boolean;
  }> {
    return this.registerSync.confirmBatch(auth, batchId, rawBody, reqId(req));
  }

  @RequirePermission('register_sync.manage')
  @Post('batches/:batchId/cancel')
  @HttpCode(HttpStatus.OK)
  cancelBatch(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('batchId') batchId: string,
    @Body() rawBody: unknown,
    @Req() req: FastifyRequest,
  ): Promise<RegisterSyncWorkspaceView> {
    return this.registerSync.cancelBatch(auth, batchId, rawBody, reqId(req));
  }
}
