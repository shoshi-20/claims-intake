# Phase 1 Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put a hand-built API gateway in front of the services, split identity into customers and employees with RS256 tokens, enforce authorization in claims-service, add an adjuster view, and make the whole system start with `docker compose up` with real tests in CI.

**Architecture:** `user-service` signs RS256 tokens and serves its public key as JWKS. The gateway and claims-service verify tokens with that public key. The gateway authenticates, rate limits and routes, and makes no role decisions. claims-service enforces ownership, roles and status transitions. The frontend talks only to the gateway.

**Tech Stack:** Node 20, Express 5, ES modules, `jose`, `zod`, `http-proxy-middleware`, `express-rate-limit`, `helmet`, Vitest + `supertest` + `mongodb-memory-server`, React 19 + TypeScript + Vite, Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-23-phase1-foundation-design.md`

## Global Constraints

- Commit messages end with the line `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- After each task, give the owner a 3-5 sentence plain explanation of what was built and why (goal G10).
- Services stay independent: no shared package between services. The small amount of duplicated JWT-verification code in gateway and claims-service is deliberate.
- Tokens: RS256 only, signed by `user-service` only. Claims: `sub`, `id` (same value as `sub`), `email`, `role`, `iss`, `aud`, `exp`; header `kid`. Roles: `claimant` (1 day) and `adjuster` (4 hours).
- Env vars: `user-service` reads `JWT_PRIVATE_KEY` (PEM, `\n` escaped), `JWT_ISSUER`, `JWT_AUDIENCE`. claims-service and gateway read `JWKS_URL`, `JWT_ISSUER`, `JWT_AUDIENCE`. The gateway also reads `USER_SERVICE_URL`, `CLAIMS_SERVICE_URL`, `CORS_ORIGIN`, `PORT` (3000).
- Error responses keep the shape `{error: "message"}`. Login failures always return `Invalid email or password`. A request to read someone else's claim returns 404, never 403. Authentication-service-unavailable returns 503.
- Registration never reads a role from the request. Passwords: at least 8 characters. Emails are trimmed and lower-cased.
- Descriptions: at most 5,000 characters. List endpoint: newest first, default 50, `limit` 1-100.
- Allowed upload types: `application/pdf`, `image/jpeg`, `image/png`. Object key: `claims/{userId}/{uuid}-{sanitizedFileName}`. Presigned download URL lifetime: 300 seconds.
- Legal status transitions: `Pending → In review`, `In review → Approved`, `In review → Rejected`. Illegal transition returns 409. Status values: `Pending`, `In review`, `Approved`, `Rejected`.
- Rate limits: login and staff-login 10 per 15 minutes per IP (one shared counter); register 5 per hour per IP; `check-description` 30 per minute per user; all other `/claims` routes 100 per minute per user. Over the limit returns 429.
- Docker: `node:20-slim`, non-root `node` user, `npm ci --omit=dev`. In compose only the gateway and frontend publish ports.
- Frontend: reuse existing classes and CSS only. No new theme and no UI library.
- Tests never call OpenAI or AWS.

## Git Workflow

- Create the branch `phase1-foundation` from `main` before Task 1. Its first commit holds the design and plan documents (`docs: add phase 1 design and plan`).
- One commit per task, using the message in that task's last step. Never amend; fix mistakes with a new commit.
- **Review checkpoint after every task:** stop, summarise what changed and why, show `git show --stat` for the commit, and wait for the owner's go-ahead before starting the next task. The owner can say "batch" to run a group of tasks without stopping.
- Never commit `.env` files or key material. Only `.env.example` files are committed.
- No push, no pull request and no merge without the owner's explicit approval. At the end, open one pull request `phase1-foundation` → `main` and merge it with a merge commit (not squashed), so the per-task history stays visible.

## Review Focus

Failure modes the spec implies that are easy to miss. Each has a test in the task named in brackets.

