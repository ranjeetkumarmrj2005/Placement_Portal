import {
  Body,
  Controller,
  Get,
  Header,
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

@Controller('registrations')
export class RegistrationsController {
  constructor(private readonly registrationsService: RegistrationsService) {}

  @RequirePermission('registration.read')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @Header('Expires', '0')
  @Header('Vary', 'Cookie')
  @Get('seasons')
  listSeasons(@CurrentAuth() auth: RequestAuthContext): Promise<StudentSeasonSummary[]> {
    return this.registrationsService.listStudentSeasons(auth);
  }

  @RequirePermission('registration.read')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @Header('Expires', '0')
  @Header('Vary', 'Cookie')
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
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @Header('Expires', '0')
  @Header('Vary', 'Cookie')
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
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, private')
  @Header('Pragma', 'no-cache')
  @Header('Expires', '0')
  @Header('Vary', 'Cookie')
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
