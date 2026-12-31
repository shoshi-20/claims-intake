import {describe, it, expect, beforeAll, beforeEach, vi} from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import {createApp} from '../server.js';
import {ClaimModel} from '../models/Claim.js';
import {assessClaim} from '../services/ai.service.js';
import {bearer, makeKeys, signTestToken, testAuthenticate} from './helpers/auth.js';
import {useTestDatabase} from './helpers/db.js';

// Tests never call OpenAI: the AI service is replaced and each test sets its answer.
vi.mock('../services/ai.service.js', () => ({
  assessClaim: vi.fn(),
  checkDescriptionCompleteness: vi.fn(),
}));

const ALICE = {sub: 'u1', email: 'alice@x.com', role: 'claimant'};
const BOB = {sub: 'u2', email: 'bob@x.com', role: 'claimant'};
const ADJUSTER = {sub: 'emp-1', email: 'adj@x.com', role: 'adjuster'};

const AI_RESULT = {
  riskLevel: 'Low',
  riskFactors: [],
  completenessScore: 90,
  suggestedAction: 'Fast-track',
  summary: 'Minor collision with a clear description.',
  analyzedAt: new Date('2026-12-21T10:00:00Z'),
};

const NOT_FOUND = {error: 'Claim not found'};
const ALICE_DOCUMENT_KEY = 'claims/u1/0b5e3c2a-8f0e-4a43-9d6b-1c2d3e4f5a6b-photo.png';

// A request body Alice may send: every field valid, so a test that breaks one field
// fails only because of that field.
const validClaim = (overrides = {}) => ({
  claimantName: 'Alice Levi',
  policyNumber: 'POL-123',
  claimType: 'Auto',
  incidentDate: '2026-12-20T08:30:00.000Z',
  description: 'Rear-ended at a red light; the rear bumper is cracked.',
  documentKey: ALICE_DOCUMENT_KEY,
  ...overrides,
});

// Inserts a claim directly, bypassing the API, for the list and get tests.
const seedClaim = (overrides = {}) =>
  ClaimModel.create({...validClaim(), incidentDate: new Date('2026-12-20'), userId: ALICE.sub, ...overrides});

let app;
const tokens = {};

useTestDatabase();

beforeAll(async () => {
  const keys = await makeKeys();
  app = createApp({authenticate: testAuthenticate(keys.publicKey)});
  tokens.alice = await signTestToken(ALICE, keys.privateKey);
  tokens.bob = await signTestToken(BOB, keys.privateKey);
  tokens.adjuster = await signTestToken(ADJUSTER, keys.privateKey);
  tokens.unknownRole = await signTestToken({...ALICE, role: 'admin'}, keys.privateKey);
  tokens.noRole = await signTestToken({sub: 'u3', email: 'x@x.com'}, keys.privateKey);
});

beforeEach(async () => {
  await ClaimModel.deleteMany({});
  vi.mocked(assessClaim).mockReset().mockResolvedValue({ok: true, data: AI_RESULT});
});

const postClaim = (token, body) => request(app).post('/claims').set(bearer(token)).send(body);
const listClaims = (token, query = {}) => request(app).get('/claims').query(query).set(bearer(token));
const getClaim = (token, id) => request(app).get(`/claims/${id}`).set(bearer(token));

describe('Claim model', () => {
  it('requires userId', async () => {
    const error = await new ClaimModel({...validClaim(), incidentDate: new Date()}).validate().catch((err) => err);

    expect(error?.errors?.userId).toBeDefined();
  });

  it.each([
    ['claimant', {userId: 'u1'}],
    ['adjuster', {}],
  ])('serves the %s list from an index, without sorting in memory', async (_label, filter) => {
    await ClaimModel.init();
    await seedClaim();

    const explained = await ClaimModel.find(filter).sort({createdAt: -1, _id: -1}).limit(20).explain('queryPlanner');
    const plan = JSON.stringify(explained.queryPlanner.winningPlan);

    expect(plan).toContain('IXSCAN');
    expect(plan).not.toContain('"SORT"');
  });

  it('declares the {userId, createdAt} index the claimant list uses', () => {
    const indexes = ClaimModel.schema.indexes().map(([fields]) => fields);

    expect(indexes).toContainEqual({userId: 1, createdAt: -1, _id: -1});
  });
});

