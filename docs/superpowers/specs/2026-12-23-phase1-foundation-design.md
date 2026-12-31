# Phase 1 — Foundation: API gateway, shared authentication, authorization, adjuster view

Status: draft v2, awaiting approval
Date: 2026-12-23

## 1. Intent and why

Claims Intake is a microservices reference project for insurance claims intake. An architecture review found two structural gaps: there is no API gateway, and authentication is not in a shared place. A review of the code found several authorization gaps on top of that.

Phase 1 turns the current three-part app into a sound microservices foundation that holds up when someone who knows microservices reads it, and that the later phases (events and notifications, hybrid risk assessment) can build on. It also adds the **adjuster (insurance employee) side** of the app, so the whole claim lifecycle can be demonstrated: a customer files a claim, an adjuster reviews it.

The gateway is **hand-built, not an off-the-shelf product**, so the project shows how a gateway works. Its code stays small and readable, with a short walkthrough of how it works (request flow, token verification, rate limiting) delivered alongside the code.

### Roadmap (phase 1 is the first of four)

1. **Foundation** (this document).
2. Event bus and notification service: claimant emails and a high-risk adjuster alert.
3. Hybrid risk assessment: a few rules plus the language model, with reasons stored.
4. Polish: architecture diagram and a "decisions and trade-offs" README section.

## 2. Current state (verified in code)

Backend:
- `frontend` calls `user-service` (:3001) and `claims-service` (:3002) directly. Both URLs are hardcoded in `src/api/*.ts`. `frontend/src/.env` uses non-`VITE_` names, so Vite never exposes it and it has no effect.
- Both backend services share one symmetric `JWT_SECRET` (HS256). Either one can forge tokens. The two services never communicate.
- Authorization gaps in claims-service:
  - `GET /claims` returns every user's claims.
  - `GET /claims/:id` has no ownership check.
  - `PATCH /claims/:id/status` is open to any logged-in user, with no transition rules.
  - `userId` is read from the request body, and the check is commented out.
- S3 object key equals the raw `fileName`, so uploads overwrite each other and no file type is checked. `documentKey` is accepted without checking it belongs to the caller. There is no way to open an uploaded document.
- `claimType` and `incidentDate` are interpolated into the AI system prompt, and enum validation only happens at `save()`, after the paid OpenAI call. `MODEL` is read at import time, before `dotenv` runs under ESM, so `OPENAI_MODEL` probably never applies.
- Login returns "User not found" or "Invalid password" (account enumeration). There is no email or password validation. A `console.log` of the decoded token and a stray `debugger` remain. CORS is open. There is no rate limiting, so `/check-description` can run up the OpenAI bill.
- There are no tests. CI skips tests when none exist, and frontend lint and build run as `continue-on-error`. There is no `docker-compose`.

Frontend:
- The token lives only in React state, so a page refresh logs the user out (left as is in this phase).
- A 401 from the server is not handled. The app redirects to login only when it has no token at all.
- Login and register failures show a generic `alert`, so validation and rate-limit messages would not be visible.
- The frontend status enum is `'In Review'` while the backend's is `'In review'`. It is harmless today because the frontend never sends a status.
- `App.tsx` reads `id` and `email` from the token payload. The `Claims` page is titled "All Claims", and its "Approved today" card actually counts all approved claims.
- The upload input accepts any file type.

## 3. Goals, non-goals, anti-goals

### Goals
- G1. One public entry point, a **hand-built API gateway**, in front of all services.
- G2. **Authentication is separated from the domain services.** `user-service` is the identity provider and signs tokens. The gateway and the other services only verify them.
- G3. **Tokens are asymmetric (RS256).** Only `user-service` can sign. Everything else holds only a public key.
- G4. **Two separate identity pools:** customers (claimants) and employees (adjusters), each with its own table and login endpoint.
- G5. **Authorization is enforced inside claims-service**, which owns the data: ownership, roles and legal status transitions.
- G6. Close the security and validation gaps listed in section 2.
- G7. **Adjuster view** in the frontend, in the existing visual theme, so the claim lifecycle can be demonstrated.
- G8. `docker compose up` starts the whole system. Only the gateway and frontend are reachable from outside the compose network.
- G9. Automated tests for the security behavior, and a CI pipeline that fails when they fail.
- G10. The gateway, the identity separation and the token flow are each documented briefly: what it does and why.

### Non-goals (deferred or out of scope)
- Refresh tokens, logout and token revocation, password reset, email verification, MFA, persisting the login across page refreshes.
- Event bus, notifications and adjuster alerts (phase 2). Hybrid risk logic (phase 3).
- Moving the AI call off the request path.
- Enforcing a maximum upload size (see Known limitations).
- An admin UI or endpoint for managing employee accounts. Attribute-based rules such as claim assignment or approval limits by amount.
- TLS termination, Kubernetes, an observability stack.
- Replacing `user-service` with a third-party identity provider, or splitting customers and employees into two services.

