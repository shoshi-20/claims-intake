import {describe, it, expect, beforeAll, afterAll, beforeEach, vi} from 'vitest';
import request from 'supertest';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';
import {createApp} from '../server.js';
import {ClaimModel} from '../models/Claim.js';
import {assessClaim} from '../services/ai.service.js';
import {buildObjectKey, isAllowedContentType} from '../services/storage.service.js';
import {isOwnDocumentKey} from '../validation/claims.schemas.js';
import {bearer, makeKeys, signTestToken, testAuthenticate} from './helpers/auth.js';
import {useTestDatabase} from './helpers/db.js';

// The presigner is wrapped, not replaced: signing a URL is local computation with the fake
// credentials below and never contacts AWS, so the tests can check the real URL it produces
// as well as how it was called.
vi.mock('@aws-sdk/s3-request-presigner', async (importOriginal) => {
  const actual = await importOriginal();
  return {...actual, getSignedUrl: vi.fn(actual.getSignedUrl)};
});

vi.mock('../services/ai.service.js', () => ({
  assessClaim: vi.fn(),
  checkDescriptionCompleteness: vi.fn(),
}));

const ALICE = {sub: 'u1', email: 'alice@x.com', role: 'claimant'};
const BOB = {sub: 'u2', email: 'bob@x.com', role: 'claimant'};
const ADJUSTER = {sub: 'emp-1', email: 'adj@x.com', role: 'adjuster'};

const KEY_PATTERN = /^claims\/u1\/[0-9a-f-]{36}-[A-Za-z0-9._-]+$/;
const ALICE_DOCUMENT_KEY = 'claims/u1/0b5e3c2a-8f0e-4a43-9d6b-1c2d3e4f5a6b-report.pdf';

const seedClaim = (overrides = {}) =>
  ClaimModel.create({
    userId: ALICE.sub,
    claimantName: 'Alice Levi',
    policyNumber: 'POL-123',
    claimType: 'Auto',
    incidentDate: new Date('2026-12-20'),
    description: 'Rear-ended at a red light.',
    documentKey: ALICE_DOCUMENT_KEY,
    ...overrides,
  });

let app;
const tokens = {};

useTestDatabase();

beforeAll(async () => {
  vi.stubEnv('AWS_REGION', 'eu-central-1');
  vi.stubEnv('AWS_BUCKET_NAME', 'claims-test-bucket');
  vi.stubEnv('AWS_ACCESS_KEY_ID', 'AKIATESTTESTTESTTEST');
  vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'test-secret-not-real');
  vi.stubEnv('AWS_SESSION_TOKEN', undefined);

  const keys = await makeKeys();
  app = createApp({authenticate: testAuthenticate(keys.publicKey)});
  tokens.alice = await signTestToken(ALICE, keys.privateKey);
  tokens.bob = await signTestToken(BOB, keys.privateKey);
  tokens.adjuster = await signTestToken(ADJUSTER, keys.privateKey);
});

afterAll(() => {
  vi.unstubAllEnvs();
});

beforeEach(async () => {
  await ClaimModel.deleteMany({});
  vi.mocked(getSignedUrl).mockClear();
  vi.mocked(assessClaim).mockReset().mockResolvedValue({ok: false, error: {code: 'AI_CONFIG', message: 'AI off'}});
});

const keyNamePart = (key) => key.slice('claims/u1/'.length + 37);

describe('buildObjectKey', () => {
  it('buildObjectKey matches /^claims\\/u1\\/[0-9a-f-]{36}-[A-Za-z0-9._-]+$/ for "../../a b.pdf"', () => {
    const key = buildObjectKey('u1', '../../a b.pdf');

    expect(key).toMatch(KEY_PATTERN);
    expect(keyNamePart(key)).toBe('a_b.pdf');
  });

  it('keeps only the base name of a Windows path', () => {
    expect(keyNamePart(buildObjectKey('u1', 'C:\\fakepath\\report.pdf'))).toBe('report.pdf');
  });

  it('buildObjectKey handles "שם קובץ.pdf": valid key, ends with .pdf', () => {
    const key = buildObjectKey('u1', 'שם קובץ.pdf');

    expect(key).toMatch(KEY_PATTERN);
    expect(key.endsWith('.pdf')).toBe(true);
  });

  it('caps the file name at 100 characters and keeps the extension', () => {
    const key = buildObjectKey('u1', `${'a'.repeat(300)}.pdf`);

    expect(key).toMatch(KEY_PATTERN);
    expect(keyNamePart(key)).toHaveLength(100);
    expect(key.endsWith('.pdf')).toBe(true);
  });

  it('still produces a valid key when nothing is left of the name', () => {
    expect(buildObjectKey('u1', '/')).toMatch(KEY_PATTERN);
    expect(buildObjectKey('u1', '..')).toMatch(KEY_PATTERN);
  });

  it('buildObjectKey returns different keys for the same input', () => {
    expect(buildObjectKey('u1', 'photo.png')).not.toBe(buildObjectKey('u1', 'photo.png'));
  });

  it.each(['photo.png', '../../a b.pdf', 'שם קובץ.pdf', 'C:\\fakepath\\x.jpg', '/', '..', `${'é'.repeat(200)}.png`])(
    'builds a key that createClaim accepts as the owner document: %j',
    (fileName) => {
      expect(isOwnDocumentKey(buildObjectKey('u1', fileName), 'u1')).toBe(true);
    },
  );
});

describe('isAllowedContentType', () => {
  it('isAllowedContentType accepts pdf, jpeg, png and rejects text/html', () => {
    expect(isAllowedContentType('application/pdf')).toBe(true);
    expect(isAllowedContentType('image/jpeg')).toBe(true);
    expect(isAllowedContentType('image/png')).toBe(true);
    expect(isAllowedContentType('text/html')).toBe(false);
  });

  it.each(['image/svg+xml', 'image/gif', 'application/octet-stream', '', 'constructor', undefined])('rejects %j', (type) => {
    expect(isAllowedContentType(type)).toBe(false);
  });
});

