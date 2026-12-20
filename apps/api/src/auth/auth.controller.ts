import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  DevLoginRequestSchema,
  type OidcStatusResponse,
  type SessionResponse,
  SwitchRoleContextRequestSchema,
} from '@placemd/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ApiEnv } from '../env.js';
import { API_ENV_TOKEN } from '../tokens.js';
import {
  CurrentAuth,
  Public,
  RequirePermission,
  type RequestAuthContext,
} from './decorators.js';
import { AccessError } from './errors.js';
import { getSessionCookieName, SessionService } from './session.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(API_ENV_TOKEN) private readonly env: ApiEnv,
    private readonly sessionService: SessionService,
  ) {}

  /** Honest readiness probe for institutional OIDC (Q09 remains open). */
  @Public()
  @Get('oidc/status')
  getOidcStatus(): OidcStatusResponse {
    return {
      configured: false,
      provider: null,
      mode: this.env.APP_MODE,
      policyRef: 'Q09',
      detail:
        'Institutional SSO provider configuration is pending confirmation (Q09).',
    };
  }

  /**
   * Synthetic development/test-only sign-in endpoint.
   * Triple fail-closed: boot assertion + runtime flag check + `is_synthetic_demo = true`.
   */
  @Public()
  @Post('dev/login')
  @HttpCode(HttpStatus.OK)
  async devLogin(
    @Body() body: unknown,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<SessionResponse> {
    if (
      !this.env.ENABLE_DEV_AUTH ||
      this.env.APP_MODE !== 'demo' ||
      this.env.NODE_ENV === 'production'
    ) {
      throw new AccessError(
        HttpStatus.NOT_FOUND,
        'DEV_AUTH_DISABLED',
        'Endpoint is not available.',
      );
    }

    // Reject cross-origin login requests when Origin or Referer header is supplied
    const originHeader = req.headers.origin;
    const refererHeader = req.headers.referer;
    const rawOriginCandidate =
      typeof originHeader === 'string' && originHeader.trim()
        ? originHeader.trim()
        : typeof refererHeader === 'string' && refererHeader.trim()
          ? refererHeader.trim()
          : null;
    if (rawOriginCandidate !== null) {
      let origin = 'INVALID_ORIGIN';
      try {
        origin = new URL(rawOriginCandidate).origin;
      } catch {
        // Keep INVALID_ORIGIN sentinel to deny malformed origins below
      }
      if (!this.env.allowedOrigins.has(origin)) {
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'CSRF_ORIGIN_INVALID',
          'Cross-origin sign-in request blocked.',
        );
      }
    }

    const dto = DevLoginRequestSchema.parse(body);
    const created = await this.sessionService.devLogin(
      dto,
      typeof req.id === 'string' ? req.id : undefined,
    );

    const cookieName = getSessionCookieName(this.env.cookieSecure);
    reply.setCookie(cookieName, created.rawToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: this.env.cookieSecure,
      maxAge: this.env.SESSION_TTL_SECONDS,
    });

    return created.response;
  }

  @RequirePermission('session.read')
  @Get('session')
  getSession(@CurrentAuth() auth: RequestAuthContext): SessionResponse {
    return this.sessionService.toSessionResponse(auth);
  }

  @RequirePermission('session.switch_context')
  @Post('context')
  @HttpCode(HttpStatus.OK)
  async switchContext(
    @CurrentAuth() auth: RequestAuthContext,
    @Body() body: unknown,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<SessionResponse> {
    const dto = SwitchRoleContextRequestSchema.parse(body);
    const rotated = await this.sessionService.switchRoleContext(
      auth,
      dto.role,
      dto.seasonId,
      typeof req.id === 'string' ? req.id : undefined,
    );
    const cookieName = getSessionCookieName(this.env.cookieSecure);
    reply.setCookie(cookieName, rotated.rawToken, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: this.env.cookieSecure,
      maxAge: this.env.SESSION_TTL_SECONDS,
    });
    return rotated.response;
  }

  @RequirePermission('session.logout')
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @CurrentAuth() auth: RequestAuthContext,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<{ loggedOut: true }> {
    await this.sessionService.revokeSession(
      auth,
      'User signed out.',
      typeof req.id === 'string' ? req.id : undefined,
    );
    const cookieName = getSessionCookieName(this.env.cookieSecure);
    reply.clearCookie(cookieName, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: this.env.cookieSecure,
    });
    return { loggedOut: true };
  }
}