### Anti-goals (failure even if it technically works)
- The gateway holds business logic, a database, or user records.
- Services trusting identity headers set by the gateway instead of verifying the token themselves.
- Registration accepting a role from the request.
- Weakening a rule or a test to get a green build.
- A new visual style. The adjuster view must look like it belongs to the current app.
- Breaking the existing customer flows: register, log in, check description hints, submit a claim with a document, list claims.

## 4. Target architecture

```
Browser ──► Gateway :3000 ──┬─► user-service    /auth/*     (users DB: PostgreSQL)
            · verify JWT    │     · customers table, employees table
            · rate limit    │     · signs RS256 tokens
            · CORS, helmet  │     · GET /.well-known/jwks.json  (public key)
            · routing       └─► claims-service  /claims/*   (claims DB: MongoDB)
                                  · verifies token itself
                                  · ownership, roles, transitions
```

### 4.1 Gateway
- **Routes:** `/auth/*` goes to user-service and `/claims/*` goes to claims-service. The public routes, which need no token, are `POST /auth/register`, `POST /auth/login` and `POST /auth/staff/login`. Everything else requires a valid token. The JWKS endpoint is **not** exposed through the gateway.
- **Responsibilities:** authentication (token verification), rate limiting, CORS, security headers, request ids, routing. It makes **no role decisions** and holds no data, which keeps it thin.
- **Token handling:** it rejects missing, invalid, expired or wrongly signed tokens with 401 before they reach a service. It forwards the `Authorization` header unchanged. Each service verifies it again and reads identity from the token claims. No identity headers are used.

### 4.2 Identity (user-service)
Two identity pools in the same service and database:

| | `customers` | `employees` |
|---|---|---|
| Columns | id (UUID), email, password_hash, created_at | id (UUID), email, password_hash, role, active, created_at |
| Created by | public `POST /auth/register` | seed script only (`scripts/seed-adjuster`) |
| Login | `POST /auth/login` | `POST /auth/staff/login` |
| Token role | `claimant` | `adjuster` (the only employee role in this phase) |
| Token lifetime | 1 day | 4 hours |

- `POST /auth/login` looks only in `customers` and `POST /auth/staff/login` only in `employees`. An employee's credentials do not work on the customer endpoint, and the reverse. Inactive employees cannot log in.
- Registration only ever inserts into `customers`. It never reads a role from the request.
- Token claims, signed RS256 with a `kid` header: `sub` (user id), `id` (same value, kept so the current frontend works), `email`, `role`, `iss`, `aud`, `exp`.
- The existing `users` table becomes `customers`, and `db/init.sql` is updated.
- `user-service` serves its public key as JWKS. The gateway and claims-service fetch it, cache it and refresh it when a `kid` is unknown.

### 4.3 Authorization (claims-service)

| Endpoint | claimant | adjuster |
|---|---|---|
| `POST /claims` | yes, `userId` taken from the token | no (403) |
| `GET /claims` | own claims only | all claims, optional `status` and `riskLevel` filters |
| `GET /claims/:id` | own claim only (404 otherwise) | any claim |
| `PATCH /claims/:id/status` | no (403) | yes, along legal transitions only |
| `POST /claims/upload-url`, `POST /claims/check-description` | yes | no (403) |
| `GET /claims/:id/document-url` (new) | own claim only | any claim |

- Claimants never receive the AI assessment or `statusHistory`: their responses hold a fixed list of customer fields, and filtering by `riskLevel` returns 403.
- Legal transitions: `Pending → In review`, `In review → Approved`, `In review → Rejected`. Approved and Rejected are final. An illegal transition returns 409.
- Each status change appends an entry to `statusHistory` on the claim (`from`, `to`, adjuster id, timestamp). It gives a basic audit trail and will feed phase 2 events.
- `GET /claims/:id/document-url` returns a short-lived (5 minutes) presigned S3 GET URL so the owner and adjusters can open the uploaded document.

### 4.4 Network
In compose, only the gateway and the frontend publish ports. Services and both databases sit on an internal network. The system runs only through docker compose, with a single `.env` file in the repository root as the one place for settings; the test suites run without Docker.

## 5. Approaches considered

### 5.1 Where authentication lives (decided)
1. Gateway-only validation, with services trusting `X-User-*` headers. The simplest option, but it's only safe if services are unreachable except through the gateway.
2. **Gateway validates and each service verifies the token with a public key (chosen).** Defense in depth. It costs some extra setup.
3. An off-the-shelf identity provider such as Keycloak, Okta or Entra ID. Realistic for production, but it hides what this project is meant to show.

