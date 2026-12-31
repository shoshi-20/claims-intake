import {describe, it, expect, beforeAll, beforeEach, vi} from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import {useTestSigningKey, verifyIssuedToken} from './helpers/signingEnv.js';

vi.mock('../db/pool.js', () => ({default: {query: vi.fn()}}));

const {default: pool} = await import('../db/pool.js');
const {default: app} = await import('../server.js');

const tokenFrom = (res) => res.headers['set-cookie'][0].match(/^access_token=([^;]+)/)[1];

const GENERIC_LOGIN_ERROR = {error: 'Invalid email or password'};
const PASSWORD = 'correct-horse-battery';

// A small stand-in for the customers table: enforces the UNIQUE(email) constraint
// the way Postgres does (error code 23505) and answers the login SELECT.
const fakeCustomersTable = () => {
  const rows = new Map();
  pool.query.mockImplementation(async (sql, params) => {
    if (/INSERT INTO customers/i.test(sql)) {
      const [email, passwordHash] = params;
      if (rows.has(email)) throw Object.assign(new Error('duplicate key'), {code: '23505'});
      const row = {id: `id-${rows.size + 1}`, email, password_hash: passwordHash};
      rows.set(email, row);
      return {rows: [{id: row.id, email: row.email}]};
    }
    if (/FROM customers/i.test(sql)) {
      const row = rows.get(params[0]);
      return {rows: row ? [row] : []};
    }
    throw new Error(`unexpected query: ${sql}`);
  });
  return rows;
};

const allSql = () => pool.query.mock.calls.map(([sql]) => sql).join('\n');
const allParams = () => pool.query.mock.calls.flatMap(([, params]) => params ?? []);

beforeAll(() => {
  useTestSigningKey();
});

beforeEach(() => {
  pool.query.mockReset();
  vi.restoreAllMocks();
});