1. A file name with path characters or only non-Latin letters (`../../x.pdf`, `שם קובץ.pdf`) must produce a safe, valid key. [Task 7]
2. A malformed claim id (`/claims/abc`) must return 404, not a 500. [Tasks 5, 6]
3. The same email in a different case (`A@x.com` vs `a@x.com`) is the same account: registration returns 409 and login works with either case. [Task 2]
4. A valid token with an unknown or missing `role` must get 403, not an error. [Task 4]
5. If the JWKS endpoint is unreachable, the gateway and claims-service return 503 instead of hanging, crashing or wrongly saying 401. [Tasks 4, 9]

## File Structure

```
scripts/generate-keys.mjs                 create  prints a JWT_PRIVATE_KEY line
user-service/
  lib/keys.js, lib/tokens.js, lib/jwks.js create  key loading, signToken, getJwks
  validation/auth.schemas.js              create  zod schemas
  controllers/auth.controller.js          modify  register, login, staffLogin
  scripts/seed-adjuster.js                create  createAdjuster + CLI
  db/init.sql                             modify  customers, employees
  test/*.test.js                          create
claims-service/
  server.js, index.js                     modify  createApp without side effects
  middleware/auth.middleware.js           modify  JWKS verification
  middleware/authorize.js                 create  requireRole
  validation/claims.schemas.js            create  zod schemas, id check
  services/claimStatus.js                 create  transitions
  services/storage.service.js             create  keys, presigned URLs
  services/ai.service.js, models/Claim.js, controllers/, routes/  modify
  test/**                                 create
gateway/                                  create  src/app.js, src/rateLimits.js, index.js, test/
frontend/src/                             modify  config, api/http.ts, auth/token.ts, utils/*, pages/*, components/*
Dockerfiles x4, nginx.conf, docker-compose.yml, .env.example files, README.md, .github/workflows/ci.yml
```

---

### Task 1: Key pair, token signing and JWKS in user-service

**Files:**
- Create: `scripts/generate-keys.mjs`, `user-service/lib/keys.js`, `user-service/lib/tokens.js`, `user-service/lib/jwks.js`, `user-service/test/tokens.test.js`, `user-service/vitest.config.js`
- Modify: `user-service/server.js`, `user-service/package.json` (add `jose`, `zod`; remove `jsonwebtoken`, `jest`; add `vitest`; `"test": "vitest run"`)

**Interfaces:**
- Produces: `signToken({sub, email, role}, expiresIn: string): Promise<string>` (adds `id` = `sub`, `iss`, `aud`, header `kid`, alg RS256). `getJwks(): Promise<{keys: object[]}>` (public parts only). Route `GET /.well-known/jwks.json`. The key is loaded lazily from `process.env.JWT_PRIVATE_KEY` on first use. `kid` is the JWK thumbprint.

- [ ] **Step 1: Write failing tests.** In the test, generate a key pair, set `process.env.JWT_PRIVATE_KEY/JWT_ISSUER/JWT_AUDIENCE`.
```js
it('signs RS256 tokens that verify against the JWKS')   // jwtVerify with createLocalJWKSet(await getJwks()); payload.sub/id/email/role match
it('sets the kid header from the JWKS key')              // decodeProtectedHeader(token).kid === jwks.keys[0].kid
it('serves JWKS with no private fields')                 // GET /.well-known/jwks.json 200; keys[0] has no "d","p","q"
it('rejects a token signed with another key')            // jwtVerify throws
```
- [ ] **Step 2:** Run `npm test --prefix user-service`. Expected: FAIL (modules missing).
- [ ] **Step 3:** `keys.js` must accept both literal `\n` sequences and real newlines in `JWT_PRIVATE_KEY` (Docker Compose expands `\n` inside double-quoted env_file values, so both forms occur). Implement the interfaces with `jose` (`importPKCS8`, `exportJWK`, `calculateJwkThumbprint`, `SignJWT`). `generate-keys.mjs` uses `node:crypto` `generateKeyPairSync('rsa', {modulusLength: 2048})` and prints `JWT_PRIVATE_KEY="<pkcs8 pem with \n escaped>"`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(user-service): sign RS256 tokens and publish JWKS`.

### Task 2: Customer register and login

**Files:**
- Create: `user-service/validation/auth.schemas.js`, `user-service/test/customers.test.js`
- Modify: `user-service/controllers/auth.controller.js`, `user-service/db/init.sql` (tables `customers` and `employees` per spec 4.2; `employees.role` has `CHECK (role = 'adjuster')`, `active BOOLEAN DEFAULT TRUE`), `user-service/routes/auth.route.js`

**Interfaces:**
- Consumes: `signToken` (Task 1).
- Produces: `registerSchema`, `loginSchema` (zod). `POST /auth/register` → 201 `{id, email}`; `POST /auth/login` → 200 `{token}` (role `claimant`, `1d`). Tests mock `db/pool.js` with `vi.mock`.

- [ ] **Step 1: Write failing tests.**
```js
it('register inserts only into customers and ignores a role in the body')   // pool.query SQL contains "customers", params have no "adjuster"
it('register returns 400 for an invalid email and for a 7-character password')
it('register lower-cases the email')                                        // param === 'a@x.com' for 'A@X.com'
it('register returns 409 on unique violation (23505)')                      // also the same email in different case
it('login returns the identical 401 body for unknown email and wrong password')  // {error: 'Invalid email or password'}
it('login does not consult employees')                                      // no pool.query call mentions "employees"
it('login returns a claimant token with a 1 day lifetime')                  // exp - iat === 86400, role 'claimant', id === sub
```
- [ ] **Step 2:** Run `npm test --prefix user-service`. Expected: FAIL.
- [ ] **Step 3:** Rewrite `register` and `login` with the schemas. When the account is missing, run `bcrypt.compare` against a constant dummy hash so timing matches. Delete the `debugger` line.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(user-service): customer register/login with validation`.