### 5.2 Gateway technology (decided: hand-built)
A small Express service with `http-proxy-middleware`, `express-rate-limit` and `helmet`. It stays in the current stack and shows what a gateway does. In production the same role is usually played by Kong or Traefik, which the README should mention.

### 5.3 Key distribution (my call)
- Remote JWKS endpoint with caching: the standard approach, and it supports rotation.
- Public key as a mounted file: simpler, but it hides how rotation works.

JWKS is the choice, using the `jose` library, which both signs RS256 tokens and handles a remote key set with caching. Once the key set is cached, services keep verifying even if `user-service` is briefly down. In compose, services start only after `user-service` reports healthy.

### 5.4 Customers and employees (decided)
1. **One `users` table with a `role` column.** The simplest, and common in small applications. Its risks are specific: a registration bug can grant a role, customers and employees get the same security policy, and offboarding an employee is awkward.
2. **Two tables in the same service, with separate login endpoints (chosen).** It keeps the main benefits of separation: employees cannot self-register, staff login gets its own limits and token lifetime, and there is an `active` flag for offboarding. It also gives phase 2 a ready list of adjusters to alert. It costs a second table, a second endpoint and a staff login page.
3. **Two services or two identity providers**, one for customers and one for the workforce, which is what a large insurer does. Realistic, but too heavy here. It is the answer to "how would this scale?".

## 6. Decisions

### 6.1 Agreed decisions
- The gateway is hand-built. The token scheme is RS256 with public-key verification in every service.
- `user-service` stays and is the only issuer of tokens. The gateway never holds users or credentials.
- Customers and employees live in separate tables with separate login endpoints (5.4).
- The adjuster view is part of phase 1.
- The new service work (events, notifications, hybrid risk) comes in later phases, as agreed.

### 6.2 My calls (please review these)
- **Libraries:** `jose` for signing and verification (replacing `jsonwebtoken`), `zod` for input validation, `express-rate-limit` and `helmet` at the gateway.
- **Role name:** `adjuster` (the insurance term), not `staff`. Employee accounts are created by `scripts/seed-adjuster` with an email and a password.
- **Ownership:** reading another customer's claim returns **404**, not 403, so existence isn't revealed. Any `userId` in the request body is ignored.
- **List endpoint:** keeps returning an array so the frontend is unaffected. It sorts newest first, defaults to 50 and allows `limit` up to 100. It has an index on `{userId, createdAt}`.
- **S3 uploads:** key becomes `claims/{userId}/{uuid}-{sanitizedFileName}`. Allowed types are PDF, JPEG and PNG. `createClaim` rejects any `documentKey` that does not start with the caller's own prefix.
- **Auth hardening:** one generic message, "Invalid email or password". Email format is validated and passwords need at least 8 characters. A dummy bcrypt comparison runs when the account doesn't exist, so response timing matches.
- **AI input:** validate `claimType` and `incidentDate` and cap `description` length **before** any AI call. User-supplied values move out of the system prompt into the user message. Read `OPENAI_MODEL` lazily at call time so `dotenv` ordering no longer matters.
- **Request tracing:** the gateway adds an `X-Request-Id` header and forwards it to the services. Logging it in the services is left for a later phase, with a standard structured-logging setup instead of ad-hoc console output.
- **Cleanup:** remove the token `console.log` and the `debugger` statement, and restrict CORS to the frontend origin at the gateway.
- **Scope addition to flag:** the document-url endpoint and `statusHistory` are small additions beyond the original list. An adjuster who cannot open the document makes the view weak, and `statusHistory` is a cheap audit trail. Both can be dropped if time gets tight.

### 6.3 Builder settings (my recommended defaults)

**Tests**
- Use **Vitest** instead of Jest. The services are ES modules, and Vitest runs them without extra flags. `supertest` works with it unchanged.
- claims-service: `mongodb-memory-server`, so ownership and filtering are tested against real query behavior.
- user-service: mock the database pool. The logic is two queries per endpoint.
- gateway: test against small stub HTTP servers standing in for the services, with a key pair generated inside the test.
- The AI service and S3 are always mocked. Tests never call OpenAI or AWS, so they are free and need no secrets in CI.

