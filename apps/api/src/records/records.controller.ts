import {
  Body,
  Controller,
  Get,
  Header,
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

@Controller('records')
export class RecordsController {
  constructor(private readonly recordsService: RecordsService) {}

  @RequirePermission('records.read_own')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @Header('Expires', '0')
  @Header('Vary', 'Cookie')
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
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @Header('Expires', '0')
  @Header('Vary', 'Cookie')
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
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @Header('Expires', '0')
  @Header('Vary', 'Cookie')
  @Get('review/corrections')
  listReviewQueue(
    @CurrentAuth() auth: RequestAuthContext,
    @Query('seasonId') seasonId?: string,
    @Query('status') status?: string,
  ): Promise<ReviewerCorrectionItem[]> {
    return this.recordsService.listReviewQueue(auth, { seasonId, status });
  }

  @RequirePermission('records.correction_decide')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @Header('Expires', '0')
  @Header('Vary', 'Cookie')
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
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @Header('Expires', '0')
  @Header('Vary', 'Cookie')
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
}
