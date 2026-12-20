import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { ActiveRoleGrant, PermissionAction, RoleCode } from '@placemd/contracts';

export const IS_PUBLIC_KEY = 'placemd:is_public';
export const IS_AUTHENTICATED_KEY = 'placemd:is_authenticated';
export const REQUIRED_ROLES_KEY = 'placemd:required_roles';
export const REQUIRED_PERMISSION_KEY = 'placemd:required_permission';

export interface RequestAuthContext {
  readonly userId: string;
  readonly canonicalCode: string;
  readonly fullName: string;
  readonly institutionalEmail: string;
  readonly isSyntheticDemo: boolean;
  readonly sessionId: string;
  readonly sessionTokenSha256: string;
  readonly activeRoleContext: RoleCode;
  readonly availableRoles: readonly ActiveRoleGrant[];
  readonly csrfToken: string;
  readonly expiresAt: Date;
}

/** Explicitly opts a route out of session authentication (e.g. health probes). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Requires a valid DB session and live active role grant (zero implied role bypass). */
export const Authenticated = () => SetMetadata(IS_AUTHENTICATED_KEY, true);

/** Requires the active session role context to match one of the listed roles. */
export const RequireRoles = (...roles: RoleCode[]) =>
  SetMetadata(REQUIRED_ROLES_KEY, roles);

/** Requires an explicit server-side permission granted to the active role context. */
export const RequirePermission = (permission: PermissionAction) =>
  SetMetadata(REQUIRED_PERMISSION_KEY, permission);

/** Retrieves the verified, frozen auth context attached by AccessGuard. */
export const CurrentAuth = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestAuthContext => {
    const req = ctx.switchToHttp().getRequest<{ authContext?: RequestAuthContext }>();
    if (!req.authContext) {
      throw new Error('RequestAuthContext missing on protected route.');
    }
    return req.authContext;
  },
);