**Docker**
- Base image `node:26-slim` (matches CI's Node 26 and avoids native-module trouble with `bcrypt`). Node 26 is the active LTS line, supported until April 2029. Node 20 reached end of life in April 2026; Node 22 and 24 are in maintenance until April 2027 and April 2028.
- Containers run as the non-root `node` user, and install with `npm ci --omit=dev`.
- Compose healthchecks make services wait for their databases and for `user-service`. This matters because claims-service exits when Mongo is not reachable.
- The frontend is built and served as static files by nginx in compose. `VITE_API_URL` is set at build time. `npm run dev` stays available for development.
- `.env.example` files are committed. Real `.env` files stay ignored.

**Rate limits and errors**
- `POST /auth/login` and `POST /auth/staff/login`: 10 per 15 minutes per IP.
- `POST /auth/register`: 5 per hour per IP.
- `POST /claims/check-description`: 30 per minute per user (the UI waits 800 ms after typing, so normal use stays well below this).
- All other `/claims` routes: 100 per minute per user.
- Description length: at most 5,000 characters.
- Errors keep the current `{error: "message"}` shape so the frontend needs no rewrite. Rate-limited requests return 429 with a clear message.

**CI**
- `npm test` runs for all three services and is required. The "skip if no tests" logic is removed.
- Frontend lint and build become blocking. Lint errors that exist today get fixed as part of this phase.
- A job runs `docker compose config` and `docker compose build` (build only, no push).

### 6.4 Left to the builder
Exact file and folder names inside each service, test case wording, and minor choices that do not change behavior.

## 7. Frontend changes

All new UI reuses the existing classes and CSS in `App.css` and `index.css` (`auth-card`, `btn`, `form-select`, `badge`, `claims-table`). No new theme or component library. Any new CSS follows the existing conventions.

**Shared changes (customers and adjusters)**
- `VITE_API_URL` pointing at the gateway replaces the two hardcoded URLs. The broken `.env` is replaced.
- One axios interceptor: on a 401, clear the token and go to the login page.
- Login and register show inline error messages (validation, wrong credentials, rate limited) instead of a generic `alert`.
- The file input accepts only PDF, JPEG and PNG and says so.
- Status enum values match the backend (`'In review'`).
- `AuthContext` and `getUserFromToken` also read `role`. This is used only to decide what to show. The server enforces everything.
- The document column shows a **View** link that opens the presigned URL, instead of the raw key.

**Adjuster view**
- `/staff/login`: the same card as the customer login, titled "Staff sign in", with no register link. The customer login page gets a small "Staff sign in" link.
- The `Claims` page becomes role-aware:
  - Adjusters see the title "All Claims" and every claim, with the same columns as today.
  - A status filter and an AI-risk filter (`form-select`) sit above the table for adjusters.
  - An **Action** column holds a button for each legal next status of that claim. Approve and Reject ask for confirmation first, because they are final. Final claims show no action.
  - The `+ New claim` button is hidden for adjusters, and `/claims/new` redirects them to `/claims`.
  - The AI risk badge and expandable assessment panel are shown to adjusters only.
  - Customers see their own claims, titled "My Claims", without the AI risk column.
- The stat cards stay. "Approved today" is relabeled "Approved", because it counts all approved claims.

## 8. Done when

1. Registering and logging in work through the gateway. A customer submits a claim with a document and sees only their own claims.
2. A second customer cannot read the first customer's claim by id (404) and cannot change any status (403).
3. A token signed with HS256, signed with a different RS256 key, expired, or altered is rejected with 401 at the gateway **and** by claims-service when called directly.
4. In compose, claims-service and user-service are not reachable from the host. The gateway is the only backend entry point.
5. An employee cannot log in through the customer endpoint and a customer cannot log in through the staff endpoint. A request to register cannot create an employee or set a role.
6. An adjuster logs in on `/staff/login`, sees all claims, filters them, opens a document, and moves a claim through the allowed transitions. An illegal transition is rejected and each change is recorded in `statusHistory`.
7. Invalid `claimType`, an oversized description or a disallowed file type is rejected before any OpenAI or S3 call.
8. `docker compose up` brings up the working system on a clean machine, given the `.env` files.
9. CI runs tests for all three services and the frontend lint and build, plus the compose build. The pipeline fails when any of them fails.

## 9. Known limitations (accepted for this phase)
- The presigned PUT URL does not limit upload size. A presigned POST would, at the cost of changing the frontend upload code.
- Without refresh tokens or revocation, a stolen token stays valid until it expires. A deactivated or changed employee keeps access until their token expires (at most 4 hours).
- The compose setup uses plain HTTP. Passwords and tokens travel unencrypted, which is harmless on localhost but not on a real network. TLS termination (HTTPS) would be added in front of the gateway for any real deployment, for example with Caddy or a cloud load balancer.
- Uploads and AI assessment still need real AWS and OpenAI credentials, supplied through `.env`.
- A refresh logs the user out, because the token is only kept in memory.
