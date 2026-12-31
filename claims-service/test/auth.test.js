import {describe, it, expect, beforeAll, afterAll, afterEach, vi} from 'vitest';
import http from 'node:http';
import express from 'express';
import request from 'supertest';
import mongoose from 'mongoose';
import {calculateJwkThumbprint, createRemoteJWKSet, decodeJwt, errors, exportJWK, SignJWT} from 'jose';
import {authenticate, createAuthenticate} from '../middleware/auth.middleware.js';
import {requireRole} from '../middleware/authorize.js';
import {createApp} from '../server.js';
import {bearer, makeKeys, signTestToken, testAuthenticate, TEST_AUDIENCE, TEST_ISSUER} from './helpers/auth.js';

const claimant = {sub: 'u1', email: 'c@x.com', role: 'claimant'};
const adjuster = {sub: 'emp-1', email: 'adj@x.com', role: 'adjuster'};
const UNAVAILABLE = {error: 'Authentication service unavailable'};

let keys;
let otherKeys;

// Stands in for a service: one authenticated route and one adjuster-only route.
const appWith = (auth) => {
  const app = express();
  app.get('/whoami', auth, (req, res) => res.json(req.user));
  app.get('/adjusters-only', auth, requireRole('adjuster'), (_req, res) => res.json({ok: true}));
  return app;
};

const startServer = (handler) =>
  new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
const urlOf = (server, path) => `http://127.0.0.1:${server.address().port}${path}`;
const closeServer = (server) => new Promise((resolve) => server.close(resolve));

// A JWKS endpoint serving the test public key, as user-service does.
const startJwksServer = async (publicKey) => {
  const jwk = await exportJWK(publicKey);
  const kid = await calculateJwkThumbprint(jwk);
  const server = await startServer((_req, res) => {
    res.writeHead(200, {'Content-Type': 'application/json'});
    res.end(JSON.stringify({keys: [{...jwk, kid, alg: 'RS256', use: 'sig'}]}));
  });
  return {server, kid};
};

