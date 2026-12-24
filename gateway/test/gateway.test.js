import {describe, it, expect, beforeAll, afterAll, beforeEach} from 'vitest';
import http from 'node:http';
import request from 'supertest';
import {calculateJwkThumbprint, createRemoteJWKSet, exportJWK, generateKeyPair, SignJWT} from 'jose';
import {createApp} from '../src/app.js';

const ISSUER = 'claims-intake-test';
const AUDIENCE = 'claims-intake-api-test';
const ALLOWED_ORIGIN = 'http://localhost:8080';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const CLAIMANT = {sub: 'u1', email: 'alice@x.com', role: 'claimant'};

// A tiny HTTP server standing in for a service. It records every request it receives and
// answers with JSON; a path ending in /missing gets a 404 so error pass-through can be checked.
const startStub = async (name) => {
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      calls.push({method: req.method, url: req.url, headers: req.headers, body});
      const missing = req.url.endsWith('/missing');
      res.writeHead(missing ? 404 : 200, {'Content-Type': 'application/json'});
      res.end(JSON.stringify(missing ? {error: 'Claim not found'} : {service: name, received: body}));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    calls,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
};

// The URL of a port that nothing listens on.
const deadUrl = async () => {
  const server = http.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  await new Promise((resolve) => server.close(resolve));
  return url;
};

const sign = ({sub, ...claims}, privateKey, {alg = 'RS256', expiresAt = '1h', subject = true} = {}) => {
  const jwt = new SignJWT({...claims, ...(subject ? {id: sub} : {})}).setProtectedHeader({alg}).setIssuer(ISSUER).setAudience(AUDIENCE).setExpirationTime(expiresAt);
  return (subject ? jwt.setSubject(sub) : jwt).sign(privateKey);
};

let keys;
let otherKeys;
let users;
let claims;
let app;
let token;

const buildApp = (overrides = {}) =>
  createApp({
    getKey: keys.publicKey,
    issuer: ISSUER,
    audience: AUDIENCE,
    userServiceUrl: users.url,
    claimsServiceUrl: claims.url,
    corsOrigin: ALLOWED_ORIGIN,
    ...overrides,
  });

beforeAll(async () => {
  keys = await generateKeyPair('RS256');
  otherKeys = await generateKeyPair('RS256');
  users = await startStub('user-service');
  claims = await startStub('claims-service');
  app = buildApp();
  token = await sign(CLAIMANT, keys.privateKey);
});

afterAll(async () => {
  await users.close();
  await claims.close();
});

beforeEach(() => {
  users.calls.length = 0;
  claims.calls.length = 0;
});

const upstreamCalls = () => users.calls.length + claims.calls.length;

