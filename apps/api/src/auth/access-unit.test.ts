import { HttpStatus, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { assertSafeDevAuth } from '@placemd/contracts';
import { describe, expect, it, vi } from 'vitest';
import { loadApiEnv } from '../env.js';
import { AccessGuard } from './access.guard.js';
import { isPermissionAllowedForRole } from './authorization.service.js';
import {
  validateEntraVerifiedClaimShape,
  validateGoogleVerifiedClaimShape,
} from './identity-binding.js';
import {
  computeSessionCsrfToken,
  sha256Hex,
  verifyCsrfTokenConstantTime,
  type SessionService,
} from './session.service.js';

describe('Task 4.1 access-control unit invariants', () => {
  it('blocks dev auth in production/staging and enforces secure cookies & CSRF secret', () => {
    expect(() => assertSafeDevAuth('production', 'demo', true)).toThrow(/SECURITY_VIOLATION/);
    expect(() => assertSafeDevAuth('development', 'staging', true)).toThrow(/SECURITY_VIOLATION/);
    expect(() => assertSafeDevAuth('development', 'production', true)).toThrow(/SECURITY_VIOLATION/);
    expect(() =>
      loadApiEnv({ NODE_ENV: 'development', APP_MODE: 'staging', ENABLE_DEV_AUTH: 'true' }),
    ).toThrow(/SECURITY_VIOLATION/);
    expect(() =>
      loadApiEnv({
        NODE_ENV: 'production',
        APP_MODE: 'production',
        COOKIE_SECURE: 'false',
        SESSION_CSRF_SECRET: 'a'.repeat(32),
      }),
    ).toThrow(/COOKIE_SECURE=false/);
    expect(() =>
      loadApiEnv({
        NODE_ENV: 'production',
        APP_MODE: 'production',
        COOKIE_SECURE: 'true',
      }),
    ).toThrow(/SESSION_CSRF_SECRET/);

    // Ensures string "false" is NOT coerced to true
    const env = loadApiEnv({
      NODE_ENV: 'development',
      APP_MODE: 'demo',
      ENABLE_DEV_AUTH: 'false',
    });
    expect(env.ENABLE_DEV_AUTH).toBe(false);
    expect(env.cookieSecure).toBe(false);
  });

  it('validates post-verified OIDC (idp_issuer, idp_subject) claim shape strictly', () => {
    const g = validateGoogleVerifiedClaimShape(
      {
        iss: 'https://accounts.google.com',
        sub: 'google-sub-123',
        email: 'S01@nitdelhi.ac.in',
        email_verified: true,
        hd: 'nitdelhi.ac.in',
      },
      'nitdelhi.ac.in',
    );
    expect(g.idpIssuer).toBe('https://accounts.google.com');
    expect(g.idpSubject).toBe('google-sub-123');
    expect(() =>
      validateGoogleVerifiedClaimShape(
        { iss: 'https://accounts.google.com', sub: '123', email_verified: false, hd: 'nitdelhi.ac.in' },
        'nitdelhi.ac.in',
      ),
    ).toThrow(/OIDC_UNVERIFIED_EMAIL/);
    expect(() =>
      validateGoogleVerifiedClaimShape(
        { iss: 'https://accounts.google.com', sub: '123', email_verified: true, hd: 'gmail.com' },
        'nitdelhi.ac.in',
      ),
    ).toThrow(/OIDC_INVALID_HOSTED_DOMAIN/);

    const tenant = '11111111-2222-3333-4444-555555555555';
    const e = validateEntraVerifiedClaimShape(
      {
        iss: `https://login.microsoftonline.com/${tenant}/v2.0`,
        tid: tenant,
        sub: 'entra-pairwise-sub',
        oid: 'entra-oid-1',
      },
      tenant,
    );
    expect(e.idpSubject).toBe('entra-pairwise-sub');
    expect(() => validateEntraVerifiedClaimShape({ sub: 'x' }, 'common')).toThrow(/Multi-tenant/);
    expect(() =>
      validateEntraVerifiedClaimShape(
        { iss: 'https://login.microsoftonline.com/common/v2.0', tid: tenant, sub: 'x' },
        tenant,
      ),
    ).toThrow(/OIDC_INVALID_ISSUER/);
  });

  it('enforces deny-by-default permission matrix & session-bound CSRF tokens', () => {
    expect(isPermissionAllowedForRole('admin.audit_events.read', 'STUDENT')).toBe(false);
    expect(isPermissionAllowedForRole('admin.audit_events.read', 'COORDINATOR')).toBe(false);
    expect(isPermissionAllowedForRole('admin.audit_events.read', 'ADMIN')).toBe(true);
    expect(isPermissionAllowedForRole('drive.manage_read', 'STUDENT')).toBe(false);
    expect(isPermissionAllowedForRole('drive.manage_read', 'COORDINATOR')).toBe(true);
    expect(isPermissionAllowedForRole('unknown.action' as never, 'ADMIN')).toBe(false);

    const secret = 's'.repeat(40);
    const hashA = sha256Hex('token-a-000000000000000000000');
    const hashB = sha256Hex('token-b-000000000000000000000');
    const csrfA = computeSessionCsrfToken(hashA, secret);
    const csrfB = computeSessionCsrfToken(hashB, secret);
    expect(verifyCsrfTokenConstantTime(csrfA, csrfA)).toBe(true);
    expect(verifyCsrfTokenConstantTime(csrfA, csrfB)).toBe(false);
    expect(verifyCsrfTokenConstantTime(csrfA, undefined)).toBe(false);
    expect(verifyCsrfTokenConstantTime(csrfA, csrfA.slice(0, 10))).toBe(false);
  });

  it('fails closed when a route omits access-policy decorators', async () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(undefined),
    } as unknown as Reflector;
    const sessionSvc = {} as SessionService;
    const env = loadApiEnv({ NODE_ENV: 'test', APP_MODE: 'demo' });
    const guard = new AccessGuard(reflector, sessionSvc, env);

    const ctx = {
      getHandler: () => () => undefined,
      getClass: () => class Dummy {},
      switchToHttp: () => ({ getRequest: () => ({}) }),
    } as unknown as ExecutionContext;

    await expect(guard.canActivate(ctx)).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      code: 'MISSING_ACCESS_POLICY',
    });
  });
});
