# Frontend Architecture and Cookie Sessions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the frontend to a feature-based structure with cookie sessions, server state in TanStack Query, validated forms and a paginated claims list.

**Architecture:** `user-service` puts the token in an `HttpOnly` cookie. The gateway turns the cookie into an `Authorization` header, so `claims-service` authentication does not change. The frontend holds no token and reads the user from `/auth/me`.

**Tech Stack:** Express 5, jose, React 19, React Router 7, axios, TanStack Query 5, React Hook Form 7, Zod 4, Vitest, Testing Library, jsdom.

**Spec:** `docs/superpowers/specs/2026-12-28-frontend-architecture-design.md`

## Global Constraints

- Cookie: name `access_token`, `HttpOnly`, `SameSite=Strict`, `Path=/`, host only. `Max-Age` 86400 (customer) or 14400 (staff). `Secure` unless `COOKIE_SECURE=false`.
- No token in any response body or in frontend code.
- Frontend dependencies: `app` imports `features` and `shared`; `features` import `shared`; `claims` may use the session hooks of `auth`, never the reverse. Only `api.ts` files call the server.
- Frontend tests live in `frontend/test/`, mirroring `src/`, and are type-checked by the build.
- Screens look the same, apart from field errors and page controls.
- Code comments only where really needed, one short line.
- Settings come from the root `.env` through `docker-compose.yml`. No per-service env files. Tests run without any `.env`.
- The repository is public: keep personal context out of files and commit messages.
- One commit per task. No push, pull request or merge without the owner's explicit approval.
- Node 26.

## Review stages

| Stage | Tasks | State after it |
|---|---|---|
| A | 1 | Same behaviour, new folders |
| B | 2, 3, 4 | Cookie sessions end to end (the app is broken between these tasks, not after) |
| C | 5 | Server data in TanStack Query, separate role pages |
| D | 6 | Pagination and stats |
| E | 7, 8 | Forms and documentation |

Stop for the owner's review after each stage.

## Review Focus

1. The logout request fails: the user stays signed in and sees an error, not a false sign-out (Task 4).
2. Another tab signs in with a different role: on focus, this tab shows the new user and none of the old data (Tasks 4, 5).
3. An adjuster's session expires on `/claims`: they land on `/staff/login`, not `/login` (Task 4).
4. `/auth/me` cannot be reached: a retry message, not the login page (Task 4).
5. A status change empties the current page: the previous page is shown (Task 6).

## File structure after the plan

```
frontend/src/
  main.tsx, index.css, App.css
  app/       App.tsx, providers.tsx, RequireRole.tsx, ClaimsRoute.tsx
  shared/    config.ts, api/http.ts, api/queryClient.ts, ui/FormField.tsx, ui/Pagination.tsx
  features/
    auth/    api.ts, useSession.ts, types.ts, schemas.ts, pages/{Login,StaffLogin,Register}Page.tsx, pages/AuthCard.tsx
    claims/  api.ts, queries.ts, schemas.ts, types.ts, status.ts, files.ts,
             components/, pages/{MyClaims,AllClaims,NewClaim}.tsx
frontend/test/  mirrors src/, plus helpers/
```

---

### Task 1: Feature folders and `test/` folder

No behaviour change.

**Files:**
- Move with `git mv`, from `frontend/src/`:

| From | To |
|---|---|
| `App.tsx` | `app/App.tsx` |
| `config.ts` | `shared/config.ts` |
| `api/http.ts` | `shared/api/http.ts` |
| `components/FormField.tsx` | `shared/ui/FormField.tsx` |
| `api/auth.api.ts` | `features/auth/api.ts` |
| `context.ts`, `auth/token.ts` | `features/auth/` |
| `pages/AuthenticationCard.tsx` | `features/auth/pages/AuthenticationCard.tsx` |
| `api/claims.api.ts` | `features/claims/api.ts` |
| `api/useClaimsApi.ts` | `features/claims/useClaimsApi.ts` |
| `types.ts` | `features/claims/types.ts` |
| `utils/claimStatus.ts` | `features/claims/status.ts` |
| `utils/files.ts` | `features/claims/files.ts` |
| the other `components/*.tsx` | `features/claims/components/` |
| `pages/Claims.tsx`, `pages/NewClaim.tsx` | `features/claims/pages/` |