describe('POST /auth/register', () => {
  it('register inserts only into customers and ignores a role in the body', async () => {
    fakeCustomersTable();

    const res = await request(app)
      .post('/auth/register')
      .send({email: 'a@x.com', password: PASSWORD, role: 'adjuster'});

    expect(res.status).toBe(201);
    expect(res.body).toEqual({id: 'id-1', email: 'a@x.com'});
    expect(pool.query).toHaveBeenCalledTimes(1);
    expect(allSql()).toMatch(/INSERT INTO customers/i);
    expect(allSql()).not.toMatch(/employees/i);
    expect(allParams()).not.toContain('adjuster');
  });

  it('register stores a bcrypt hash, never the plain password', async () => {
    const rows = fakeCustomersTable();

    await request(app).post('/auth/register').send({email: 'a@x.com', password: PASSWORD});

    const stored = rows.get('a@x.com').password_hash;
    expect(stored).not.toBe(PASSWORD);
    expect(await bcrypt.compare(PASSWORD, stored)).toBe(true);
  });

  it('register returns 400 for an invalid email and for a 7-character password', async () => {
    fakeCustomersTable();

    const badEmail = await request(app).post('/auth/register').send({email: 'not-an-email', password: PASSWORD});
    const shortPassword = await request(app).post('/auth/register').send({email: 'a@x.com', password: '1234567'});
    const missingBoth = await request(app).post('/auth/register').send({});

    expect(badEmail.status).toBe(400);
    expect(badEmail.body.error).toEqual(expect.any(String));
    expect(shortPassword.status).toBe(400);
    expect(shortPassword.body.error).toMatch(/8 characters/);
    expect(missingBoth.status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  // bcrypt ignores everything after 72 bytes, so a longer password would silently lose its tail.
  it('register accepts a 72-byte password and rejects 73 bytes, counting bytes rather than characters', async () => {
    fakeCustomersTable();
    const register = (email, password) => request(app).post('/auth/register').send({email, password});

    const ascii72 = await register('a72@x.com', 'a'.repeat(72));
    const ascii73 = await register('a73@x.com', 'a'.repeat(73));
    const hebrew36 = await register('h36@x.com', 'א'.repeat(36)); // 72 bytes in UTF-8
    const hebrew37 = await register('h37@x.com', 'א'.repeat(37)); // 37 characters, 74 bytes

    expect(ascii72.status).toBe(201);
    expect(hebrew36.status).toBe(201);
    expect(ascii73.status).toBe(400);
    expect(ascii73.body.error).toMatch(/72 bytes/);
    expect(hebrew37.status).toBe(400);
    expect(pool.query).toHaveBeenCalledTimes(2);
  });

  it('register returns 400 for an email longer than 254 characters, before the database rejects it', async () => {
    fakeCustomersTable();

    const res = await request(app)
      .post('/auth/register')
      .send({email: `${'a'.repeat(250)}@example.com`, password: PASSWORD});

    expect(res.status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('register lower-cases and trims the email', async () => {
    fakeCustomersTable();

    const res = await request(app).post('/auth/register').send({email: '  A@X.com ', password: PASSWORD});

    expect(res.status).toBe(201);
    expect(pool.query.mock.calls[0][1][0]).toBe('a@x.com');
  });

  it('register returns 409 on unique violation (23505), also for the same email in different case', async () => {
    fakeCustomersTable();

    const first = await request(app).post('/auth/register').send({email: 'a@x.com', password: PASSWORD});
    const sameCase = await request(app).post('/auth/register').send({email: 'a@x.com', password: PASSWORD});
    const otherCase = await request(app).post('/auth/register').send({email: 'A@X.COM', password: PASSWORD});

    expect(first.status).toBe(201);
    expect(sameCase.status).toBe(409);
    expect(sameCase.body).toEqual({error: 'Email already exists'});
    expect(otherCase.status).toBe(409);
  });

  it('register returns a generic 500 without leaking the database error', async () => {
    pool.query.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.5:5432'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await request(app).post('/auth/register').send({email: 'a@x.com', password: PASSWORD});

    expect(res.status).toBe(500);
    expect(res.body).toEqual({error: 'Server error'});
  });
});

describe('request errors', () => {
  it('a malformed JSON body gets a 400 {error} JSON response with no stack trace', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = await request(app)
      .post('/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');

    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toEqual({error: 'Invalid JSON body'});
    expect(res.text).not.toMatch(/node_modules|SyntaxError/);
    expect(pool.query).not.toHaveBeenCalled();
  });
});

describe('POST /auth/login', () => {
  const registerCustomer = async () => {
    fakeCustomersTable();
    await request(app).post('/auth/register').send({email: 'a@x.com', password: PASSWORD});
    pool.query.mockClear();
  };

  it('login returns the identical 401 body for unknown email and wrong password', async () => {
    await registerCustomer();

    const unknown = await request(app).post('/auth/login').send({email: 'nobody@x.com', password: PASSWORD});
    const wrongPassword = await request(app).post('/auth/login').send({email: 'a@x.com', password: 'wrong-password'});

    expect(unknown.status).toBe(401);
    expect(wrongPassword.status).toBe(401);
    expect(unknown.body).toEqual(GENERIC_LOGIN_ERROR);
    expect(wrongPassword.body).toEqual(GENERIC_LOGIN_ERROR);
  });

  it('login still runs a bcrypt comparison when the account does not exist', async () => {
    await registerCustomer();
    const compare = vi.spyOn(bcrypt, 'compare');

    await request(app).post('/auth/login').send({email: 'nobody@x.com', password: PASSWORD});

    expect(compare).toHaveBeenCalledTimes(1);
  });

  it('login does not consult employees', async () => {
    await registerCustomer();

    await request(app).post('/auth/login').send({email: 'a@x.com', password: PASSWORD});
    await request(app).post('/auth/login').send({email: 'nobody@x.com', password: PASSWORD});

    expect(pool.query).toHaveBeenCalledTimes(2);
    expect(allSql()).toMatch(/FROM customers/i);
    expect(allSql()).not.toMatch(/employees/i);
  });

  it('login returns a claimant token with a 1 day lifetime', async () => {
    await registerCustomer();

    const res = await request(app).post('/auth/login').send({email: 'a@x.com', password: PASSWORD});

    expect(res.status).toBe(200);
    const payload = await verifyIssuedToken(tokenFrom(res));
    expect(payload.role).toBe('claimant');
    expect(payload.sub).toBe('id-1');
    expect(payload.id).toBe(payload.sub);
    expect(payload.email).toBe('a@x.com');
    expect(payload.exp - payload.iat).toBe(86400);
  });

  it('login works with the email in a different case', async () => {
    await registerCustomer();

    const res = await request(app).post('/auth/login').send({email: ' A@X.COM', password: PASSWORD});

    expect(res.status).toBe(200);
    expect(tokenFrom(res)).toEqual(expect.any(String));
  });

  it('login returns 400 when email or password is missing', async () => {
    await registerCustomer();

    const res = await request(app).post('/auth/login').send({email: 'a@x.com'});

    expect(res.status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('login refuses a password over 72 bytes with the generic 401 instead of matching on its first 72 bytes', async () => {
    fakeCustomersTable();
    const exactly72 = 'p'.repeat(72);
    await request(app).post('/auth/register').send({email: 'a@x.com', password: exactly72});
    const compare = vi.spyOn(bcrypt, 'compare');

    const withExtraTail = await request(app).post('/auth/login').send({email: 'a@x.com', password: `${exactly72}-extra`});

    expect(withExtraTail.status).toBe(401);
    expect(withExtraTail.body).toEqual(GENERIC_LOGIN_ERROR);
    expect(compare).toHaveBeenCalledTimes(1);
  });
});