describe('POST /claims/upload-url', () => {
  const askUploadUrl = (token, body) => request(app).post('/claims/upload-url').set(bearer(token)).send(body);

  it('upload-url returns 400 for text/html, 403 for an adjuster, and a key under the caller prefix', async () => {
    const html = await askUploadUrl(tokens.alice, {fileName: 'page.html', fileType: 'text/html'});
    expect(html.status).toBe(400);
    expect(html.body.error).toEqual(expect.any(String));

    const asAdjuster = await askUploadUrl(tokens.adjuster, {fileName: 'photo.png', fileType: 'image/png'});
    expect(asAdjuster.status).toBe(403);
    expect(asAdjuster.body).toEqual({error: 'Forbidden'});

    expect(getSignedUrl).not.toHaveBeenCalled();

    const ok = await askUploadUrl(tokens.alice, {fileName: '../../photo.png', fileType: 'image/png'});
    expect(ok.status).toBe(200);
    expect(ok.body.key).toMatch(KEY_PATTERN);
    expect(ok.body.key.endsWith('-photo.png')).toBe(true);
    expect(ok.body.uploadUrl).toContain(`/${ok.body.key}?`);
  });

  it('signs the upload URL for the requested content type, so a different type cannot be uploaded with it', async () => {
    const res = await askUploadUrl(tokens.alice, {fileName: 'photo.png', fileType: 'image/png'});

    const url = new URL(res.body.uploadUrl);
    expect(url.hostname).toBe('claims-test-bucket.s3.eu-central-1.amazonaws.com');
    expect(url.searchParams.get('X-Amz-SignedHeaders').split(';')).toContain('content-type');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
  });

  it.each([
    ['a missing fileType', {fileName: 'photo.png'}],
    ['an empty fileType', {fileName: 'photo.png', fileType: ''}],
  ])('answers "File type is required" for %s', async (_label, body) => {
    const res = await askUploadUrl(tokens.alice, body);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({error: 'File type is required'});
  });

  it('names every allowed type in the error for a rejected type', async () => {
    const res = await askUploadUrl(tokens.alice, {fileName: 'page.html', fileType: 'text/html'});

    expect(res.status).toBe(400);
    expect(res.body).toEqual({error: 'File type must be one of: PDF, JPEG, PNG'});
  });

  it.each([
    ['a missing fileName', {fileType: 'image/png'}],
    ['a blank fileName', {fileName: '   ', fileType: 'image/png'}],
    ['an SVG image', {fileName: 'logo.svg', fileType: 'image/svg+xml'}],
  ])('returns 400 for %s', async (_label, body) => {
    const res = await askUploadUrl(tokens.alice, body);

    expect(res.status).toBe(400);
    expect(getSignedUrl).not.toHaveBeenCalled();
  });

  it('the returned key can be used to create a claim', async () => {
    const {body} = await askUploadUrl(tokens.alice, {fileName: 'שם קובץ.pdf', fileType: 'application/pdf'});

    const res = await request(app).post('/claims').set(bearer(tokens.alice)).send({
      claimantName: 'Alice Levi',
      policyNumber: 'POL-123',
      claimType: 'Auto',
      incidentDate: '2026-12-20',
      description: 'Rear-ended at a red light.',
      documentKey: body.key,
    });

    expect(res.status).toBe(201);
    expect(res.body.documentKey).toBe(body.key);
  });
});

describe('GET /claims/:id/document-url', () => {
  const askDocumentUrl = (token, id) => request(app).get(`/claims/${id}/document-url`).set(bearer(token));

  it('document-url: owner 200, other claimant 404, adjuster 200, claim without documentKey 404; presigner called with expiresIn 300', async () => {
    const claim = await seedClaim();
    const withoutDocument = await seedClaim({documentKey: undefined});

    const asOwner = await askDocumentUrl(tokens.alice, claim._id);
    expect(asOwner.status).toBe(200);
    expect(asOwner.body).toEqual({url: expect.any(String)});

    const asBob = await askDocumentUrl(tokens.bob, claim._id);
    expect(asBob.status).toBe(404);
    expect(asBob.body).toEqual({error: 'Claim not found'});

    const asAdjuster = await askDocumentUrl(tokens.adjuster, claim._id);
    expect(asAdjuster.status).toBe(200);

    const noDocument = await askDocumentUrl(tokens.alice, withoutDocument._id);
    expect(noDocument.status).toBe(404);
    expect(noDocument.body.error).toEqual(expect.any(String));

    expect(getSignedUrl).toHaveBeenCalledTimes(2);
    for (const [, command, options] of vi.mocked(getSignedUrl).mock.calls) {
      expect(command.constructor.name).toBe('GetObjectCommand');
      expect(command.input).toEqual({Bucket: 'claims-test-bucket', Key: ALICE_DOCUMENT_KEY});
      expect(options).toEqual({expiresIn: 300});
    }
  });

  it('returns a URL for the stored key that expires in 300 seconds', async () => {
    const claim = await seedClaim();

    const res = await askDocumentUrl(tokens.alice, claim._id);

    const url = new URL(res.body.url);
    expect(url.pathname).toBe(`/${ALICE_DOCUMENT_KEY}`);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
  });

  it('returns 404 for the malformed id "abc"', async () => {
    const res = await askDocumentUrl(tokens.adjuster, 'abc');

    expect(res.status).toBe(404);
    expect(getSignedUrl).not.toHaveBeenCalled();
  });
});
