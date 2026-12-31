import {describe, it, expect, beforeAll, afterAll, beforeEach} from 'vitest';
import request from 'supertest';
import {generateKeyPair} from 'jose';
import {createApp} from '../src/app.js';
import {buildLimiters} from '../src/rateLimits.js';
import {ALLOWED_ORIGIN, AUDIENCE, fromApp, session, ISSUER, sign, startStub} from './helpers.js';

const TOO_MANY = {error: 'Too many requests, please try again later'};
const LOGIN_BODY = {email: 'a@x.com', password: 'whatever'};
const CHECK_BODY = {description: 'Water leak.', claimType: 'Home'};

let keys;
let users;
let claims;
const tokens = {};

// Each call builds a fresh app with fresh counters, so tests do not share limits.
const buildApp = (limiterOverrides) =>
  createApp({
    getKey: keys.publicKey,
    issuer: ISSUER,
    audience: AUDIENCE,
    userServiceUrl: users.url,
    claimsServiceUrl: claims.url,
    corsOrigin: ALLOWED_ORIGIN,
    ...(limiterOverrides ? {limiters: buildLimiters(limiterOverrides)} : {}),
  });

beforeAll(async () => {
  keys = await generateKeyPair('RS256');
  users = await startStub('user-service');
  claims = await startStub('claims-service');
  tokens.a = await sign({sub: 'user-a', role: 'claimant'}, keys.privateKey);
  tokens.b = await sign({sub: 'user-b', role: 'claimant'}, keys.privateKey);
});

afterAll(async () => {
  await users.close();
  await claims.close();
});

beforeEach(() => {
  users.calls.length = 0;
  claims.calls.length = 0;
});

const statuses = (responses) => responses.map((res) => res.status);

// Sends requests one after another, so the order of counting is fixed.
const inSequence = async (count, send) => {
  const responses = [];
  for (let i = 0; i < count; i += 1) responses.push(await send(i));
  return responses;
};

describe('rate limits', () => {
  it('a rejected Origin does not consume the login limit', async () => {
    const app = buildApp({login: {limit: 1}});

    const foreign = await request(app).post('/auth/login').set('Origin', 'https://evil.example').send(LOGIN_BODY);
    const own = await request(app).post('/auth/login').set(fromApp).send(LOGIN_BODY);

    expect(foreign.status).toBe(403);
    expect(own.status).toBe(200);
  });

  it('the third login attempt from one IP returns 429, counting customer and staff logins together', async () => {
    const app = buildApp({login: {limit: 2}});

    const first = await request(app).post('/auth/login').set(fromApp).send(LOGIN_BODY);
    const second = await request(app).post('/auth/staff/login').set(fromApp).send(LOGIN_BODY);
    const third = await request(app).post('/auth/login').set(fromApp).send(LOGIN_BODY);

    expect(statuses([first, second, third])).toEqual([200, 200, 429]);
    expect(third.body).toEqual(TOO_MANY);
    // The browser must be able to read the 429, so CORS still applies to it.
    expect(third.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
    expect(third.headers['x-request-id']).toBeDefined();
    expect(users.calls).toHaveLength(2);
  });

  it('the sixth register in the window returns 429 with the default limits', async () => {
    const app = buildApp();

    const responses = await inSequence(6, (i) => request(app).post('/auth/register').set(fromApp).send({email: `u${i}@x.com`, password: 'password1'}));

    expect(statuses(responses)).toEqual([200, 200, 200, 200, 200, 429]);
    expect(responses[5].body).toEqual(TOO_MANY);
    expect(users.calls).toHaveLength(5);
  });

  it('register and login are counted separately', async () => {
    const app = buildApp({login: {limit: 1}, register: {limit: 1}});

    const login = await request(app).post('/auth/login').set(fromApp).send(LOGIN_BODY);
    const register = await request(app).post('/auth/register').set(fromApp).send(LOGIN_BODY);

    expect(statuses([login, register])).toEqual([200, 200]);
  });

  it('check-description limits per user: user A is limited, user B is not', async () => {
    const app = buildApp({checkDescription: {limit: 2}});
    const check = (token) => request(app).post('/claims/check-description').set(fromApp).set(session(token)).send(CHECK_BODY);

    const forA = await inSequence(3, () => check(tokens.a));
    const forB = await check(tokens.b);

    expect(statuses(forA)).toEqual([200, 200, 429]);
    expect(forA[2].body).toEqual(TOO_MANY);
    expect(forB.status).toBe(200);
    expect(claims.calls).toHaveLength(3);
  });

  it('other /claims routes use their own counter, separate from check-description', async () => {
    const app = buildApp({checkDescription: {limit: 2}, claims: {limit: 2}});
    const check = () => request(app).post('/claims/check-description').set(fromApp).set(session(tokens.a)).send(CHECK_BODY);

    const checks = await inSequence(3, check);
    const others = [
      await request(app).get('/claims').set(session(tokens.a)),
      await request(app).post('/claims').set(fromApp).set(session(tokens.a)).send({}),
      await request(app).get('/claims/abc').set(session(tokens.a)),
    ];

    expect(statuses(checks)).toEqual([200, 200, 429]);
    expect(statuses(others)).toEqual([200, 200, 429]);
  });

  it('a trailing slash or other casing still counts as check-description', async () => {
    const app = buildApp({checkDescription: {limit: 2}, claims: {limit: 100}});

    const responses = [
      await request(app).post('/claims/check-description/').set(fromApp).set(session(tokens.a)).send(CHECK_BODY),
      await request(app).post('/claims/Check-Description').set(fromApp).set(session(tokens.a)).send(CHECK_BODY),
      await request(app).post('/claims/check-description').set(fromApp).set(session(tokens.a)).send(CHECK_BODY),
    ];

    expect(statuses(responses)).toEqual([200, 200, 429]);
  });

  it('a request without a valid token is refused before it uses up the user limits', async () => {
    const app = buildApp({claims: {limit: 1}});

    const anonymous = await request(app).get('/claims');
    const signedIn = await request(app).get('/claims').set(session(tokens.a));

    expect(statuses([anonymous, signedIn])).toEqual([401, 200]);
  });

  it('applies the default limits and windows from the spec', async () => {
    const app = buildApp();
    const policy = (res) => res.headers['ratelimit-policy'];

    expect(policy(await request(app).post('/auth/login').set(fromApp).send(LOGIN_BODY))).toBe('10;w=900');
    expect(policy(await request(app).post('/auth/staff/login').set(fromApp).send(LOGIN_BODY))).toBe('10;w=900');
    expect(policy(await request(app).post('/auth/register').set(fromApp).send(LOGIN_BODY))).toBe('5;w=3600');
    expect(policy(await request(app).post('/claims/check-description').set(fromApp).set(session(tokens.a)).send(CHECK_BODY))).toBe('30;w=60');
    expect(policy(await request(app).get('/claims').set(session(tokens.a)))).toBe('100;w=60');
  });

  it('sends the standard RateLimit headers and not the legacy X-RateLimit ones', async () => {
    const res = await request(buildApp()).get('/claims').set(session(tokens.a));

    expect(res.headers['ratelimit-remaining']).toBe('99');
    expect(res.headers['x-ratelimit-limit']).toBeUndefined();
  });

  it('does not rate limit /health', async () => {
    const app = buildApp({login: {limit: 1}, register: {limit: 1}, checkDescription: {limit: 1}, claims: {limit: 1}});

    const responses = await inSequence(5, () => request(app).get('/health'));

    expect(statuses(responses)).toEqual([200, 200, 200, 200, 200]);
  });
});
