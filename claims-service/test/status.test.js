import {describe, it, expect, beforeAll, beforeEach, afterEach, vi} from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import {createApp} from '../server.js';
import {ClaimModel} from '../models/Claim.js';
import {assessClaim} from '../services/ai.service.js';
import {allowedNextStatuses, isLegalTransition} from '../services/claimStatus.js';
import {bearer, makeKeys, signTestToken, testAuthenticate} from './helpers/auth.js';
import {useTestDatabase} from './helpers/db.js';

vi.mock('../services/ai.service.js', () => ({
  assessClaim: vi.fn(),
  checkDescriptionCompleteness: vi.fn(),
}));

const ALICE = {sub: 'u1', email: 'alice@x.com', role: 'claimant'};
const ADJUSTER = {sub: 'emp-1', email: 'adj@x.com', role: 'adjuster'};
const NOT_FOUND = {error: 'Claim not found'};

const seedClaim = (overrides = {}) =>
  ClaimModel.create({
    userId: ALICE.sub,
    claimantName: 'Alice Levi',
    policyNumber: 'POL-123',
    claimType: 'Home',
    incidentDate: new Date('2026-12-20'),
    description: 'Water leak from the upstairs flat.',
    ...overrides,
  });

let app;
const tokens = {};

useTestDatabase();

beforeAll(async () => {
  const keys = await makeKeys();
  app = createApp({authenticate: testAuthenticate(keys.publicKey)});
  tokens.alice = await signTestToken(ALICE, keys.privateKey);
  tokens.adjuster = await signTestToken(ADJUSTER, keys.privateKey);
});

beforeEach(async () => {
  await ClaimModel.deleteMany({});
});

afterEach(() => {
  vi.restoreAllMocks();
});

const patchStatus = (token, id, body) => request(app).patch(`/claims/${id}/status`).set(bearer(token)).send(body);

describe('claimStatus', () => {
  it('allowedNextStatuses: Pending→["In review"], In review→["Approved","Rejected"], Approved→[], Rejected→[]', () => {
    expect(allowedNextStatuses('Pending')).toEqual(['In review']);
    expect(allowedNextStatuses('In review')).toEqual(['Approved', 'Rejected']);
    expect(allowedNextStatuses('Approved')).toEqual([]);
    expect(allowedNextStatuses('Rejected')).toEqual([]);
  });

  it.each(['Closed', '', undefined, 'constructor', '__proto__', 'toString'])('allowedNextStatuses returns [] for the unknown status %j', (status) => {
    expect(allowedNextStatuses(status)).toEqual([]);
  });

  it('allowedNextStatuses returns a copy, so callers cannot change the table', () => {
    allowedNextStatuses('Pending').push('Approved');

    expect(allowedNextStatuses('Pending')).toEqual(['In review']);
  });

  it('isLegalTransition follows the table and rejects staying in the same status', () => {
    expect(isLegalTransition('Pending', 'In review')).toBe(true);
    expect(isLegalTransition('In review', 'Rejected')).toBe(true);
    expect(isLegalTransition('Pending', 'Approved')).toBe(false);
    expect(isLegalTransition('Pending', 'Pending')).toBe(false);
    expect(isLegalTransition('Approved', 'In review')).toBe(false);
  });
});