describe('POST /claims', () => {
  it('creates a claim with userId from the token and ignores userId in the body', async () => {
    const res = await postClaim(tokens.alice, validClaim({userId: BOB.sub, status: 'Approved'}));

    expect(res.status).toBe(201);
    expect(res.body.userId).toBe(ALICE.sub);
    expect(res.body.status).toBe('Pending');

    const stored = await ClaimModel.find();
    expect(stored).toHaveLength(1);
    expect(stored[0].aiAssessment.riskLevel).toBe('Low');
    expect(stored[0].userId).toBe(ALICE.sub);
    expect(stored[0].status).toBe('Pending');
    expect(assessClaim).toHaveBeenCalledWith({
      claimType: 'Auto',
      incidentDate: '2026-12-20T08:30:00.000Z',
      description: 'Rear-ended at a red light; the rear bumper is cracked.',
    });
  });

  it('stores the description trimmed', async () => {
    const res = await postClaim(tokens.alice, validClaim({description: '  Window broken.  \n'}));

    expect(res.status).toBe(201);
    expect(res.body.description).toBe('Window broken.');
  });

  it('accepts a description of exactly 5000 characters and a date-only incidentDate', async () => {
    const res = await postClaim(tokens.alice, validClaim({description: 'a'.repeat(5000), incidentDate: '2026-12-20'}));

    expect(res.status).toBe(201);
    expect(res.body.incidentDate).toBe('2026-12-20T00:00:00.000Z');
  });

  it.each([
    ['invalid claimType', {claimType: 'Boat'}],
    ['whitespace-only description', {description: '  \n\t '}],
    ['5001-character description', {description: 'a'.repeat(5001)}],
    ['invalid incidentDate', {incidentDate: 'not-a-date'}],
    ['impossible incidentDate', {incidentDate: '2026-02-30'}],
    ['numeric incidentDate', {incidentDate: 1766220000000}],
    ['missing claimantName', {claimantName: undefined}],
    ['blank policyNumber', {policyNumber: '   '}],
  ])('returns 400 and never calls the AI for: %s', async (_label, overrides) => {
    const res = await postClaim(tokens.alice, validClaim(overrides));

    expect(res.status).toBe(400);
    expect(res.body.error).toEqual(expect.any(String));
    expect(assessClaim).not.toHaveBeenCalled();
    expect(await ClaimModel.countDocuments()).toBe(0);
  });

  it('returns 400 for a missing body', async () => {
    const res = await request(app).post('/claims').set(bearer(tokens.alice));

    expect(res.status).toBe(400);
    expect(assessClaim).not.toHaveBeenCalled();
  });

  it('accepts a claim without documentKey', async () => {
    const res = await postClaim(tokens.alice, validClaim({documentKey: undefined}));

    expect(res.status).toBe(201);
    expect(res.body.documentKey).toBeUndefined();
  });

  it('accepts a documentKey under the caller prefix', async () => {
    const res = await postClaim(tokens.alice, validClaim());

    expect(res.status).toBe(201);
    expect(res.body.documentKey).toBe(ALICE_DOCUMENT_KEY);
  });

  it.each([
    ['another user prefix', 'claims/u2/0b5e3c2a-photo.png'],
    ['a prefix that only starts with the user id', 'claims/u12/0b5e3c2a-photo.png'],
    ['a path that climbs out of the prefix', 'claims/u1/../u2/0b5e3c2a-photo.png'],
    ['a nested path', 'claims/u1/sub/photo.png'],
    ['a dot-only name', 'claims/u1/..'],
    ['no prefix', 'photo.png'],
    ['an empty string', ''],
  ])('returns 400 for a documentKey with %s', async (_label, documentKey) => {
    const res = await postClaim(tokens.alice, validClaim({documentKey}));

    expect(res.status).toBe(400);
    expect(assessClaim).not.toHaveBeenCalled();
    expect(await ClaimModel.countDocuments()).toBe(0);
  });

  it('returns 403 when an adjuster creates a claim', async () => {
    const res = await postClaim(tokens.adjuster, validClaim());

    expect(res.status).toBe(403);
    expect(res.body).toEqual({error: 'Forbidden'});
    expect(assessClaim).not.toHaveBeenCalled();
    expect(await ClaimModel.countDocuments()).toBe(0);
  });

  it('still saves the claim when the AI is unavailable', async () => {
    vi.mocked(assessClaim).mockResolvedValue({ok: false, error: {code: 'AI_CONFIG', message: 'AI service is not configured.'}});

    const res = await postClaim(tokens.alice, validClaim());

    expect(res.status).toBe(201);
    expect(JSON.stringify(res.body)).not.toContain('AI service');
    expect(await ClaimModel.countDocuments()).toBe(1);
  });
});