beforeAll(async () => {
  keys = await makeKeys();
  otherKeys = await makeKeys();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createAuthenticate', () => {
  it('accepts a valid RS256 token and sets req.user', async () => {
    const token = await signTestToken(claimant, keys.privateKey);

    const res = await request(appWith(testAuthenticate(keys.publicKey))).get('/whoami').set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({id: 'u1', email: 'c@x.com', role: 'claimant'});
  });

  it.each([
    ['missing', {}],
    ['empty', {sub: ''}],
    ['not a string', {sub: 123}],
  ])('returns 401 for a correctly signed token whose sub is %s', async (_label, subject) => {
    const token = await new SignJWT({email: 'c@x.com', role: 'claimant', ...subject})
      .setProtectedHeader({alg: 'RS256'})
      .setIssuer(TEST_ISSUER)
      .setAudience(TEST_AUDIENCE)
      .setExpirationTime('1h')
      .sign(keys.privateKey);

    const res = await request(appWith(testAuthenticate(keys.publicKey))).get('/whoami').set(bearer(token));

    expect(res.status).toBe(401);
    expect(res.body).toEqual({error: 'Invalid token'});
  });

  it('returns 401 for: no header, HS256 token, token signed by another key, expired token, wrong audience, tampered payload', async () => {
    const app = appWith(testAuthenticate(keys.publicKey));
    const now = Math.floor(Date.now() / 1000);
    const valid = await signTestToken(claimant, keys.privateKey);
    const [header, , signature] = valid.split('.');
    const escalated = Buffer.from(JSON.stringify({...decodeJwt(valid), role: 'adjuster'})).toString('base64url');
    const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${valid.split('.')[1]}.`;

    const invalidTokens = {
      'HS256 token': await new SignJWT({id: 'u1', role: 'adjuster'})
        .setProtectedHeader({alg: 'HS256'})
        .setSubject('u1')
        .setIssuer(TEST_ISSUER)
        .setAudience(TEST_AUDIENCE)
        .setExpirationTime('1h')
        .sign(new TextEncoder().encode('the-old-shared-secret')),
      'unsigned (alg none) token': unsigned,
      'token signed by another key': await signTestToken(claimant, otherKeys.privateKey),
      'expired token': await signTestToken(claimant, keys.privateKey, {issuedAt: now - 7200, expiresAt: now - 3600}),
      'wrong audience': await signTestToken(claimant, keys.privateKey, {audience: 'some-other-api'}),
      'wrong issuer': await signTestToken(claimant, keys.privateKey, {issuer: 'someone-else'}),
      'tampered payload': `${header}.${escalated}.${signature}`,
      'not a JWT': 'not-a-jwt',
    };

    const noHeader = await request(app).get('/whoami');
    const basicAuth = await request(app).get('/whoami').set('Authorization', 'Basic dTpw');
    expect(noHeader.status).toBe(401);
    expect(noHeader.body).toEqual({error: 'No token'});
    expect(basicAuth.status).toBe(401);
    expect(basicAuth.body).toEqual({error: 'No token'});

    for (const [name, token] of Object.entries(invalidTokens)) {
      const res = await request(app).get('/whoami').set(bearer(token));
      expect(res.status, name).toBe(401);
      expect(res.body, name).toEqual({error: 'Invalid token'});
    }
  });

  it('returns 503 when the key resolver throws a network error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const token = await signTestToken(claimant, keys.privateKey);
    const failingResolvers = {
      'network error': async () => {
        throw new TypeError('fetch failed');
      },
      'JWKS timeout': async () => {
        throw new errors.JWKSTimeout();
      },
    };

    for (const [name, getKey] of Object.entries(failingResolvers)) {
      const auth = createAuthenticate({getKey, issuer: TEST_ISSUER, audience: TEST_AUDIENCE});
      const res = await request(appWith(auth)).get('/whoami').set(bearer(token));
      expect(res.status, name).toBe(503);
      expect(res.body, name).toEqual(UNAVAILABLE);
    }
  });

  it('returns 503, not 401, when the real JWKS endpoint is down or answers with an error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const token = await signTestToken(claimant, keys.privateKey);
    const closed = await startServer(() => {});
    const closedUrl = urlOf(closed, '/jwks.json');
    await closeServer(closed);
    const broken = await startServer((_req, res) => {
      res.writeHead(500);
      res.end('internal error');
    });

    try {
      for (const [name, url] of Object.entries({'port closed': closedUrl, 'HTTP 500': urlOf(broken, '/jwks.json')})) {
        const getKey = createRemoteJWKSet(new URL(url), {timeoutDuration: 3000});
        const auth = createAuthenticate({getKey, issuer: TEST_ISSUER, audience: TEST_AUDIENCE});
        const res = await request(appWith(auth)).get('/whoami').set(bearer(token));
        expect(res.status, name).toBe(503);
        expect(res.body, name).toEqual(UNAVAILABLE);
      }
    } finally {
      await closeServer(broken);
    }
  }, 15000);

  it('refuses to build without an issuer or an audience, so those checks cannot be skipped', () => {
    expect(() => createAuthenticate({getKey: keys.publicKey, issuer: TEST_ISSUER})).toThrow(/audience/);
    expect(() => createAuthenticate({getKey: keys.publicKey, audience: TEST_AUDIENCE})).toThrow(/issuer/);
  });
});

describe('requireRole', () => {
  const callAdjusterRoute = async (claims) => {
    const token = await signTestToken(claims, keys.privateKey);
    return request(appWith(testAuthenticate(keys.publicKey))).get('/adjusters-only').set(bearer(token));
  };

  it('lets the named role through', async () => {
    expect((await callAdjusterRoute(adjuster)).status).toBe(200);
  });

  it('returns 403 for a valid token with another known role', async () => {
    const res = await callAdjusterRoute(claimant);
    expect(res.status).toBe(403);
    expect(res.body).toEqual({error: 'Forbidden'});
  });

  it('requireRole returns 403 for a valid token with an unknown role', async () => {
    const res = await callAdjusterRoute({...claimant, role: 'superuser'});
    expect(res.status).toBe(403);
    expect(res.body).toEqual({error: 'Forbidden'});
  });

  it('requireRole returns 403 for a valid token with no role claim', async () => {
    const res = await callAdjusterRoute({sub: 'u1', email: 'c@x.com'});
    expect(res.status).toBe(403);
    expect(res.body).toEqual({error: 'Forbidden'});
  });
});

describe('default authenticate built from the environment', () => {
  let jwks;

  beforeAll(async () => {
    jwks = await startJwksServer(keys.publicKey);
    process.env.JWKS_URL = urlOf(jwks.server, '/.well-known/jwks.json');
    process.env.JWT_ISSUER = TEST_ISSUER;
    process.env.JWT_AUDIENCE = TEST_AUDIENCE;
  });

  afterAll(async () => {
    await closeServer(jwks.server);
  });

  it('verifies a token against the key served at JWKS_URL', async () => {
    const token = await signTestToken(adjuster, keys.privateKey, {header: {kid: jwks.kid}});

    const res = await request(appWith(authenticate)).get('/whoami').set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({id: 'emp-1', email: 'adj@x.com', role: 'adjuster'});
  });

  it('protects /claims in createApp() with it', async () => {
    const res = await request(createApp()).get('/claims');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({error: 'No token'});
  });
});

describe('createApp', () => {
  it('sends no CORS headers: browsers reach it only through the gateway', async () => {
    const res = await request(createApp()).get('/health').set('Origin', 'https://evil.example');

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('GET /health stays public and createApp does not connect to a database', async () => {
    const connect = vi.spyOn(mongoose, 'connect');

    const res = await request(createApp()).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({status: 'ok'});
    expect(connect).not.toHaveBeenCalled();
    expect(mongoose.connection.readyState).toBe(0);
  });

  it('a malformed JSON body gets a 400 {error} JSON response with no stack trace', async () => {
    const res = await request(createApp())
      .post('/claims')
      .set('Content-Type', 'application/json')
      .send('{"description":');

    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toEqual({error: 'Invalid JSON body'});
    expect(res.text).not.toMatch(/node_modules|SyntaxError/);
  });
});
