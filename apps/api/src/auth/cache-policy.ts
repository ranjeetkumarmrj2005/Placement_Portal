import type { FastifyInstance } from 'fastify';

export const PRIVATE_NO_STORE_CACHE_CONTROL = 'private, no-store, max-age=0';

const PUBLIC_CACHE_EXEMPT_PREFIXES = ['/api/health/'];
const PUBLIC_CACHE_EXEMPT_EXACT = new Set(['/api/auth/oidc/status']);

/**
 * Returns true for every API path requiring strict private, non-cacheable handling (`PM-02`).
 * Uses a deny-by-default rule for `/api/*` so newly added authenticated endpoints inherit
 * protection automatically, while leaving non-API public static assets unaffected.
 */
export function isPrivateApiCachePath(rawUrl: string): boolean {
  const pathname = rawUrl.split('?')[0] ?? rawUrl;
  if (!pathname.startsWith('/api/')) return false;
  if (PUBLIC_CACHE_EXEMPT_EXACT.has(pathname)) return false;
  return !PUBLIC_CACHE_EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Merges `Cookie` into an existing `Vary` header value without discarding values such as `Origin`.
 */
export function mergeVaryWithCookie(
  existing: string | number | readonly string[] | undefined,
): string {
  const tokens: string[] = [];
  const seen = new Set<string>();

  const pushToken = (raw: string) => {
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const lower = trimmed.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        tokens.push(trimmed);
      }
    }
  };

  if (Array.isArray(existing)) {
    for (const entry of existing) pushToken(String(entry));
  } else if (existing !== undefined) {
    pushToken(String(existing));
  }

  if (!seen.has('cookie')) {
    tokens.push('Cookie');
  }
  return tokens.join(', ');
}

/**
 * Registers the centralized Fastify `onSend` hook guaranteeing `private, no-store`
 * protections and `Vary: ..., Cookie` on all authenticated/sensitive API responses,
 * including `401`, `403`, `404`, `409`, and `500` error responses.
 */
export function registerPrivateCachePolicy(fastify: FastifyInstance): void {
  fastify.addHook('onSend', async (request, reply, payload) => {
    if (isPrivateApiCachePath(request.url)) {
      reply.header('Cache-Control', PRIVATE_NO_STORE_CACHE_CONTROL);
      reply.header('Pragma', 'no-cache');
      reply.header('Expires', '0');
      reply.header('Vary', mergeVaryWithCookie(reply.getHeader('vary')));
    }
    return payload;
  });
}
