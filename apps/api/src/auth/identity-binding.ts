/**
 * Pure post-verification OIDC claim-shape helpers implementing
 * docs/ARCHITECTURE.md §4.4 (Q09 remains PENDING CONFIRMATION).
 *
 * SECURITY WARNING — NOT COMPLETE AUTHENTICATION:
 * These functions perform NO cryptographic JWT signature verification (JWKS),
 * NO `aud` check, NO `exp`/`nbf`/`iat` validation, NO `PKCE`, NO `state`,
 * and NO `nonce` validation. Do NOT pass unverified token payloads to them.
 * Complete protocol verification must be executed by `openid-client` v6
 * during Task 9.2 before calling these helpers to extract `(idp_issuer, idp_subject)`.
 */
export interface VerifiedIdentityKey {
  idpIssuer: string;
  idpSubject: string;
  hostedDomain?: string;
  tenantId?: string;
  objectId?: string;
  verifiedEmail?: string;
}

export interface GooglePostVerifiedClaims {
  iss?: string;
  sub?: string;
  email?: string;
  email_verified?: boolean;
  hd?: string;
}

export interface EntraPostVerifiedClaims {
  iss?: string;
  sub?: string;
  tid?: string;
  oid?: string;
  email?: string;
}

const GOOGLE_ISSUERS = new Set([
  'https://accounts.google.com',
  'accounts.google.com',
]);

export function validateGoogleVerifiedClaimShape(
  claims: GooglePostVerifiedClaims,
  expectedHostedDomain: string,
): VerifiedIdentityKey {
  if (!claims.iss || !GOOGLE_ISSUERS.has(claims.iss)) {
    throw new Error('OIDC_INVALID_ISSUER: Untrusted Google issuer.');
  }
  if (!claims.sub || !claims.sub.trim()) {
    throw new Error('OIDC_MISSING_SUBJECT: Missing immutable Google sub claim.');
  }
  if (claims.email_verified !== true) {
    throw new Error('OIDC_UNVERIFIED_EMAIL: email_verified must be strictly true.');
  }
  if (claims.hd !== expectedHostedDomain) {
    throw new Error('OIDC_INVALID_HOSTED_DOMAIN: Account does not belong to allowed domain.');
  }
  return {
    idpIssuer: 'https://accounts.google.com',
    idpSubject: claims.sub.trim(),
    hostedDomain: claims.hd,
    verifiedEmail: claims.email?.trim().toLowerCase(),
  };
}

export function validateEntraVerifiedClaimShape(
  claims: EntraPostVerifiedClaims,
  expectedTenantId: string,
): VerifiedIdentityKey {
  const normalizedTenant = expectedTenantId.trim().toLowerCase();
  if (
    !normalizedTenant ||
    normalizedTenant === 'common' ||
    normalizedTenant === 'organizations' ||
    normalizedTenant === 'consumers'
  ) {
    throw new Error('OIDC_INVALID_TENANT_CONFIG: Multi-tenant Entra endpoints are forbidden.');
  }
  const expectedIssuer = `https://login.microsoftonline.com/${normalizedTenant}/v2.0`;
  if (claims.iss !== expectedIssuer) {
    throw new Error('OIDC_INVALID_ISSUER: Entra issuer does not match pinned tenant.');
  }
  if (claims.tid?.toLowerCase() !== normalizedTenant) {
    throw new Error('OIDC_INVALID_TENANT: Entra tid claim mismatch.');
  }
  if (!claims.sub || !claims.sub.trim()) {
    throw new Error('OIDC_MISSING_SUBJECT: Missing pairwise Entra sub claim.');
  }
  return {
    idpIssuer: expectedIssuer,
    idpSubject: claims.sub.trim(),
    tenantId: normalizedTenant,
    objectId: claims.oid?.trim(),
  };
}
