import {describe, it, expect, beforeAll, afterEach, vi} from 'vitest';
import {generateKeyPairSync} from 'node:crypto';
import {createLocalJWKSet, decodeProtectedHeader, importPKCS8, jwtVerify, SignJWT} from 'jose';
import request from 'supertest';

const ISSUER = 'claims-intake-test';
const AUDIENCE = 'claims-intake-api-test';

const makePrivateKeyPem = () => {
  const {privateKey} = generateKeyPairSync('rsa', {modulusLength: 2048});
  return privateKey.export({type: 'pkcs8', format: 'pem'});
};

const PRIVATE_KEY_PEM = makePrivateKeyPem();

const verifyWithJwks = async (token, jwks) =>
  jwtVerify(token, createLocalJWKSet(jwks), {
    algorithms: ['RS256'],
    issuer: ISSUER,
    audience: AUDIENCE,
  });

beforeAll(() => {
  process.env.JWT_PRIVATE_KEY = PRIVATE_KEY_PEM;
  process.env.JWT_ISSUER = ISSUER;
  process.env.JWT_AUDIENCE = AUDIENCE;
});

describe('signToken and getJwks', () => {
  it('signs RS256 tokens that verify against the JWKS', async () => {
    const {signToken} = await import('../lib/tokens.js');
    const {getJwks} = await import('../lib/jwks.js');

    const token = await signToken({sub: 'user-1', email: 'a@x.com', role: 'claimant'}, '1h');
    const {payload, protectedHeader} = await verifyWithJwks(token, await getJwks());

    expect(protectedHeader.alg).toBe('RS256');
    expect(payload.sub).toBe('user-1');
    expect(payload.id).toBe('user-1');
    expect(payload.email).toBe('a@x.com');
    expect(payload.role).toBe('claimant');
    expect(payload.exp - payload.iat).toBe(3600);
  });

  it('sets the kid header from the JWKS key', async () => {
    const {signToken} = await import('../lib/tokens.js');
    const {getJwks} = await import('../lib/jwks.js');

    const token = await signToken({sub: 'user-1', email: 'a@x.com', role: 'claimant'}, '1h');
    const jwks = await getJwks();

    expect(jwks.keys).toHaveLength(1);
    expect(jwks.keys[0].kid).toEqual(expect.any(String));
    expect(decodeProtectedHeader(token).kid).toBe(jwks.keys[0].kid);
  });

  it('serves JWKS with no private fields', async () => {
    const {default: app} = await import('../server.js');

    const res = await request(app).get('/.well-known/jwks.json');

    expect(res.status).toBe(200);
    const [key] = res.body.keys;
    expect(key).toMatchObject({kty: 'RSA', alg: 'RS256', use: 'sig'});
    for (const field of ['d', 'p', 'q', 'dp', 'dq', 'qi']) {
      expect(key).not.toHaveProperty(field);
    }
  });

  it('rejects a token signed with another key', async () => {
    const {getJwks} = await import('../lib/jwks.js');
    const jwks = await getJwks();
    const otherKey = await importPKCS8(makePrivateKeyPem(), 'RS256');

    const forged = await new SignJWT({id: 'user-1', email: 'a@x.com', role: 'adjuster'})
      .setProtectedHeader({alg: 'RS256', kid: jwks.keys[0].kid})
      .setSubject('user-1')
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime('1h')
      .sign(otherKey);

    await expect(verifyWithJwks(forged, jwks)).rejects.toThrow();
  });
});

describe('private key loading', () => {
  afterEach(() => {
    process.env.JWT_PRIVATE_KEY = PRIVATE_KEY_PEM;
    vi.resetModules();
  });

  it('accepts a JWT_PRIVATE_KEY written with escaped \\n sequences', async () => {
    vi.resetModules();
    process.env.JWT_PRIVATE_KEY = PRIVATE_KEY_PEM.replace(/\n/g, '\\n');
    const {signToken} = await import('../lib/tokens.js');
    const {getJwks} = await import('../lib/jwks.js');

    const token = await signToken({sub: 'user-2', email: 'b@x.com', role: 'adjuster'}, '4h');
    const {payload} = await verifyWithJwks(token, await getJwks());

    expect(payload.sub).toBe('user-2');
    expect(payload.role).toBe('adjuster');
  });

  it('fails with a clear message when JWT_PRIVATE_KEY is missing', async () => {
    vi.resetModules();
    delete process.env.JWT_PRIVATE_KEY;
    const {signToken} = await import('../lib/tokens.js');

    await expect(signToken({sub: 'u', email: 'u@x.com', role: 'claimant'}, '1h')).rejects.toThrow(
      'JWT_PRIVATE_KEY is not set',
    );
  });
});