- Move tests: `http.test.ts` → `test/shared/api/http.test.ts`, `claims.api.test.ts` → `test/features/claims/api.test.ts`, `token.test.ts` → `test/features/auth/token.test.ts`, `claimStatus.test.ts` → `test/features/claims/status.test.ts`, `files.test.ts` → `test/features/claims/files.test.ts`
- Modify: `frontend/tsconfig.app.json` (`"include": ["src", "test"]`), imports in every moved file and `main.tsx`

- [ ] **Step 1:** Run `npm test` in `frontend` and note the number of passing tests.
- [ ] **Step 2:** Move the files and fix the imports.
- [ ] **Step 3:** Run `npm test; npm run lint; npm run build`. Expected: all pass, same test count.
- [ ] **Step 4:** Commit `refactor(frontend): feature folders and a separate test folder`.

---

### Task 2: `user-service` cookie sessions

**Files:**
- Create: `user-service/lib/session.js`, `user-service/test/session.test.js`
- Modify: `user-service/lib/tokens.js`, `controllers/auth.controller.js`, `routes/auth.route.js`, `test/customers.test.js`, `test/staff.test.js`, `docker-compose.yml`

**Interfaces produced:**
- `lib/session.js`: `SESSION_COOKIE = 'access_token'`, `sessionCookieOptions(maxAgeSeconds?)` returning Express cookie options.
- `lib/tokens.js`: `verifyToken(token): Promise<payload>`, RS256, issuer, audience, non-empty `sub`; throws otherwise. Uses the service's own public key.
- `POST /auth/login`, `POST /auth/staff/login` → 200 `{id, email, role}` plus `Set-Cookie`.
- `GET /auth/me` (Bearer) → 200 `{id, email, role}`, or 401 `{error: 'No token'}` / `{error: 'Invalid token'}`.
- `POST /auth/logout` → 204 and an expired cookie.

- [ ] **Step 1: Write failing tests.** In the existing login tests, read the token from the cookie instead of `res.body.token`:

```js
const tokenFrom = (res) => res.headers['set-cookie'][0].match(/^access_token=([^;]+)/)[1];
```

In `session.test.js` (names and assertions):

```js
it('customer login sets a locked-down cookie and returns no token', ...)
  // cookie contains HttpOnly, SameSite=Strict, Path=/, Secure, Max-Age=86400, no Domain
  // res.body equals {id: 'id-1', email: 'a@x.com', role: 'claimant'}
it('staff login cookie lasts 4 hours', ...)            // Max-Age=14400
it('COOKIE_SECURE=false drops Secure', ...)
it('me returns the user for a valid bearer token', ...) // no pool.query call
it('me returns 401 for no token, a garbage token and an expired token', ...)
it('logout returns 204 and expires the cookie, with or without a session', ...)
it('a failed login sets no cookie', ...)
```

- [ ] **Step 2:** `npm test` in `user-service`. Expected: the new assertions fail.
- [ ] **Step 3:** Implement with `res.cookie` / `res.clearCookie` (no new dependency). Read `COOKIE_SECURE` at call time. Add `COOKIE_SECURE: ${COOKIE_SECURE:-true}` to the `user-service` environment in compose.
- [ ] **Step 4:** `npm test`. Expected: all pass.
- [ ] **Step 5:** Commit `feat(user-service): cookie sessions, me and logout`.

---

### Task 3: Gateway reads the cookie and checks `Origin`

**Files:**
- Modify: `gateway/src/app.js`, `gateway/src/authenticate.js`, `gateway/package.json` (add `cookie-parser`), `gateway/test/helpers.js`, `gateway/test/gateway.test.js`, `gateway/test/rateLimits.test.js`

**Interfaces:**
- Consumes: cookie `access_token`.
- Produces: services receive `Authorization: Bearer <token>` and never a `Cookie` header. `POST /auth/logout` is public.

Pipeline order: request id → helmet → CORS (`credentials: true`) → health → 404 → **take the token from the cookie and delete the client's `authorization` and `cookie` headers** → **Origin check** → login/register limits → token check → `/claims` limits → proxy. The Origin check comes before the limiters so another site cannot use up a user's login quota.