### Task 3: Staff login and adjuster seed script

**Files:**
- Create: `user-service/scripts/seed-adjuster.js`, `user-service/test/staff.test.js`
- Modify: `user-service/controllers/auth.controller.js`, `user-service/routes/auth.route.js`, `user-service/package.json` (script `seed:adjuster`)

**Interfaces:**
- Consumes: `signToken`, `loginSchema`.
- Produces: `POST /auth/staff/login` → 200 `{token}` (role `adjuster`, `4h`). `createAdjuster(pool, {email, password}): Promise<{id, email}>` exported from the seed file; the CLI runs `node scripts/seed-adjuster.js <email> <password>`.

- [ ] **Step 1: Write failing tests.**
```js
it('staff login returns an adjuster token with a 4 hour lifetime')          // exp - iat === 14400
it('staff login queries only employees')
it('staff login returns the generic 401 for an inactive employee')           // {error: 'Invalid email or password'}
it('createAdjuster stores a bcrypt hash, never the plain password')          // param !== password, bcrypt.compare true
```
- [ ] **Step 2:** Run tests. Expected: FAIL.
- [ ] **Step 3:** Implement `staffLogin` (reject `active = false` with the same generic error and dummy compare) and the seed file.
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(user-service): staff login and adjuster seed script`.

### Task 4: claims-service testable app and JWKS authentication

**Files:**
- Create: `claims-service/middleware/authorize.js`, `claims-service/test/helpers/auth.js`, `claims-service/test/auth.test.js`, `claims-service/vitest.config.js`
- Modify: `claims-service/server.js`, `claims-service/index.js`, `claims-service/middleware/auth.middleware.js`, `claims-service/package.json` (add `jose`, `zod`, `vitest`, `mongodb-memory-server`; remove `jsonwebtoken`, `bcrypt`, `jest`)

**Interfaces:**
- Produces: `createApp(): express.Express` from `server.js` (no DB connection, no `listen`; `index.js` does `import 'dotenv/config'` first, connects Mongo, then listens). `createAuthenticate({getKey, issuer, audience}): RequestHandler` and the default `authenticate` built from env with `createRemoteJWKSet(new URL(JWKS_URL))`; sets `req.user = {id, email, role}`. `requireRole(...roles): RequestHandler` → 403 `{error: 'Forbidden'}`. Test helpers: `makeKeys()`, `signTestToken({sub, email, role, ...overrides}, privateKey, options)`.
- Verification: `jwtVerify` with `algorithms: ['RS256']`, issuer, audience. Missing header → 401 `No token`; any other JOSE error → 401 `Invalid token`; JWKS fetch failure (`JWKSTimeout` or a non-JOSE error) → 503 `Authentication service unavailable`.

- [ ] **Step 1: Write failing tests** (a tiny Express app with `createAuthenticate` and a route guarded by `requireRole('adjuster')`).
```js
it('accepts a valid RS256 token and sets req.user')
it('returns 401 for: no header, HS256 token, token signed by another key, expired token, wrong audience, tampered payload')
it('returns 503 when the key resolver throws a network error')                  // Review Focus 5
it('requireRole returns 403 for a valid token with an unknown role')            // Review Focus 4
it('requireRole returns 403 for a valid token with no role claim')
it('GET /health stays public and createApp does not connect to a database')
```
- [ ] **Step 2:** Run `npm test --prefix claims-service`. Expected: FAIL.
- [ ] **Step 3:** Implement. Remove the `console.log` of the decoded token. Move `connectDB` into `index.js`.
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(claims-service): verify RS256 tokens via JWKS, add requireRole`.