describe('PATCH /claims/:id/status', () => {
  it('adjuster moves Pending→In review and the change is appended to statusHistory', async () => {
    const claim = await seedClaim();
    const id = claim._id.toString();

    const res = await patchStatus(tokens.adjuster, id, {status: 'In review'});

    expect(res.status).toBe(200);
    expect(res.body._id).toBe(id);
    expect(res.body.status).toBe('In review');
    expect(res.body.statusHistory).toEqual([{from: 'Pending', to: 'In review', by: ADJUSTER.sub, at: expect.any(String)}]);

    const stored = await ClaimModel.findById(id);
    expect(stored.status).toBe('In review');
    expect(stored.statusHistory).toHaveLength(1);
    expect(stored.statusHistory[0].toObject()).toEqual({from: 'Pending', to: 'In review', by: ADJUSTER.sub, at: expect.any(Date)});
  });

  it('keeps the full history in order across two changes', async () => {
    const claim = await seedClaim();
    const id = claim._id.toString();

    await patchStatus(tokens.adjuster, id, {status: 'In review'});
    const res = await patchStatus(tokens.adjuster, id, {status: 'Approved'});

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('Approved');
    expect(res.body.statusHistory.map(({from, to}) => `${from}→${to}`)).toEqual(['Pending→In review', 'In review→Approved']);
  });

  it.each([
    ['Pending', 'Approved'],
    ['Pending', 'Rejected'],
    ['Pending', 'Pending'],
    ['Approved', 'Rejected'],
    ['Approved', 'In review'],
    ['Approved', 'Pending'],
    ['Approved', 'Approved'],
    ['Rejected', 'Approved'],
  ])('returns 409 for %s→%s and leaves the claim unchanged', async (from, to) => {
    const claim = await seedClaim({status: from});

    const res = await patchStatus(tokens.adjuster, claim._id.toString(), {status: to});

    expect(res.status).toBe(409);
    expect(res.body.error).toEqual(expect.any(String));
    const stored = await ClaimModel.findById(claim._id);
    expect(stored.status).toBe(from);
    expect(stored.statusHistory).toHaveLength(0);
  });

  it('returns 409 when another adjuster changed the status after this request read it', async () => {
    const claim = await seedClaim({status: 'In review'});
    // Simulates two adjusters deciding at the same moment: this request reads "In review",
    // then the other adjuster's Rejected is written before this request writes Approved.
    const findOne = ClaimModel.findOne.bind(ClaimModel);
    vi.spyOn(ClaimModel, 'findOne').mockImplementationOnce(async (...args) => {
      const current = await findOne(...args);
      await ClaimModel.updateOne({_id: claim._id}, {status: 'Rejected'});
      return current;
    });

    const res = await patchStatus(tokens.adjuster, claim._id.toString(), {status: 'Approved'});

    expect(res.status).toBe(409);
    const stored = await ClaimModel.findById(claim._id);
    expect(stored.status).toBe('Rejected');
    expect(stored.statusHistory).toHaveLength(0);
  });

  it.each([
    ['a status outside the enum', {status: 'Closed'}],
    ['a lower-case status', {status: 'approved'}],
    ['a missing status', {}],
    ['a non-string status', {status: ['Approved']}],
  ])('returns 400 for %s', async (_label, body) => {
    const claim = await seedClaim();

    const res = await patchStatus(tokens.adjuster, claim._id.toString(), body);

    expect(res.status).toBe(400);
    expect(res.body.error).toEqual(expect.any(String));
    expect((await ClaimModel.findById(claim._id)).status).toBe('Pending');
  });

  it.each([
    ['an unknown id', () => new mongoose.Types.ObjectId().toString()],
    ['the malformed id "abc"', () => 'abc'],
  ])('returns 404 for %s', async (_label, makeId) => {
    const res = await patchStatus(tokens.adjuster, makeId(), {status: 'In review'});

    expect(res.status).toBe(404);
    expect(res.body).toEqual(NOT_FOUND);
  });

  it('returns 403 for a claimant, even on their own claim', async () => {
    const claim = await seedClaim({userId: ALICE.sub});

    const res = await patchStatus(tokens.alice, claim._id.toString(), {status: 'In review'});

    expect(res.status).toBe(403);
    expect(res.body).toEqual({error: 'Forbidden'});
    expect((await ClaimModel.findById(claim._id)).status).toBe('Pending');
  });

  it('a new claim starts with an empty statusHistory that the request body cannot fill', async () => {
    vi.mocked(assessClaim).mockResolvedValue({ok: false, error: {code: 'AI_CONFIG', message: 'AI off'}});

    const res = await request(app)
      .post('/claims')
      .set(bearer(tokens.alice))
      .send({
        claimantName: 'Alice Levi',
        policyNumber: 'POL-123',
        claimType: 'Home',
        incidentDate: '2026-12-20',
        description: 'Water leak.',
        statusHistory: [{from: 'Pending', to: 'Approved', by: 'u1', at: '2026-12-20'}],
      });

    expect(res.status).toBe(201);
    expect((await ClaimModel.findById(res.body._id)).statusHistory).toHaveLength(0);
  });
});
