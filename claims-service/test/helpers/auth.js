import {generateKeyPair, SignJWT} from 'jose';
import {createAuthenticate} from '../../middleware/auth.middleware.js';

export const TEST_ISSUER = 'claims-intake-test';
export const TEST_AUDIENCE = 'claims-intake-api-test';

export const makeKeys = () => generateKeyPair('RS256', {extractable: true});

// Signs a token shaped like the ones user-service issues. `overrides` adds or replaces
// payload claims; `options` changes issuer, audience, expiry or header for negative tests.
export const signTestToken = ({sub, email, role, ...overrides}, privateKey, options = {}) =>
  new SignJWT({id: sub, email, role, ...overrides})
    .setProtectedHeader({alg: 'RS256', ...options.header})
    .setSubject(sub)
    .setIssuer(options.issuer ?? TEST_ISSUER)
    .setAudience(options.audience ?? TEST_AUDIENCE)
    .setIssuedAt(options.issuedAt)
    .setExpirationTime(options.expiresAt ?? '1h')
    .sign(privateKey);

// The authenticate middleware wired to a test public key instead of the remote JWKS.
export const testAuthenticate = (publicKey) =>
  createAuthenticate({getKey: publicKey, issuer: TEST_ISSUER, audience: TEST_AUDIENCE});

export const bearer = (token) => ({Authorization: `Bearer ${token}`});
