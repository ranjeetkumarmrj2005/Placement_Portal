import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  CSRF_HEADER_NAME,
  type PermissionAction,
  type RoleCode,
} from '@placemd/contracts';
import type { FastifyRequest } from 'fastify';
import type { ApiEnv } from '../env.js';
import { API_ENV_TOKEN } from '../tokens.js';
import { isPermissionAllowedForRole } from './authorization.service.js';
import {
  IS_AUTHENTICATED_KEY,
  IS_PUBLIC_KEY,
  REQUIRED_PERMISSION_KEY,
  REQUIRED_ROLES_KEY,
  type RequestAuthContext,
} from './decorators.js';
import { AccessError } from './errors.js';
import {
  getSessionCookieName,
  SessionService,
  verifyCsrfTokenConstantTime,
} from './session.service.js';

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function extractRequestOrigin(req: FastifyRequest): string | null {
  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && originHeader.trim()) {
    try {
      return new URL(originHeader.trim()).origin;
    } catch {
      return 'INVALID_ORIGIN';
    }
  }
  const referer = req.headers.referer;
  if (typeof referer === 'string' && referer.trim()) {
    try {
      return new URL(referer.trim()).origin;
    } catch {
      return 'INVALID_ORIGIN';
    }
  }
  return null;
}

/**
 * Global deny-by-default authorization guard (`APP_GUARD`).
 * - Routes without `@Public()` AND without an explicit auth policy fail closed (`403`).
 * - Never trusts client-supplied role, user ID, roll number, or assignment headers/body.
 * - Enforces session expiry (`clock_timestamp()`), revocation, live role grants,
 *   Origin/Referer allowlist, and constant-time session-bound CSRF tokens on writes.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessionService: SessionService,
    @Inject(API_ENV_TOKEN) private readonly env: ApiEnv,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];

    const isPublic = this.reflector.getAllAndOverride<boolean>(
      IS_PUBLIC_KEY,
      targets,
    );
    if (isPublic) return true;

    const isAuthenticatedOnly = this.reflector.getAllAndOverride<boolean>(
      IS_AUTHENTICATED_KEY,
      targets,
    );
    const requiredRoles = this.reflector.getAllAndOverride<RoleCode[] | undefined>(
      REQUIRED_ROLES_KEY,
      targets,
    );
    const requiredPermission = this.reflector.getAllAndOverride<
      PermissionAction | undefined
    >(REQUIRED_PERMISSION_KEY, targets);

    // Deny-by-default when a route forgets an explicit access policy decorator
    if (
      !isAuthenticatedOnly &&
      (!requiredRoles || requiredRoles.length === 0) &&
      !requiredPermission
    ) {
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'MISSING_ACCESS_POLICY',
        'Access denied: no access policy declared for this route.',
      );
    }

    const req = context.switchToHttp().getRequest<
      FastifyRequest & {
        cookies?: Record<string, string | undefined>;
        authContext?: RequestAuthContext;
      }
    >();

    const cookieName = getSessionCookieName(this.env.cookieSecure);
    const rawToken = req.cookies?.[cookieName];

    if (!rawToken) {
      throw new AccessError(
        HttpStatus.UNAUTHORIZED,
        'AUTHENTICATION_REQUIRED',
        'Sign in to access this resource.',
      );
    }

    const auth = await this.sessionService.resolveSession(rawToken);

    // Enforce Origin/Referer allowlist + constant-time CSRF token on state-changing verbs
    if (STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
      const requestOrigin = extractRequestOrigin(req);
      if (requestOrigin !== null && !this.env.allowedOrigins.has(requestOrigin)) {
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'CSRF_ORIGIN_INVALID',
          'Cross-origin state-changing request blocked.',
        );
      }
      const suppliedCsrf = req.headers[CSRF_HEADER_NAME];
      const csrfValue = Array.isArray(suppliedCsrf) ? suppliedCsrf[0] : suppliedCsrf;
      if (!verifyCsrfTokenConstantTime(auth.csrfToken, csrfValue)) {
        throw new AccessError(
          HttpStatus.FORBIDDEN,
          'CSRF_TOKEN_INVALID',
          'Missing or invalid CSRF protection token.',
        );
      }
    }

    // Strict active-role-context checks (dual-role privileges never merge)
    if (
      requiredRoles &&
      requiredRoles.length > 0 &&
      !requiredRoles.includes(auth.activeRoleContext)
    ) {
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'INSUFFICIENT_ROLE',
        'Your current role context does not permit this operation.',
      );
    }

    if (
      requiredPermission &&
      !isPermissionAllowedForRole(requiredPermission, auth.activeRoleContext)
    ) {
      throw new AccessError(
        HttpStatus.FORBIDDEN,
        'INSUFFICIENT_PERMISSION',
        'Your current role context lacks the required permission.',
      );
    }

    req.authContext = auth;
    return true;
  }
}
