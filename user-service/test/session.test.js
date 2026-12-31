import {describe, it, expect, beforeAll, beforeEach, afterEach, vi} from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import {SignJWT} from 'jose';
import {useTestSigningKey, TEST_AUDIENCE, TEST_ISSUER} from './helpers/signingEnv.js';

vi.mock('../db/pool.js', () => ({default: {query: vi.fn()}}));

const {default: pool} = await import('../db/pool.js');
const {default: app} = await import('../server.js');
const {signToken} = await import('../lib/tokens.js');

const PASSWORD = 'correct-horse-battery';
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);
const CUSTOMER = {id: 'id-1', email: 'a@x.com', password_hash: PASSWORD_HASH};
const EMPLOYEE = {id: 'emp-1', email: 'adj@x.com', password_hash: PASSWORD_HASH, role: 'adjuster', active: true};

const login = (path, email, password = PASSWORD) => request(app).post(path).send({email, password});
const cookieOf = (res) => res.headers['set-cookie']?.[0];
const me = (token) => {
  const req = request(app).get('/auth/me');
  return token ? req.set('Authorization', `Bearer ${token}`) : req;
};

beforeAll(() => {
  useTestSigningKey();
});

beforeEach(() => {
  pool.query.mockReset().mockImplementation(async (sql) => ({rows: [/employees/i.test(sql) ? EMPLOYEE : CUSTOMER]}));
});

afterEach(() => {
  delete process.env.COOKIE_SECURE;
});

describe('session cookie', () => {
  it('customer login sets a locked-down cookie and returns no token', async () => {
    const res = await login('/auth/login', 'a@x.com');

    const cookie = cookieOf(res);
    expect(cookie).toMatch(/^access_token=[^;]+/);
    for (const flag of ['HttpOnly', 'SameSite=Strict', 'Path=/', 'Secure', 'Max-Age=86400']) expect(cookie).toContain(flag);
    expect(cookie).not.toContain('Domain');
    expect(res.body).toEqual({id: 'id-1', email: 'a@x.com', role: 'claimant'});
  });

  it('staff login cookie lasts 4 hours', async () => {
    const res = await login('/auth/staff/login', 'adj@x.com');

    expect(cookieOf(res)).toContain('Max-Age=14400');
    expect(res.body).toEqual({id: 'emp-1', email: 'adj@x.com', role: 'adjuster'});
  });

  it('COOKIE_SECURE=false drops Secure', async () => {
    process.env.COOKIE_SECURE = 'false';

    const res = await login('/auth/login', 'a@x.com');

    expect(cookieOf(res)).toContain('HttpOnly');
    expect(cookieOf(res)).not.toContain('Secure');
  });

  it('a failed login sets no cookie', async () => {
    const res = await login('/auth/login', 'a@x.com', 'wrong-password');

    expect(res.status).toBe(401);
    expect(cookieOf(res)).toBeUndefined();
  });
});

describe('GET /auth/me', () => {
  it('returns the user for a valid bearer token without querying the database', async () => {
    const token = await signToken({sub: 'emp-1', email: 'adj@x.com', role: 'adjuster'}, '4h');

    const res = await me(token);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({id: 'emp-1', email: 'adj@x.com', role: 'adjuster'});
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('returns 401 for no token, a garbage token, an expired token and a foreign key', async () => {
    const expired = await signToken({sub: 'id-1', email: 'a@x.com', role: 'claimant'}, Math.floor(Date.now() / 1000) - 60);
    const foreign = await new SignJWT({email: 'a@x.com', role: 'claimant'})
      .setProtectedHeader({alg: 'HS256'})
      .setSubject('id-1')
      .setIssuer(TEST_ISSUER)
      .setAudience(TEST_AUDIENCE)
      .setExpirationTime('1h')
      .sign(new TextEncoder().encode('a-shared-secret-of-at-least-32-bytes!'));

    const none = await me(null);
    expect(none.status).toBe(401);
    expect(none.body).toEqual({error: 'No token'});
    for (const bad of ['not-a-jwt', expired, foreign]) {
      const res = await me(bad);
      expect(res.status).toBe(401);
      expect(res.body).toEqual({error: 'Invalid token'});
    }
  });
});

describe('POST /auth/logout', () => {
  it('returns 204 and expires the cookie, with or without a session', async () => {
    for (const req of [request(app).post('/auth/logout'), request(app).post('/auth/logout').set('Cookie', 'access_token=x')]) {
      const res = await req;

      expect(res.status).toBe(204);
      expect(cookieOf(res)).toMatch(/^access_token=;/);
      expect(cookieOf(res)).toContain('Expires=Thu, 01 Jan 1970');
    }
  });
});
