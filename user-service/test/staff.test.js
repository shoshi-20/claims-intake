import {describe, it, expect, beforeAll, beforeEach, vi} from 'vitest';
import request from 'supertest';
import bcrypt from 'bcrypt';
import {useTestSigningKey, verifyIssuedToken} from './helpers/signingEnv.js';

vi.mock('../db/pool.js', () => ({default: {query: vi.fn()}}));

const {default: pool} = await import('../db/pool.js');
const {default: app} = await import('../server.js');

const tokenFrom = (res) => res.headers['set-cookie'][0].match(/^access_token=([^;]+)/)[1];
const {createAdjuster} = await import('../scripts/seed-adjuster.js');

const GENERIC_LOGIN_ERROR = {error: 'Invalid email or password'};
const PASSWORD = 'adjuster-passw0rd';
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);

// Stand-in for the employees table, answering the staff login SELECT.
const fakeEmployeesTable = (employees) => {
  pool.query.mockImplementation(async (sql, params) => {
    if (/FROM employees/i.test(sql)) {
      const row = employees.find((e) => e.email === params[0]);
      return {rows: row ? [row] : []};
    }
    throw new Error(`unexpected query: ${sql}`);
  });
};

const activeAdjuster = {id: 'emp-1', email: 'adj@x.com', password_hash: PASSWORD_HASH, role: 'adjuster', active: true};
const inactiveAdjuster = {id: 'emp-2', email: 'gone@x.com', password_hash: PASSWORD_HASH, role: 'adjuster', active: false};

const staffLogin = (body) => request(app).post('/auth/staff/login').send(body);
const allSql = () => pool.query.mock.calls.map(([sql]) => sql).join('\n');

beforeAll(() => {
  useTestSigningKey();
});

beforeEach(() => {
  pool.query.mockReset();
  vi.restoreAllMocks();
});

describe('POST /auth/staff/login', () => {
  it('staff login returns an adjuster token with a 4 hour lifetime', async () => {
    fakeEmployeesTable([activeAdjuster]);

    const res = await staffLogin({email: 'ADJ@x.com', password: PASSWORD});

    expect(res.status).toBe(200);
    const payload = await verifyIssuedToken(tokenFrom(res));
    expect(payload.role).toBe('adjuster');
    expect(payload.sub).toBe('emp-1');
    expect(payload.id).toBe('emp-1');
    expect(payload.email).toBe('adj@x.com');
    expect(payload.exp - payload.iat).toBe(14400);
  });

  it('staff login queries only employees', async () => {
    fakeEmployeesTable([activeAdjuster]);

    await staffLogin({email: 'adj@x.com', password: PASSWORD});
    await staffLogin({email: 'customer@x.com', password: PASSWORD});

    expect(pool.query).toHaveBeenCalledTimes(2);
    expect(allSql()).toMatch(/FROM employees/i);
    expect(allSql()).not.toMatch(/customers/i);
  });

  it('staff login returns the generic 401 for an inactive employee, after a bcrypt comparison', async () => {
    fakeEmployeesTable([inactiveAdjuster]);
    const compare = vi.spyOn(bcrypt, 'compare');

    const res = await staffLogin({email: 'gone@x.com', password: PASSWORD});

    expect(res.status).toBe(401);
    expect(res.body).toEqual(GENERIC_LOGIN_ERROR);
    expect(compare).toHaveBeenCalledTimes(1);
  });

  it('staff login returns the same 401 for an unknown email and a wrong password', async () => {
    fakeEmployeesTable([activeAdjuster]);

    const unknown = await staffLogin({email: 'nobody@x.com', password: PASSWORD});
    const wrongPassword = await staffLogin({email: 'adj@x.com', password: 'not-the-password'});

    expect(unknown.status).toBe(401);
    expect(unknown.body).toEqual(GENERIC_LOGIN_ERROR);
    expect(wrongPassword.status).toBe(401);
    expect(wrongPassword.body).toEqual(GENERIC_LOGIN_ERROR);
  });

  it('staff login returns 400 for an invalid body without querying', async () => {
    fakeEmployeesTable([activeAdjuster]);

    const res = await staffLogin({email: 'not-an-email', password: PASSWORD});

    expect(res.status).toBe(400);
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('staff login refuses a password over 72 bytes with the generic 401', async () => {
    const exactly72 = 'p'.repeat(72);
    fakeEmployeesTable([{...activeAdjuster, password_hash: bcrypt.hashSync(exactly72, 4)}]);

    const res = await staffLogin({email: 'adj@x.com', password: `${exactly72}-extra`});

    expect(res.status).toBe(401);
    expect(res.body).toEqual(GENERIC_LOGIN_ERROR);
  });
});

describe('createAdjuster', () => {
  const fakePool = () => ({
    query: vi.fn(async (_sql, [email]) => ({rows: [{id: 'emp-9', email}]})),
  });

  it('createAdjuster stores a bcrypt hash, never the plain password', async () => {
    const db = fakePool();

    const created = await createAdjuster(db, {email: 'adj@x.com', password: PASSWORD});

    expect(created).toEqual({id: 'emp-9', email: 'adj@x.com'});
    const [sql, params] = db.query.mock.calls[0];
    expect(sql).toMatch(/INSERT INTO employees/i);
    expect(params).not.toContain(PASSWORD);
    expect(await bcrypt.compare(PASSWORD, params[1])).toBe(true);
  });

  it('createAdjuster lower-cases the email so staff login can find it', async () => {
    const db = fakePool();

    await createAdjuster(db, {email: ' Adj@X.com ', password: PASSWORD});

    expect(db.query.mock.calls[0][1][0]).toBe('adj@x.com');
  });

  it('createAdjuster rejects an invalid email or a short password without writing', async () => {
    const db = fakePool();

    await expect(createAdjuster(db, {email: 'nope', password: PASSWORD})).rejects.toThrow();
    await expect(createAdjuster(db, {email: 'adj@x.com', password: 'short'})).rejects.toThrow(/8 characters/);
    await expect(createAdjuster(db, {email: 'adj@x.com', password: 'א'.repeat(37)})).rejects.toThrow(/72 bytes/);
    expect(db.query).not.toHaveBeenCalled();
  });
});
