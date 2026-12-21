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
import type {
  CorrectionRequestItem,
  ReviewerCorrectionItem,
  StudentRecordsView,
} from '@placemd/contracts';
import type { FastifyRequest } from 'fastify';
import {
  CurrentAuth,
  RequirePermission,
  type RequestAuthContext,
} from '../auth/decorators.js';
import { RecordsService } from './records.service.js';

/**
 * Private cache-control headers (`private, no-store, max-age=0`, `Vary: ..., Cookie`)
 * are enforced centrally via `registerPrivateCachePolicy` (`PM-02`).
 */
@Controller('records')
export class RecordsController {
  constructor(private readonly recordsService: RecordsService) {}

  @RequirePermission('records.read_own')
  @Get('seasons/:seasonId/me')
  getStudentRecords(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('seasonId') seasonId: string,
    @Req() req: FastifyRequest,
  ): Promise<StudentRecordsView> {
    return this.recordsService.getStudentRecordsView(
      auth,
      seasonId,
      typeof req.id === 'string' ? req.id : undefined,
    );
  }

  @RequirePermission('records.correction_submit')
  @Post('seasons/:seasonId/corrections')
  @HttpCode(HttpStatus.OK)
  submitCorrection(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('seasonId') seasonId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<{ item: CorrectionRequestItem; idempotentReplay: boolean }> {
    return this.recordsService.submitCorrectionRequest(
      auth,
      seasonId,
      body,
      typeof req.id === 'string' ? req.id : undefined,
    );
  }

  @RequirePermission('records.review_queue')
  @Get('review/corrections')
  listReviewQueue(
    @CurrentAuth() auth: RequestAuthContext,
    @Query('seasonId') seasonId?: string,
    @Query('status') status?: string,
  ): Promise<ReviewerCorrectionItem[]> {
    return this.recordsService.listReviewQueue(auth, { seasonId, status });
  }

  @RequirePermission('records.correction_decide')
  @Post('review/corrections/:id/decision')
  @HttpCode(HttpStatus.OK)
  decideCorrection(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<ReviewerCorrectionItem> {
    return this.recordsService.decideCorrection(
      auth,
      id,
      body,
      typeof req.id === 'string' ? req.id : undefined,
    );
  }

  @RequirePermission('records.writeback_ack')
  @Post('review/corrections/:id/acknowledge')
  @HttpCode(HttpStatus.OK)
  acknowledgeWriteback(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<{ item: ReviewerCorrectionItem; idempotentReplay: boolean }> {
    return this.recordsService.acknowledgeWriteback(
      auth,
      id,
      body,
      typeof req.id === 'string' ? req.id : undefined,
    );
  }

  @RequirePermission('records.correction_decide')
  @Post('review/corrections/:id/resolve-stale')
  @HttpCode(HttpStatus.OK)
  resolveStaleCorrection(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<{ closedItem: ReviewerCorrectionItem; replacementItem: ReviewerCorrectionItem | null }> {
    return this.recordsService.resolveStaleCorrection(
      auth,
      id,
      body,
      typeof req.id === 'string' ? req.id : undefined,
    );
  }
}