### Task 5: Claim creation, listing and retrieval with ownership

**Files:**
- Create: `claims-service/validation/claims.schemas.js`, `claims-service/test/claims.test.js`
- Modify: `claims-service/controllers/claims.controller.js`, `claims-service/routes/claims.route.js`, `claims-service/models/Claim.js` (`userId` required; index `{userId: 1, createdAt: -1}`), `claims-service/server.js`

**Interfaces:**
- Consumes: `createAuthenticate`, `requireRole`, test helpers (Task 4).
- Produces: `createClaimSchema` (all fields except `documentKey` required; `description` trimmed, 1-5,000 characters; `claimType` in `ClaimType`; valid `incidentDate`), `listQuerySchema` (`status`, `riskLevel`, `limit`), `isValidObjectId(id): boolean`. Tests use `mongodb-memory-server` and `vi.mock('../services/ai.service.js')`.
- `documentKey` is optional because the frontend allows claims without a document; when present it must start with `claims/{userId}/`.

- [ ] **Step 1: Write failing tests** (claimant and adjuster tokens from the helpers).
```js
it('creates a claim with userId from the token and ignores userId in the body')
it('returns 400 and never calls the AI for: invalid claimType, whitespace-only description, 5001-character description, invalid incidentDate')
it('accepts a claim without documentKey')
it('returns 400 for a documentKey under another user prefix')
it('returns 403 when an adjuster creates a claim')
it('claimant list returns only own claims, newest first')
it('adjuster list returns all claims and filters by status and riskLevel')
it('list defaults to 50 and rejects limit=101 with 400')
it('get returns 404 for another user claim, 200 for own, 200 for adjuster')
it('get returns 404 for the malformed id "abc"')                                // Review Focus 2
```
- [ ] **Step 2:** Run tests. Expected: FAIL.
- [ ] **Step 3:** Implement. Validate before any AI call. Wrap `req.params.id` with `isValidObjectId`. Apply `requireRole` per the authorization table in spec 4.3.
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(claims-service): ownership, validation and role checks for claims`.

### Task 6: Status transitions and history

**Files:**
- Create: `claims-service/services/claimStatus.js`, `claims-service/test/status.test.js`
- Modify: `claims-service/controllers/claims.controller.js` (`updateStatus`), `claims-service/models/Claim.js` (`statusHistory: [{from, to, by, at}]`)

**Interfaces:**
- Produces: `allowedNextStatuses(status: string): string[]`, `isLegalTransition(from: string, to: string): boolean`. `PATCH /claims/:id/status` is adjuster-only; it returns the updated claim.

- [ ] **Step 1: Write failing tests.**
```js
it('allowedNextStatuses: Pending→["In review"], In review→["Approved","Rejected"], Approved→[], Rejected→[]')
it('adjuster moves Pending→In review and the change is appended to statusHistory')   // {from:'Pending', to:'In review', by: adjusterId, at: Date}
it('returns 409 for Pending→Approved and for any change from Approved')
it('returns 400 for a status outside the enum, 404 for unknown and malformed ids, 403 for a claimant')
```
- [ ] **Step 2:** Run tests. Expected: FAIL.
- [ ] **Step 3:** Implement with `isLegalTransition`; append to `statusHistory` in the same save.
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(claims-service): enforce status transitions with history`.