describe('gateway', () => {
  it('answers GET /health without proxying', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({status: 'ok'});
    expect(upstreamCalls()).toBe(0);
  });

  describe('authentication', () => {
    it('returns 401 without calling the upstream for: no token, HS256 token, other-key token, expired token', async () => {
      const cases = {
        'no token': null,
        'HS256 token': await sign(CLAIMANT, new TextEncoder().encode('a-shared-secret-of-at-least-32-bytes!'), {alg: 'HS256'}),
        'other-key token': await sign(CLAIMANT, otherKeys.privateKey),
        'expired token': await sign(CLAIMANT, keys.privateKey, {expiresAt: Math.floor(Date.now() / 1000) - 60}),
        'token without sub': await sign(CLAIMANT, keys.privateKey, {subject: false}),
        'garbage token': 'not-a-jwt',
      };

      for (const [label, bad] of Object.entries(cases)) {
        const req = request(app).get('/claims');
        const res = await (bad ? req.set('Authorization', `Bearer ${bad}`) : req);

        expect(res.status, label).toBe(401);
        expect(res.body.error, label).toEqual(expect.any(String));
      }
      expect(upstreamCalls()).toBe(0);
    });

    it('returns 503 when the key resolver fails with a network error', async () => {
      const failing = buildApp({
        getKey: async () => {
          throw new TypeError('fetch failed');
        },
      });

      const res = await request(failing).get('/claims').set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(503);
      expect(res.body).toEqual({error: 'Authentication service unavailable'});
      expect(upstreamCalls()).toBe(0);
    });

    it('returns 503, not 401, when the real JWKS endpoint cannot be reached', async () => {
      const unreachable = buildApp({getKey: createRemoteJWKSet(new URL(`${await deadUrl()}/.well-known/jwks.json`))});

      const res = await request(unreachable).get('/claims').set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(503);
    });

    it('accepts a token verified through a real JWKS endpoint', async () => {
      const jwk = await exportJWK(keys.publicKey);
      const kid = await calculateJwkThumbprint(jwk);
      const jwks = http.createServer((_req, res) => {
        res.writeHead(200, {'Content-Type': 'application/json'});
        res.end(JSON.stringify({keys: [{...jwk, kid, alg: 'RS256', use: 'sig'}]}));
      });
      await new Promise((resolve) => jwks.listen(0, '127.0.0.1', resolve));
      const viaJwks = buildApp({getKey: createRemoteJWKSet(new URL(`http://127.0.0.1:${jwks.address().port}/.well-known/jwks.json`))});
      const withKid = await new SignJWT({id: 'u1', role: 'claimant'})
        .setProtectedHeader({alg: 'RS256', kid})
        .setSubject('u1')
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setExpirationTime('1h')
        .sign(keys.privateKey);

      const res = await request(viaJwks).get('/claims').set('Authorization', `Bearer ${withKid}`);
      jwks.closeAllConnections();
      await new Promise((resolve) => jwks.close(resolve));

      expect(res.status).toBe(200);
      expect(claims.calls).toHaveLength(1);
    });

    it('refuses to build without its settings, so no check can be skipped by a missing variable', () => {
      for (const missing of ['issuer', 'audience', 'userServiceUrl', 'claimsServiceUrl', 'corsOrigin']) {
        expect(() => buildApp({[missing]: undefined}), missing).toThrow();
      }
    });
  });

  describe('routing', () => {
    it('proxies a valid token to claims-service with the same Authorization header and an X-Request-Id', async () => {
      const res = await request(app).get('/claims?status=In%20review&limit=5').set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.service).toBe('claims-service');
      expect(claims.calls).toHaveLength(1);
      const [call] = claims.calls;
      expect(call.method).toBe('GET');
      expect(call.url).toBe('/claims?status=In%20review&limit=5');
      expect(call.headers.authorization).toBe(`Bearer ${token}`);
      expect(call.headers['x-request-id']).toMatch(UUID);
      expect(res.headers['x-request-id']).toBe(call.headers['x-request-id']);
      expect(users.calls).toHaveLength(0);
    });

    it('keeps a well-formed incoming X-Request-Id and replaces a malformed one', async () => {
      const kept = await request(app).get('/health').set('X-Request-Id', 'trace-abc_123.4');
      expect(kept.headers['x-request-id']).toBe('trace-abc_123.4');

      const replaced = await request(app).get('/health').set('X-Request-Id', `bad id ${'x'.repeat(200)}`);
      expect(replaced.headers['x-request-id']).toMatch(UUID);
    });

    it('passes the upstream status code and error body through', async () => {
      const res = await request(app).get('/claims/missing').set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({error: 'Claim not found'});
    });

    it.each(['/auth/register', '/auth/login', '/auth/staff/login'])(
      'proxies the public route POST %s without a token and delivers the JSON body intact',
      async (path) => {
        const body = JSON.stringify({email: 'דנה@x.com', password: 'p@ss "quoted" \\ word', role: 'adjuster'});

        const res = await request(app).post(path).set('Content-Type', 'application/json').send(body);

        expect(res.status).toBe(200);
        expect(users.calls).toHaveLength(1);
        expect(users.calls[0].method).toBe('POST');
        expect(users.calls[0].url).toBe(path);
        expect(users.calls[0].body).toBe(body);
        expect(users.calls[0].headers['content-type']).toBe('application/json');
        expect(claims.calls).toHaveLength(0);
      },
    );

    it('returns 401 for a non-public /auth path without a token and 404 for /.well-known/jwks.json', async () => {
      for (const [method, path] of [
        ['get', '/auth/login'],
        ['post', '/auth/logout'],
        ['post', '/auth/login/'],
        ['post', '/auth'],
      ]) {
        const res = await request(app)[method](path);
        expect(res.status, `${method} ${path}`).toBe(401);
      }

      // Paths are matched case-sensitively, so /AUTH/LOGIN is unknown here and never reaches
      // user-service (whose router would treat it as /auth/login).
      for (const path of ['/.well-known/jwks.json', '/unknown', '/claimsx', '/authx/login', '/AUTH/LOGIN']) {
        const anonymous = await request(app).get(path);
        const signedIn = await request(app).get(path).set('Authorization', `Bearer ${token}`);
        expect(anonymous.status, path).toBe(404);
        expect(signedIn.status, path).toBe(404);
        expect(anonymous.body).toEqual({error: 'Not found'});
      }

      expect(upstreamCalls()).toBe(0);
    });

    it('returns 502 when the upstream is down', async () => {
      const down = buildApp({claimsServiceUrl: await deadUrl(), userServiceUrl: await deadUrl()});

      const claimsDown = await request(down).get('/claims').set('Authorization', `Bearer ${token}`);
      expect(claimsDown.status).toBe(502);
      expect(claimsDown.body).toEqual({error: 'Service unavailable'});

      const usersDown = await request(down).post('/auth/login').send({email: 'a@x.com', password: 'x'});
      expect(usersDown.status).toBe(502);
      expect(usersDown.body).toEqual({error: 'Service unavailable'});
    });
  });

  describe('browser-facing headers', () => {
    it('sets CORS only for the allowed origin and sends helmet headers', async () => {
      const allowed = await request(app).get('/health').set('Origin', ALLOWED_ORIGIN);
      expect(allowed.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
      expect(allowed.headers['x-content-type-options']).toBe('nosniff');

      const other = await request(app).get('/health').set('Origin', 'https://evil.example');
      expect(other.headers['access-control-allow-origin']).toBeUndefined();

      const proxied = await request(app).get('/claims').set('Authorization', `Bearer ${token}`).set('Origin', ALLOWED_ORIGIN);
      expect(proxied.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
      expect(proxied.headers['x-content-type-options']).toBe('nosniff');
    });

    it('answers a CORS preflight without a token and without proxying', async () => {
      const res = await request(app)
        .options('/claims')
        .set('Origin', ALLOWED_ORIGIN)
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'authorization,content-type');

      expect(res.status).toBe(204);
      expect(res.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
      expect(res.headers['access-control-allow-headers']).toContain('authorization');
      expect(upstreamCalls()).toBe(0);
    });
  });
});
