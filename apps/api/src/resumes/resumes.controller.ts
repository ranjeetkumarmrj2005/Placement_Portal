import { Body, Controller, Get, Inject, Param, Put, Req } from '@nestjs/common';
import type { StudentResumesView } from '@placemd/contracts';
import type { FastifyRequest } from 'fastify';
import {
  CurrentAuth,
  RequirePermission,
  type RequestAuthContext,
} from '../auth/decorators.js';
import { ResumesService } from './resumes.service.js';

/**
 * Private cache-control headers (`private, no-store, max-age=0`, `Vary: ..., Cookie`)
 * are enforced centrally via `registerPrivateCachePolicy` (`PM-02`).
 */
@Controller('resumes')
export class ResumesController {
  constructor(@Inject(ResumesService) private readonly resumes: ResumesService) {}

  @RequirePermission('resumes.read_own')
  @Get('seasons/:seasonId/me')
  getMyResumes(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('seasonId') seasonId: string,
    @Req() req: FastifyRequest,
  ): Promise<StudentResumesView> {
    return this.resumes.getStudentResumesView(
      auth,
      seasonId,
      typeof req.id === 'string' ? req.id : undefined,
    );
  }

  @RequirePermission('resumes.update_own')
  @Put('seasons/:seasonId/me')
  updateMyResume(
    @CurrentAuth() auth: RequestAuthContext,
    @Param('seasonId') seasonId: string,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
  ): Promise<{ view: StudentResumesView; idempotentReplay: boolean }> {
    return this.resumes.updateResumeLink(
      auth,
      seasonId,
      body,
      typeof req.id === 'string' ? req.id : undefined,
    );
  }
}