### Task 7: Safe uploads and document download

**Files:**
- Create: `claims-service/services/storage.service.js`, `claims-service/test/storage.test.js`
- Modify: `claims-service/controllers/claims.controller.js` (`getUploadUrl`, new `getDocumentUrl`), `claims-service/routes/claims.route.js`

**Interfaces:**
- Produces: `buildObjectKey(userId: string, fileName: string): string`, `isAllowedContentType(type: string): boolean`, `createUploadUrl({userId, fileName, fileType}): Promise<{uploadUrl, key}>`, `createDownloadUrl(key: string): Promise<string>` (expires 300). `POST /claims/upload-url` (claimant only), `GET /claims/:id/document-url` → `{url}` (owner or adjuster). The S3 client is created lazily. Tests mock `@aws-sdk/s3-request-presigner`.

- [ ] **Step 1: Write failing tests.**
```js
it('buildObjectKey matches /^claims\/u1\/[0-9a-f-]{36}-[A-Za-z0-9._-]+$/ for "../../a b.pdf"')  // no slashes after the prefix
it('buildObjectKey handles "שם קובץ.pdf": valid key, ends with .pdf')                          // Review Focus 1
it('buildObjectKey returns different keys for the same input')
it('isAllowedContentType accepts pdf, jpeg, png and rejects text/html')
it('upload-url returns 400 for text/html, 403 for an adjuster, and a key under the caller prefix')
it('document-url: owner 200, other claimant 404, adjuster 200, claim without documentKey 404; presigner called with expiresIn 300')
```
- [ ] **Step 2:** Run tests. Expected: FAIL.
- [ ] **Step 3:** Implement. Sanitize by taking the base name, replacing characters outside `[A-Za-z0-9._-]` with `_`, and capping at 100 characters. The UUID prefix guarantees uniqueness.
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(claims-service): safe upload keys and document download URLs`.

### Task 8: AI input hardening and check-description validation

**Files:**
- Create: `claims-service/test/ai.test.js`
- Modify: `claims-service/services/ai.service.js`, `claims-service/controllers/claims.controller.js` (`checkDescription`)

**Interfaces:**
- Consumes: `createClaimSchema` pieces from Task 5. `assessClaim` and `checkDescriptionCompleteness` keep their signatures. Tests mock the `openai` module.

- [ ] **Step 1: Write failing tests.**
```js
it('the system prompt contains no claimType, incidentDate or description value')   // user message JSON carries them
it('reads OPENAI_MODEL at call time')                                             // set env after import; create() called with that model
it('check-description returns 400 and never calls the AI for an empty or 5001-character description or an invalid claimType')
it('check-description returns 403 for an adjuster')
```
- [ ] **Step 2:** Run tests. Expected: FAIL.
- [ ] **Step 3:** Move per-claim values from the system prompts into the user message JSON. Read `OPENAI_MODEL` inside `completeJson`. Validate the body before calling the AI.
- [ ] **Step 4:** Run `npm test --prefix claims-service`. Expected: all PASS.
- [ ] **Step 5:** Commit `fix(claims-service): keep user input out of AI system prompts`.

### Task 9: Gateway core

**Files:**
- Create: `gateway/package.json` (type module; deps `express`, `http-proxy-middleware`, `helmet`, `cors`, `express-rate-limit`, `jose`, `dotenv`; dev `vitest`, `supertest`), `gateway/src/app.js`, `gateway/index.js`, `gateway/test/gateway.test.js`, `gateway/vitest.config.js`

**Interfaces:**
- Produces: `createApp({getKey, issuer, audience, userServiceUrl, claimsServiceUrl, corsOrigin, limiters?}): express.Express`. `index.js` builds it from env using `createRemoteJWKSet` and listens on `PORT` (3000).
- Public (no token): `GET /health` (answered by the gateway), `POST /auth/register`, `POST /auth/login`, `POST /auth/staff/login`. Every other path needs a valid token. Only `/auth` and `/claims` are proxied; any other path, including `/.well-known/*`, returns 404.
- Do NOT parse request bodies in the gateway. Use `createProxyMiddleware({target, pathFilter})` mounted at the root so path prefixes are kept. Upstream errors → 502 `{error: 'Service unavailable'}`. JWKS failure → 503 (same rule as Task 4). Adds and forwards `X-Request-Id` (generate with `crypto.randomUUID()` if absent) and returns it on the response. Forward `Authorization` unchanged.

- [ ] **Step 1: Write failing tests** using stub upstream servers on ephemeral ports and a generated key pair.
```js
it('answers GET /health without proxying')
it('returns 401 without calling the upstream for: no token, HS256 token, other-key token, expired token')
it('proxies a valid token to claims-service with the same Authorization header and an X-Request-Id')
it('proxies the three public auth routes without a token and delivers the JSON body intact')
it('returns 401 for a non-public /auth path without a token and 404 for /.well-known/jwks.json')
it('returns 503 when the key resolver fails with a network error')               // Review Focus 5
it('returns 502 when the upstream is down')
it('sets CORS only for the allowed origin and sends helmet headers')            // x-content-type-options: nosniff
```
- [ ] **Step 2:** Run `npm test --prefix gateway`. Expected: FAIL.
- [ ] **Step 3:** Implement `src/app.js` in this order: request id → helmet → cors → `/health` → authentication (skipping the public routes) → proxies.
- [ ] **Step 4:** Run tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(gateway): authenticating reverse proxy`.

### Task 10: Gateway rate limiting and walkthrough

**Files:**
- Create: `gateway/src/rateLimits.js`, `gateway/test/rateLimits.test.js`, `docs/gateway-walkthrough.md`
- Modify: `gateway/src/app.js`

**Interfaces:**
- Produces: `buildLimiters(overrides?): {login, register, checkDescription, claims}` with the defaults from Global Constraints. `login` is one shared counter applied to both `POST /auth/login` and `POST /auth/staff/login`. `checkDescription` and `claims` are keyed by `req.user.id` and mounted after authentication; `claims` covers every `/claims` route except check-description. Over the limit: 429 `{error: 'Too many requests, please try again later'}`.

- [ ] **Step 1: Write failing tests** (limits injected with `max: 2`).
```js
it('the third login attempt from one IP returns 429, counting customer and staff logins together')
it('the sixth register in the window returns 429 with the default limits')      // use a fake clock or the injected limit
it('check-description limits per user: user A is limited, user B is not')
it('other /claims routes use their own counter, separate from check-description')
```
- [ ] **Step 2:** Run tests. Expected: FAIL.
- [ ] **Step 3:** Implement with `express-rate-limit` (`standardHeaders: true`, `legacyHeaders: false`). Write `docs/gateway-walkthrough.md` (at most one page): request flow, how token verification works, how rate limits are keyed, and why the gateway holds no business logic.
- [ ] **Step 4:** Run `npm test --prefix gateway`. Expected: all PASS.
- [ ] **Step 5:** Commit `feat(gateway): per-route rate limits and walkthrough`.

### Task 11: Frontend shared changes

**Files:**
- Create: `frontend/src/config.ts`, `frontend/src/api/http.ts`, `frontend/src/auth/token.ts`, `frontend/src/utils/claimStatus.ts`, `frontend/src/utils/files.ts`, `frontend/src/utils/*.test.ts`, `frontend/.env.example`
- Modify: `frontend/package.json` (add `vitest`, script `test`), `frontend/src/api/auth.api.ts`, `frontend/src/api/claims.api.ts`, `frontend/src/api/useClaimsApi.ts`, `frontend/src/App.tsx`, `frontend/src/context.ts`, `frontend/src/types.ts`, `frontend/src/pages/AuthenticationCard.tsx`, `frontend/src/pages/Claims.tsx`, `frontend/src/components/FileInput.tsx`, `frontend/src/App.css`; delete `frontend/src/.env`

**Interfaces:**
- Produces: `API_URL` (`import.meta.env.VITE_API_URL`, default `http://localhost:3000`). `registerUnauthorizedHandler(fn: () => void): void` and `getErrorMessage(error: unknown, fallback: string): string` in `api/http.ts`. `getUserFromToken(token: string): {id, email, role} | null` in `auth/token.ts`. `allowedNextStatuses(status: string): string[]` in `utils/claimStatus.ts` (same table as the backend). `isAllowedFile(file: {type: string}): boolean` in `utils/files.ts`. `getDocumentUrl(id: string, token: string): Promise<string>` in `claims.api.ts`. `AuthUser` gains `role: 'claimant' | 'adjuster'`.

- [ ] **Step 1: Write failing tests.**
```ts
it('getUserFromToken reads id, email and role from the payload and returns null for garbage')
it('getErrorMessage returns response.data.error for an axios error and the fallback otherwise')
it('allowedNextStatuses matches the backend table')
it('isAllowedFile accepts pdf, jpeg, png and rejects text/html')
```
- [ ] **Step 2:** Run `npm test --prefix frontend`. Expected: FAIL.
- [ ] **Step 3:** Implement the helpers, then wire them in: a single axios instance with a 401 response interceptor that calls the registered handler (App registers one that clears the token and navigates to login); inline `<p className='form-error'>` messages in `AuthenticationCard` instead of `alert` (take the colour from the existing CSS variables); `FileInput` with `accept` and an inline message for rejected files; enum value `'In review'`; the Document column shows a **View** button that opens `getDocumentUrl` in a new tab with `noopener`; the "Approved today" card is labeled "Approved".
- [ ] **Step 4:** Run `npm test --prefix frontend`, `npm run lint --prefix frontend` and `npm run build --prefix frontend`. Expected: PASS. Fix existing lint errors in the files you touch.
- [ ] **Step 5:** Commit `feat(frontend): gateway URL, 401 handling, inline errors, safe uploads`.

### Task 12: Frontend adjuster view

**Files:**
- Modify: `frontend/src/App.tsx`, `frontend/src/context.ts`, `frontend/src/api/auth.api.ts`, `frontend/src/api/claims.api.ts`, `frontend/src/api/useClaimsApi.ts`, `frontend/src/pages/AuthenticationCard.tsx`, `frontend/src/pages/Claims.tsx`, `frontend/src/pages/NewClaim.tsx`, `frontend/src/App.css`

**Interfaces:**
- Consumes: Task 11 helpers.
- Produces: `loginPathFor(role: 'claimant' | 'adjuster' | null): string` in `auth/token.ts` (`'/staff/login'` for `adjuster`, otherwise `'/login'`), used by sign-out and by the 401 handler so an expired adjuster session returns to the staff login. `staffLogin(email, password)` in `auth.api.ts`. `login(email, password, kind?: 'customer' | 'staff')` in the context. `updateStatus(id, status)` exposed by `useClaimsApi`. `getClaims(filters?: {status?: string; riskLevel?: string})`. Route `/staff/login` (`AuthenticationCard action='staff-login'`: title "Staff sign in", no register link).

- [ ] **Step 1: Write the failing test for the role-based behavior that is pure logic.**
```ts
it('loginPathFor("adjuster") is "/staff/login"; "claimant" and null give "/login"')
it('allowedNextStatuses returns [] for an unknown status')
```
- [ ] **Step 2:** Run `npm test --prefix frontend`. Expected: the new case FAILS.
- [ ] **Step 3:** Implement, reusing existing classes only:
  - The customer login page gets a "Staff sign in" link. Sign-out and the 401 handler from Task 11 navigate to `loginPathFor(role)`, using the role held before the token is cleared.
  - `Claims.tsx` is role-aware. Claimants: title "My Claims", as today. Adjusters: title "All Claims", status and AI-risk filters (`form-select`) above the table that refetch with query parameters, an **Action** column with a `form-select` offering only `allowedNextStatuses(claim.status)` (nothing for final statuses) that calls `updateStatus` and refreshes the row, and no `+ New claim` button.
  - `NewClaim.tsx` redirects adjusters to `/claims`.
- [ ] **Step 4:** Run tests, lint and build. Then run the stack manually (Task 13) and verify as a claimant and as an adjuster: the adjuster sees all claims, filters, opens a document, moves a claim `Pending → In review → Approved`, and sees no action on the Approved claim.
- [ ] **Step 5:** Commit `feat(frontend): adjuster view`.

### Task 13: Docker, compose and README

**Files:**
- Create: `user-service/Dockerfile`, `claims-service/Dockerfile`, `gateway/Dockerfile`, `frontend/Dockerfile`, `frontend/nginx.conf`, `docker-compose.yml`, `.env.example`, `user-service/.env.example`, `claims-service/.env.example`, `gateway/.env.example`, `.dockerignore` in each service
- Modify: `README.md` (architecture diagram from the spec, quick start with compose, key generation, seeding an adjuster, the ports, and a one-time migration note for an existing local database: `ALTER TABLE users RENAME TO customers;` plus creating `employees`. Old HS256 tokens stop working, so everyone logs in again)

**Interfaces:**
- Produces: compose services `postgres` (`postgres:16`, `user-service/db/init.sql` mounted into `/docker-entrypoint-initdb.d`, `pg_isready` healthcheck), `mongo` (`mongo:7`, ping healthcheck), `user-service`, `claims-service`, `gateway` (`3000:3000`), `frontend` (nginx on `8080:80`, `VITE_API_URL=http://localhost:3000` as a build arg, `try_files $uri /index.html` for the SPA). Gateway `CORS_ORIGIN=http://localhost:8080`. Only `gateway` and `frontend` have `ports`. Healthchecks for node services use `node -e "fetch('http://localhost:PORT/health')..."` (no curl in slim). `depends_on` uses `condition: service_healthy`.

- [ ] **Step 1:** Write the Dockerfiles (`node:20-slim`, `npm ci --omit=dev`, `USER node`) and `docker-compose.yml`.
- [ ] **Step 2:** Run `docker compose --env-file .env.example config`. Expected: valid config, no errors.
- [ ] **Step 3:** Run `node scripts/generate-keys.mjs`, copy the output and your OpenAI/AWS values into `.env`, then `docker compose up --build -d`. Expected: all services healthy (`docker compose ps`).
- [ ] **Step 4:** Verify the done-when points with curl:
  - `curl -i localhost:3000/health` → 200.
  - `curl -i localhost:3001/health` and `localhost:3002/health` → connection refused.
  - Register and log in through `localhost:3000/auth/...`, then `GET /claims` with the token → 200; without a token → 401.
  - Seed an adjuster: `docker compose exec user-service npm run seed:adjuster -- adjuster@example.com 'Passw0rd!'`; log in via `/auth/staff/login`; list all claims.
  - `POST /auth/login` with the adjuster's email → 401.
- [ ] **Step 5:** Commit `feat: docker compose setup and docs`.

### Task 14: CI

**Files:**
- Modify: `.github/workflows/ci.yml`

- [ ] **Step 1:** Edit the workflow: the test jobs for `user-service`, `claims-service` and `gateway` run `npm ci` and `npm test` with no skip-if-empty logic; add `gateway` to the install matrix; remove `continue-on-error` from the frontend job and add `npm test`; add a `compose` job that runs `docker compose --env-file .env.example config` and `docker compose build` (no push). Cache `~/.cache/mongodb-binaries` for claims-service.
- [ ] **Step 2:** Run all four test suites, lint and build locally. Expected: PASS.
- [ ] **Step 3:** Confirm the pipeline can fail: temporarily break one assertion, run that suite and see it fail, then revert.
- [ ] **Step 4:** Commit `ci: required tests for all services and compose build`. With the owner's OK, push the branch and confirm the workflow is green.

---

## Self-review notes

- **Spec coverage:** G1 → T9-10; G2/G3 → T1; G4 → T2-3; G5 → T4-7; G6 → T4-8 and T2-3; G7 → T11-12; G8 → T13; G9 → T14 and every task's tests; G10 → Global Constraints and the T10 walkthrough. `statusHistory` → T6; document URL → T7; request id, CORS, helmet → T9; `.env.example`, healthchecks, non-root → T13.
- **Decisions the spec left open that this plan fixes:** `documentKey` is optional (the frontend and README already allow claims without a document, but the current backend rejects them); the login limiter is one counter shared by customer and staff login; the general `/claims` limiter excludes check-description; the gateway returns 502 for a dead upstream and 503 for an unreachable JWKS endpoint.