describe('GET /claims', () => {
  it('claimant list returns only own claims, newest first', async () => {
    await seedClaim({userId: ALICE.sub, description: 'older', createdAt: new Date('2026-12-01')});
    await seedClaim({userId: BOB.sub, description: 'bob', createdAt: new Date('2026-12-02')});
    await seedClaim({userId: ALICE.sub, description: 'newer', createdAt: new Date('2026-12-03')});

    const res = await listClaims(tokens.alice);

    expect(res.status).toBe(200);
    expect(res.body.items.map((claim) => claim.description)).toEqual(['newer', 'older']);
  });

  it('adjuster list returns all claims and filters by status and riskLevel', async () => {
    await seedClaim({description: 'pending-low', status: 'Pending', aiAssessment: {riskLevel: 'Low'}, createdAt: new Date('2026-12-01')});
    await seedClaim({userId: BOB.sub, description: 'review-high', status: 'In review', aiAssessment: {riskLevel: 'High'}, createdAt: new Date('2026-12-02')});
    await seedClaim({description: 'pending-high', status: 'Pending', aiAssessment: {riskLevel: 'High'}, createdAt: new Date('2026-12-03')});

    const descriptions = async (query) => (await listClaims(tokens.adjuster, query)).body.items.map((claim) => claim.description);

    expect(await descriptions()).toEqual(['pending-high', 'review-high', 'pending-low']);
    expect(await descriptions({status: 'Pending'})).toEqual(['pending-high', 'pending-low']);
    expect(await descriptions({status: 'In review'})).toEqual(['review-high']);
    expect(await descriptions({riskLevel: 'High'})).toEqual(['pending-high', 'review-high']);
    expect(await descriptions({status: 'Pending', riskLevel: 'High'})).toEqual(['pending-high']);
  });

  it('claimant filters apply only within their own claims', async () => {
    await seedClaim({description: 'mine', status: 'Pending'});
    await seedClaim({userId: BOB.sub, description: 'bob', status: 'Pending'});

    const res = await listClaims(tokens.alice, {status: 'Pending'});

    expect(res.body.items.map((claim) => claim.description)).toEqual(['mine']);
  });

  it.each([
    ['an unknown status', {status: 'Closed'}],
    ['an unknown riskLevel', {riskLevel: 'Extreme'}],
  ])('rejects %s with 400', async (_label, query) => {
    const res = await listClaims(tokens.adjuster, query);

    expect(res.status).toBe(400);
    expect(res.body.error).toEqual(expect.any(String));
  });

  const seedMany = (count, overrides = {}) => {
    const base = new Date('2026-12-01T00:00:00Z').getTime();
    return ClaimModel.insertMany(
      Array.from({length: count}, (_, i) => ({...validClaim(), userId: ALICE.sub, description: `claim ${i}`, createdAt: new Date(base + i * 1000), ...overrides})),
    );
  };

  it('defaults to page 1 with 20 items and reports the total', async () => {
    await seedMany(25);

    const res = await listClaims(tokens.alice);

    expect(res.body).toMatchObject({total: 25, page: 1, pageSize: 20});
    expect(res.body.items).toHaveLength(20);
    expect(res.body.items[0].description).toBe('claim 24');
  });

  it('returns the rest on page 2 and nothing past the end', async () => {
    await seedMany(25);

    const second = await listClaims(tokens.alice, {page: 2});
    const past = await listClaims(tokens.alice, {page: 9});

    expect(second.body.items.map((claim) => claim.description)).toEqual(['claim 4', 'claim 3', 'claim 2', 'claim 1', 'claim 0']);
    expect(past.body).toMatchObject({items: [], total: 25, page: 9});
  });

  it('pages claims with the same createdAt without repeating any', async () => {
    await seedMany(4, {createdAt: new Date('2026-12-01')});

    const ids = async (page) => (await listClaims(tokens.alice, {page, pageSize: 2})).body.items.map((claim) => claim._id);
    const all = [...(await ids(1)), ...(await ids(2))];

    expect(new Set(all).size).toBe(4);
    expect(all).toEqual([...all].sort().reverse());
  });

  it('total counts only what the filters and the caller allow', async () => {
    await seedMany(3, {status: 'Pending'});
    await seedClaim({status: 'Approved'});
    await seedClaim({userId: BOB.sub, status: 'Pending'});

    expect((await listClaims(tokens.alice, {status: 'Pending'})).body.total).toBe(3);
    expect((await listClaims(tokens.adjuster, {status: 'Pending'})).body.total).toBe(4);
  });

  it.each([
    ['page', '0'],
    ['page', '10001'],
    ['page', 'abc'],
    ['pageSize', '0'],
    ['pageSize', '101'],
    ['pageSize', '2.5'],
  ])('rejects %s=%s with 400', async (name, value) => {
    const res = await listClaims(tokens.alice, {[name]: value});

    expect(res.status).toBe(400);
  });

  it.each([
    ['an unknown role', 'unknownRole'],
    ['no role claim', 'noRole'],
  ])('returns 403 for a valid token with %s', async (_label, tokenName) => {
    await seedClaim();

    const res = await listClaims(tokens[tokenName]);

    expect(res.status).toBe(403);
    expect(res.body).toEqual({error: 'Forbidden'});
  });
});