- [ ] **Step 1: Update tests.** Replace `bearer()` with:

```js
export const session = (token) => ({Cookie: `access_token=${token}`});
export const fromApp = {Origin: ALLOWED_ORIGIN};
```

Add `fromApp` to every `POST` in both test files, add `/auth/logout` to the public routes, and remove it from the 401 list. New tests:

```js
it('forwards the cookie token as a Bearer header and drops the Cookie header', ...)
it('returns 401 for a token sent only in an Authorization header', ...)   // no upstream call
it('a client Authorization header never reaches a service, also on public routes', ...)
it('returns 403 for POST and PATCH with a missing or foreign Origin', ...) // login and register too; no upstream call
it('does not require an Origin for GET', ...)
it('allows credentials for the frontend origin only', ...)                // access-control-allow-credentials: true
it('a rejected Origin does not consume the login limit', ...)             // in rateLimits.test.js
it('passes Set-Cookie from user-service to the client', ...)
```

The 403 body is `{error: 'Request origin not allowed'}`.

- [ ] **Step 2:** `npm test` in `gateway`. Expected: FAIL.
- [ ] **Step 3:** Implement. `npm install cookie-parser`.
- [ ] **Step 4:** `npm test`. Expected: all pass.
- [ ] **Step 5:** Commit `feat(gateway): cookie authentication and Origin check`.

---

### Task 4: Frontend session without a token

**Files:**
- Create: `shared/api/queryClient.ts`, `features/auth/useSession.ts`, `features/auth/types.ts`, `app/providers.tsx`, `app/RequireRole.tsx`, `test/helpers/renderApp.tsx`, `test/app/session.test.tsx`
- Modify: `shared/api/http.ts`, `features/auth/api.ts`, `features/claims/api.ts`, the pages, `app/App.tsx`, `main.tsx`, `vite.config.ts`, `package.json`, the existing `http` and `claims` API tests
- Delete: `features/auth/context.ts`, `features/auth/token.ts`, `features/claims/useClaimsApi.ts`, `test/features/auth/token.test.ts`

**Interfaces produced:**

```ts
// features/auth/types.ts
export type Role = 'claimant' | 'adjuster';
export interface User { id: string; email: string; role: Role }

// features/auth/api.ts
login(email, password): Promise<User>;  staffLogin(email, password): Promise<User>;
getMe(): Promise<User | null>;          // null on 401, throws otherwise
logout(): Promise<void>;                register(email, password)

// features/auth/useSession.ts
export const SESSION_KEY = ['session'] as const;
useSession();                 // useQuery result, data: User | null
useLogin();                   // mutation {email, password, kind: 'customer' | 'staff'}
useLogout();                  // mutation
loginPathFor(role: Role | null): string;

// app/RequireRole.tsx
<RequireRole role?: Role>{children}</RequireRole>

// features/claims/api.ts: same names as before, without any token parameter

// test/helpers/renderApp.tsx
type Handler = (config: InternalAxiosRequestConfig) => {status: number; data?: unknown};
renderApp(path: string, handlers: Record<string /* "GET /auth/me" */, Handler>)
  // sets http.defaults.adapter, renders providers + App in a MemoryRouter with a fresh QueryClient,
  // returns {requests} (every config seen); an unlisted request fails the test
```

Rules:
- `http` uses `withCredentials: true`. The 401 handler runs for every 401 except from `/auth/login`, `/auth/staff/login` and `/auth/me`.
- Session query: `refetchOnWindowFocus: 'always'`. Queries are not retried on 4xx; mutations are never retried (set in `queryClient.ts`).
- Sign-in and sign-out remove every other query and set the session data.
- On expiry and logout, navigate to `loginPathFor(previousRole)` and leave no cached user.
- `RequireRole`: loading → `Loading…`; error → message with a `Retry` button; signed out → the login page for the last known role, else for `role`; wrong role → `/claims`.
- Routes as in spec section 5; unknown paths go to `/claims`.

- [ ] **Step 1:** `npm install @tanstack/react-query` and `npm install -D jsdom @testing-library/react @testing-library/dom @testing-library/user-event`. In `vite.config.ts` add `test: {environment: 'jsdom', include: ['test/**/*.test.{ts,tsx}']}`.
- [ ] **Step 2: Write failing tests** in `test/app/session.test.tsx`:

```ts
it('a signed-in user who reloads /claims stays there')
it('a signed-out visit to /claims lands on /login without requesting claims')
it('signing in opens the claims page and no request has an Authorization header')
it('a wrong password shows the server message and stays on the form')
it('an adjuster visiting /claims/new is sent to /claims')
it('an unknown path goes to /claims')
it('adjuster logout lands on /staff/login')
it('a failed logout keeps the user signed in and shows an error')
it('a 401 on /claims for an adjuster lands on /staff/login')
it('an unreachable /auth/me shows Retry, not the login page, and Retry recovers')
it('refocusing after another user signed in shows the new user')
```

Update the API tests: calls take no token and send no headers.

- [ ] **Step 3:** `npm test`. Expected: FAIL.
- [ ] **Step 4:** Implement and delete the old files. Pages call `features/claims/api.ts` directly for now.
- [ ] **Step 5:** `npm test; npm run lint; npm run build`. Expected: all pass. Then `docker compose up --build -d`; sign in as customer and adjuster, refresh, sign out.
- [ ] **Step 6:** Commit `feat(frontend): cookie session, route guards, no token in the app`.

---

### Task 5: TanStack Query for claims, separate role pages

**Files:**
- Create: `features/claims/queries.ts`, `components/ClaimsTable.tsx`, `pages/MyClaims.tsx`, `pages/AllClaims.tsx`, `app/ClaimsRoute.tsx`, `test/features/claims/pages.test.tsx`
- Modify: `pages/NewClaim.tsx`, `app/App.tsx`
- Delete: `pages/Claims.tsx`

**Interfaces produced:**

```ts
claimKeys.list(userId, filters)          // ['claims', userId, 'list', filters]
useClaims(filters: ClaimFilters)
useUpdateStatus()                        // {id, status}; invalidates ['claims'] on success and on error
useCreateClaim()                         // {claim, file: File | null}: upload URL → S3 PUT → create
useDocumentUrl()                         // mutation(id) => url
useDescriptionHints(input)               // 800 ms debounce, 50 characters, refetchOnWindowFocus: false
ClaimsTable({claims, renderAction?: (claim: Claim) => ReactNode})
```

The header (brand, email, sign out) and the document-opening logic are shared by both pages; keep each in one component or hook.

- [ ] **Step 1: Write failing tests:**

```ts
it('MyClaims shows the new-claim button and no filters or action column')
it('AllClaims sends the chosen filters as query parameters')
it('changing a status refreshes the list')
it('a 409 on status change shows the message and reloads the list')
it('submitting a claim with a file uploads it, then creates the claim with the key')
it('a failed upload shows an error and creates no claim')
it('typing a description sends one hints request, after the pause')
it('switching users shows no claims cached for the previous one')
```

- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test; npm run lint; npm run build`. Expected: all pass.
- [ ] **Step 5:** Commit `refactor(frontend): claims server state in TanStack Query, one page per role`.

---

### Task 6: Pagination and stats

Backend and frontend together, because the response shape changes.

**Files:**
- Modify: `claims-service/validation/claims.schemas.js`, `controllers/claims.controller.js`, `routes/claims.route.js`, `models/Claim.js`, `test/claims.test.js`; frontend `features/claims/{api,queries,types}.ts`, both list pages, `pages.test.tsx`
- Create: `frontend/src/shared/ui/Pagination.tsx`

**Interfaces produced:**

```ts
GET /claims?status&riskLevel&page&pageSize  → {items: Claim[], total, page, pageSize}
   // page 1..10000 (default 1), pageSize 1..100 (default 20), sort {createdAt: -1, _id: -1}
GET /claims/stats                           → {total, approved, pending}   // declared before /:id

