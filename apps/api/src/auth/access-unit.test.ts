import fs from 'node:fs';
import path from 'node:path';
import { HttpStatus, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { assertSafeDevAuth, isLoopbackHost } from '@placemd/contracts';
import { describe, expect, it, vi } from 'vitest';
import { loadApiEnv } from '../env.js';
import { AccessGuard } from './access.guard.js';
import { isPermissionAllowedForRole } from './authorization.service.js';
import { isPrivateApiCachePath, mergeVaryWithCookie } from './cache-policy.js';
import { writeDenialAuditSafely } from './denial-audit.js';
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

  it('enforces loopback-only binding & origins when ENABLE_DEV_AUTH=true (PM-01)', () => {
    expect(isLoopbackHost('127.0.0.1')).toBe(true);
    expect(isLoopbackHost('localhost')).toBe(true);
    expect(isLoopbackHost('::1')).toBe(true);
    expect(isLoopbackHost('[::1]')).toBe(true);
    expect(isLoopbackHost('0.0.0.0')).toBe(false);
    expect(isLoopbackHost('::')).toBe(false);
    expect(isLoopbackHost('192.168.1.25')).toBe(false);
    expect(isLoopbackHost('portal.nitdelhi.ac.in')).toBe(false);
    expect(isLoopbackHost('')).toBe(false);

    // Valid loopback configs accepted
    for (const host of ['127.0.0.1', 'localhost', '::1', '[::1]']) {
      expect(() =>
        loadApiEnv({
          NODE_ENV: 'development',
          APP_MODE: 'demo',
          ENABLE_DEV_AUTH: 'true',
          API_HOST: host,
          WEB_ORIGIN: 'http://127.0.0.1:5173',
        }),
      ).not.toThrow();
    }

    // Missing opt-in defaults strictly to false
    expect(loadApiEnv({ NODE_ENV: 'development', APP_MODE: 'demo' }).ENABLE_DEV_AUTH).toBe(false);

    // Wildcard & non-loopback bindings rejected before opening a listener
    for (const host of ['0.0.0.0', '::', '192.168.1.10', 'example.invalid']) {
      expect(() =>
        loadApiEnv({
          NODE_ENV: 'development',
          APP_MODE: 'demo',
          ENABLE_DEV_AUTH: 'true',
          API_HOST: host,
        }),
      ).toThrow(/SECURITY_VIOLATION/);
    }

    // Non-loopback WEB_ORIGIN or ALLOWED_ORIGINS rejected when dev auth enabled
    expect(() =>
      loadApiEnv({
        NODE_ENV: 'development',
        APP_MODE: 'demo',
        ENABLE_DEV_AUTH: 'true',
        API_HOST: '127.0.0.1',
        WEB_ORIGIN: 'https://portal.nitdelhi.ac.in',
      }),
    ).toThrow(/loopback browser origins/);
    expect(() =>
      loadApiEnv({
        NODE_ENV: 'development',
        APP_MODE: 'demo',
        ENABLE_DEV_AUTH: 'true',
        API_HOST: '127.0.0.1',
        WEB_ORIGIN: 'http://127.0.0.1:5173',
        ALLOWED_ORIGINS: 'http://127.0.0.1:5173, https://evil.invalid',
      }),
    ).toThrow(/loopback browser origins/);

    // Production with dev auth rejected
    expect(() =>
      loadApiEnv({
        NODE_ENV: 'production',
        APP_MODE: 'production',
        ENABLE_DEV_AUTH: 'true',
        API_HOST: '127.0.0.1',
        COOKIE_SECURE: 'true',
        SESSION_CSRF_SECRET: 's'.repeat(40),
      }),
    ).toThrow(/SECURITY_VIOLATION/);

    // Vite dev server config enforces loopback host, allowedHosts, and proxy guard
    const viteCfg = fs.readFileSync(
      path.resolve(process.cwd(), '../web/vite.config.ts'),
      'utf8',
    );
    expect(viteCfg).toContain("host: '127.0.0.1'");
    expect(viteCfg).toContain("allowedHosts: ['127.0.0.1', 'localhost']");
    expect(viteCfg).toContain('assertLoopbackDevProxyTarget');
  });

  it('merges Vary: Cookie cleanly & scopes private no-store policy to API routes (PM-02)', () => {
    expect(isPrivateApiCachePath('/api/auth/session')).toBe(true);
    expect(isPrivateApiCachePath('/api/admin/audit-events?limit=20')).toBe(true);
    expect(isPrivateApiCachePath('/api/records/seasons/abc/me')).toBe(true);
    expect(isPrivateApiCachePath('/api/access/drives/123')).toBe(true);
    expect(isPrivateApiCachePath('/api/health/live')).toBe(false);
    expect(isPrivateApiCachePath('/api/health/ready')).toBe(false);
    expect(isPrivateApiCachePath('/api/auth/oidc/status')).toBe(false);
    expect(isPrivateApiCachePath('/assets/index-abc.js')).toBe(false);

    expect(mergeVaryWithCookie(undefined)).toBe('Cookie');
    expect(mergeVaryWithCookie('Origin')).toBe('Origin, Cookie');
    expect(mergeVaryWithCookie('Origin, cookie')).toBe('Origin, cookie');
    expect(mergeVaryWithCookie(['Origin', 'Accept-Encoding'])).toBe(
      'Origin, Accept-Encoding, Cookie',
    );
  });

  it('logs sanitized diagnostic and fails safely without throwing over denial if audit DB errors (PM-03)', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fakeDb = {
      insert: () => ({
        values: vi.fn().mockRejectedValue(Object.assign(new Error('DB down secret=tok123'), { code: '08006' })),
      }),
    } as unknown as Parameters<typeof writeDenialAuditSafely>[0];

    const ok = await writeDenialAuditSafely(fakeDb, {
      actorUserId: '11111111-1111-4111-8111-111111111111',
      actingRoleContext: 'STUDENT',
      entityType: 'drive',
      entityId: '22222222-2222-4222-8222-222222222222',
      action: 'UNASSIGNED_DRIVE_DENIED',
      reason: 'Denied test',
      requestId: 'req-audit-outage-1',
    });

    expect(ok).toBe(false);
    expect(errSpy).toHaveBeenCalledTimes(1);
    const logged = String(errSpy.mock.calls[0]?.[0] ?? '');
    expect(logged).toContain('AUDIT_PERSISTENCE_FAILED');
    expect(logged).toContain('req-audit-outage-1');
    expect(logged).not.toContain('tok123');
    errSpy.mockRestore();
  });
});
