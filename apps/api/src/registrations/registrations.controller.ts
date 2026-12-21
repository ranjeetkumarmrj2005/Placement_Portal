import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import type {
  RegistrationReceipt,
  SeasonRegistrationView,
  StudentSeasonSummary,
} from '@placemd/contracts';
import type { FastifyRequest } from 'fastify';
import {
  CurrentAuth,
  RequirePermission,
  type RequestAuthContext,
} from '../auth/decorators.js';
import { RegistrationsService } from './registrations.service.js';

/**
 * Private cache-control headers (`private, no-store, max-age=0`, `Vary: ..., Cookie`)
 * are enforced centrally via `registerPrivateCachePolicy` (`PM-02`).
 */
@Controller('registrations')
export class RegistrationsController {
  constructor(private readonly registrationsService: RegistrationsService) {}

  @RequirePermission('registration.read')
  @Get('seasons')
  listSeasons(@CurrentAuth() auth: RequestAuthContext): Promise<StudentSeasonSummary[]> {
    return this.registrationsService.listStudentSeasons(auth);
  }

  @RequirePermission('registration.read')
  @Get('seasons/:seasonId')
  getSeasonRegistration(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('seasonId') seasonId: string,
    @Req() req: FastifyRequest,
  ): Promise<SeasonRegistrationView> {
    return this.registrationsService.getRegistrationView(
      auth,
      seasonId,
      typeof req.id === 'string' ? req.id : undefined,
    );
  }

  @RequirePermission('registration.draft_save')
  @Put('seasons/:seasonId/draft')
  @HttpCode(HttpStatus.OK)
  saveDraft(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('seasonId') seasonId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<SeasonRegistrationView> {
    return this.registrationsService.saveDraft(
      auth,
      seasonId,
      body,
      typeof req.id === 'string' ? req.id : undefined,
    );
  }

  @RequirePermission('registration.submit')
  @Post('seasons/:seasonId/submit')
  @HttpCode(HttpStatus.OK)
  submitRegistration(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('seasonId') seasonId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<RegistrationReceipt> {
    return this.registrationsService.submitRegistration(
      auth,
      seasonId,
      body,
      typeof req.id === 'string' ? req.id : undefined,
    );
  }
}