getClaims(filters, page): Promise<{items, total, page, pageSize}>
getClaimStats(): Promise<{total, approved, pending}>
useClaimStats()                              // key ['claims', userId, 'stats']
Pagination({page, pageCount, onPageChange})  // "Previous", "Page X of Y", "Next"
```

Index: add `{createdAt: -1}`. `limit` is removed.

- [ ] **Step 1: Write failing backend tests**, replacing the `limit` tests and reading `res.body.items` in the list tests:

```js
it('defaults to page 1 with 20 items and reports the total')   // seed 25
it('returns the rest on page 2 and nothing past the end')
it('total counts only what the filters and the caller allow')
it.each([['page','0'],['page','10001'],['pageSize','0'],['pageSize','101'],['page','abc']])('rejects %s=%s with 400')
it('stats counts all claims for an adjuster and only their own for a claimant')
it('stats needs a known role')                                  // 403
```

- [ ] **Step 2:** `npm test` in `claims-service`. Expected: FAIL.
- [ ] **Step 3:** Implement the backend. Run the tests: all pass.
- [ ] **Step 4: Write failing frontend tests:**

```ts
it('Next requests page 2 and Previous is disabled on page 1')
it('changing a filter returns to page 1')
it('the cards show the stats, not the number of loaded rows')
it('a status change that empties the last page shows the previous page')
```

- [ ] **Step 5:** Implement. `npm test; npm run lint; npm run build` in `frontend`. Expected: all pass.
- [ ] **Step 6:** Commit `feat: paginated claims list and claim stats`.

---

### Task 7: Forms with React Hook Form and Zod

**Files:**
- Create: `features/auth/schemas.ts`, `features/claims/schemas.ts`, `features/auth/pages/{AuthCard,LoginPage,StaffLoginPage,RegisterPage}.tsx`, `test/features/auth/forms.test.tsx`, `test/features/claims/newClaim.test.tsx`
- Modify: `shared/ui/FormField.tsx`, `pages/NewClaim.tsx`, `features/claims/types.ts`, `app/App.tsx`
- Delete: `features/auth/pages/AuthenticationCard.tsx`

**Interfaces produced:**

```ts
// FormField: {label, type, error?} plus native input/textarea props (ref included), so register() spreads onto it
loginSchema, registerSchema, claimSchema
type NewClaimValues = z.infer<typeof claimSchema>
  // {claimantName, policyNumber, claimType, incidentDate: 'YYYY-MM-DD', description}
type NewClaimRequest = NewClaimValues & {documentKey?: string}
interface Claim { /* response: _id required, incidentDate: string */ }
```

Rules (messages match the server's): email trimmed and valid (`Invalid email address`); login password required; register password at least 8 characters (`Password must be at least 8 characters`) and at most 72 bytes; claimant name 1–200, policy number 1–100, description 1–5000, all trimmed; incident date required. Forms use `noValidate`. Server errors still show in the form-level `role='alert'`. The file stays outside the schema, with `FileInput`'s existing check. New claim values have no `_id`, `userId` or `status`.

- [ ] **Step 1:** `npm install react-hook-form zod @hookform/resolvers`.
- [ ] **Step 2: Write failing tests:**

```ts
it('invalid fields show messages and send no request')           // each form
it('register rejects a 7-character and a 73-byte password')
it('login accepts a short password and lets the server decide')
it('a description of 5001 characters is rejected')
it('the new claim request holds only the form fields and documentKey')
it('the submit button is disabled while the claim is being sent')
```

- [ ] **Step 3:** `npm test`. Expected: FAIL. Implement.
- [ ] **Step 4:** `npm test; npm run lint; npm run build`. Expected: all pass.
- [ ] **Step 5:** Commit `feat(frontend): validated forms with React Hook Form and Zod`.

---

### Task 8: Documentation and final check

**Files:**
- Modify: `README.md`, `docs/gateway-walkthrough.md`

- [ ] **Step 1:** README: add `COOKIE_SECURE` to the optional settings, and to Known limitations: a copied token is valid until it expires (planned: short access token plus refresh token); one session per browser; Safari cannot sign in over plain HTTP with `Secure` on; testing by hand needs a cookie jar and an `Origin` header.
- [ ] **Step 2:** Walkthrough: update the request flow (cookie, header replacement, Origin check, public logout) to match Task 3.
- [ ] **Step 3:** Run `npm test` in all four projects, `npm run lint; npm run build` in `frontend`, and `docker compose up --build -d`. Expected: all pass, all services healthy.
- [ ] **Step 4:** Walk through spec section 8, items 1–10, and record the result of each.
- [ ] **Step 5:** Commit `docs: cookie sessions, pagination and known limitations`.