describe('GET /claims/stats', () => {
  const stats = (token) => request(app).get('/claims/stats').set(bearer(token));

  it('counts all claims for an adjuster and only their own for a claimant', async () => {
    await seedClaim({status: 'Pending'});
    await seedClaim({status: 'Approved'});
    await seedClaim({status: 'In review'});
    await seedClaim({userId: BOB.sub, status: 'Approved'});

    expect((await stats(tokens.alice)).body).toEqual({total: 3, approved: 1, pending: 1});
    expect((await stats(tokens.adjuster)).body).toEqual({total: 4, approved: 2, pending: 1});
  });

  it('needs a known role', async () => {
    expect((await stats(tokens.unknownRole)).status).toBe(403);
  });
});

describe('GET /claims/:id', () => {
  it('get returns 404 for another user claim, 200 for own, 200 for adjuster', async () => {
    const claim = await seedClaim({userId: ALICE.sub});
    const id = claim._id.toString();

    const asBob = await getClaim(tokens.bob, id);
    expect(asBob.status).toBe(404);
    expect(asBob.body).toEqual(NOT_FOUND);

    const asOwner = await getClaim(tokens.alice, id);
    expect(asOwner.status).toBe(200);
    expect(asOwner.body._id).toBe(id);

    const asAdjuster = await getClaim(tokens.adjuster, id);
    expect(asAdjuster.status).toBe(200);
    expect(asAdjuster.body._id).toBe(id);
  });

  it.each(['alice', 'adjuster'])('get returns 404 for the malformed id "abc" (as %s)', async (tokenName) => {
    const res = await getClaim(tokens[tokenName], 'abc');

    expect(res.status).toBe(404);
    expect(res.body).toEqual(NOT_FOUND);
  });

  it('get returns 404 for a well-formed id that does not exist', async () => {
    const res = await getClaim(tokens.adjuster, new mongoose.Types.ObjectId().toString());

    expect(res.status).toBe(404);
    expect(res.body).toEqual(NOT_FOUND);
  });

  it('returns 403 for a valid token with an unknown role', async () => {
    const claim = await seedClaim();

    const res = await getClaim(tokens.unknownRole, claim._id.toString());

    expect(res.status).toBe(403);
  });
});

describe('the AI assessment is for adjusters only', () => {
  const CUSTOMER_FIELDS = [
    '_id',
    'claimType',
    'claimantName',
    'createdAt',
    'description',
    'documentKey',
    'incidentDate',
    'policyNumber',
    'status',
    'userId',
  ];
  const assessed = {
    status: 'In review',
    aiAssessment: {...AI_RESULT, riskLevel: 'High', suggestedAction: 'Flag for Investigation'},
    statusHistory: [{from: 'Pending', to: 'In review', by: ADJUSTER.sub, at: new Date('2026-12-22')}],
  };

  it('a new claim is answered without its assessment', async () => {
    const res = await postClaim(tokens.alice, validClaim());

    expect(Object.keys(res.body).sort()).toEqual(CUSTOMER_FIELDS);
  });

  it('a claimant list has only the customer fields', async () => {
    await seedClaim(assessed);

    const res = await listClaims(tokens.alice);

    expect(res.body.items).toHaveLength(1);
    expect(Object.keys(res.body.items[0]).sort()).toEqual(CUSTOMER_FIELDS);
  });

  it('a claimant reading one claim gets only the customer fields', async () => {
    const claim = await seedClaim(assessed);

    const res = await getClaim(tokens.alice, claim._id.toString());

    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(CUSTOMER_FIELDS);
  });

  it('a claimant cannot learn the risk level by filtering on it', async () => {
    await seedClaim(assessed);

    const res = await listClaims(tokens.alice, {riskLevel: 'High'});

    expect(res.status).toBe(403);
    expect(res.body).toEqual({error: 'Only adjusters can filter by riskLevel'});
  });

  it('an adjuster still gets the assessment and the history', async () => {
    const claim = await seedClaim(assessed);

    const [listed] = (await listClaims(tokens.adjuster)).body.items;
    const single = (await getClaim(tokens.adjuster, claim._id.toString())).body;

    for (const body of [listed, single]) {
      expect(body.aiAssessment.riskLevel).toBe('High');
      expect(body.statusHistory[0].by).toBe(ADJUSTER.sub);
    }
  });
});
