# Phase 1 addendum: frontend architecture and cookie sessions

Status: draft, awaiting approval
Date: 2026-12-28
Amends: `2026-12-23-phase1-foundation-design.md`

## 1. Intent and why

The frontend works, but its structure will get worse as features are added:

1. The token is held in a React Context that the app maintains itself.
2. Every API call receives the token and builds the same header, through duplicated code.
3. Folders are split by file kind and are getting untidy.

This change fixes all three before the later phases build on the frontend. It is part of phase 1.

## 2. Goals and non-goals

**Goals**
- No token in frontend JavaScript, and no auth Context written by the app.
- No API function takes or sends a token.
- A feature-based folder structure with clear dependency rules.
- A refresh keeps the user signed in.
- Forms built with React Hook Form and Zod.
- A paginated claims list, and summary cards that count all visible claims.

**Non-goals**
- Refresh tokens or token revocation (planned later, see section 9).
- Visual changes. Screens look the same, apart from field error messages and page controls.
- ESLint rules that enforce the folder boundaries.
- Changes to the status workflow, the AI features or uploads.

## 3. Approaches

**Where the token lives**

| Approach | Trade-off |
|---|---|
| **A. `HttpOnly` cookie (chosen)** | Removes the token from JavaScript and survives a refresh. Needs changes in `user-service` and the gateway, and CSRF protection. |
| B. Memory, outside React, with an axios interceptor | Frontend only. A refresh still signs the user out, and the app still manages the token. |
| `localStorage` | Survives a refresh, but any XSS can read the token. Dropped. |

A was chosen because it removes the first two problems instead of moving the token.

**How the browser reaches the gateway:** directly, as today, with CORS credentials. Forwarding `/api` through nginx was considered; it would make all users share one IP for the login rate limit unless proxy trust were also configured.

## 4. Session

### 4.1 Cookie
- Name `access_token`, `HttpOnly`, `SameSite=Strict`, `Path=/`, host only.
- `Max-Age` matches the token: 1 day for customers, 4 hours for staff.
- `Secure` is on by default. `COOKIE_SECURE=false` turns it off; compose passes it to `user-service` with the default `true`. Chrome and Firefox accept `Secure` cookies on `http://localhost`; Safari does not.

### 4.2 `user-service`
| Endpoint | Behaviour |
|---|---|
| `POST /auth/login`, `POST /auth/staff/login` | Sets the cookie. Returns `{id, email, role}`. The token is no longer in the body. |
| `GET /auth/me` | Verifies the bearer token with its own public key, with the same rules as the other verifiers. Returns `{id, email, role}` or 401. |
| `POST /auth/logout` | Clears the cookie. Returns 204, with or without a session. |

`/auth/me` answers from the token and does not query the database.

### 4.3 Gateway
- Reads the token from the cookie only. An `Authorization` header sent by the client is discarded.
- After verifying, sets `Authorization: Bearer <token>` on the forwarded request.
- Removes the `Cookie` header before forwarding, so services never see cookies.
- Public routes: register, both logins and logout.
- CSRF: any method other than `GET`, `HEAD` and `OPTIONS` must carry an `Origin` equal to `CORS_ORIGIN`, otherwise 403. This includes login and register.
- CORS allows credentials.
- Rate limits are unchanged.

`claims-service` authentication is unchanged.

### 4.4 Frontend
- The axios instance sends cookies (`withCredentials`).
- `useSession` is a TanStack Query query on `/auth/me`. A 401 means signed out.
- While it loads, protected routes show a loading state. If it fails for another reason, they show an error with a retry button, not the login page.
- A 401 on any other request ends the session and goes to the login page for the user's previous role. A failed login shows its own error.
- Sign-in and sign-out clear the query cache, so one user never sees another's data.
- A browser holds one session. Signing in as staff replaces a customer session in all its tabs. Each sign-in and sign-out is announced on a `BroadcastChannel`, and the other windows re-check `/auth/me` at once, so nobody files a claim as the wrong user. Returning to a hidden tab re-checks too.

## 5. Frontend structure

```
frontend/
  src/
    main.tsx
    app/          App, routes, providers, route guards
    shared/
      api/        http client, error helpers, query client
      ui/         FormField
      config.ts
    features/
      auth/       api.ts, useSession.ts, schemas.ts, pages/
      claims/     api.ts, queries.ts, schemas.ts, types.ts,
                  status.ts, files.ts, components/, pages/
  test/           mirrors src/
```

**Rules**
- `app` imports from `features` and `shared`. `features` import from `shared`. `shared` imports from neither.
- `claims` may use the session hooks of `auth`. `auth` never imports from `claims`.
- Only `api.ts` files call the server. Pages get data from hooks.
- Code used by one feature stays in it.

**Tests** live in `frontend/test/`, mirroring `src/`, like the `test/` folders of the services. The existing tests move there, and they are still type-checked by the build.

**Deleted:** `context.ts`, `auth/token.ts` and its test, `api/useClaimsApi.ts`.

**Routes**

| Path | Access |
|---|---|
| `/login`, `/register`, `/staff/login` | Anyone |
| `/` | Goes to `/claims`, so a signed-in user skips the login form |
| `/claims` | Signed in. Shows `MyClaims` or `AllClaims` by role, sharing one table. |
| `/claims/new` | Claimant. An adjuster goes to `/claims`. |
| Anything else | Goes to `/claims` |

**Server data** is handled by TanStack Query: claims list, stats, status change, claim creation and description hints. Client errors (4xx) and mutations are not retried. Description hints keep the 800 ms debounce and 50-character minimum, and are not refetched on window focus, because they are rate limited and call the AI.

**Forms** use React Hook Form and Zod for login, staff login, register and new claim. Errors show under each field. Schemas mirror the server's limits (claimant name 200, policy number 100, description 5000). Login only requires both fields. The server still validates everything, and its messages are still shown.

## 6. Pagination and stats (`claims-service`)

**`GET /claims`**
- Query: `status`, `riskLevel` (adjusters only), `page` (default 1, max 10000), `pageSize` (default 20, max 100). `limit` is removed.
- Response: `{items, total, page, pageSize}`. `total` counts the claims that match the filters and that the caller may see.
- Sorted by `createdAt`, then `_id`, newest first. A page past the end has empty `items`.
- Both list indexes end in `{createdAt, _id}` to match the sort; the adjuster one has no `userId`.

**`GET /claims/stats`**
- Response: `{total, approved, pending}`, over all claims the caller may see. Filters do not apply.
- Declared before `/:id`.

**UI:** Previous and Next buttons with "page X of Y". Changing a filter returns to page 1. A status change refreshes the list and the stats; if the current page becomes empty, the previous one is shown.

## 7. Documentation

Update `README.md` and `docs/gateway-walkthrough.md` for cookie sessions, the new endpoints and the CSRF check.

## 8. Done when

1. Signing in sets an `HttpOnly` cookie, no response body contains a token, and a refresh keeps the user signed in.
2. After signing out, a protected page leads to the login page.
3. A request with only an `Authorization` header gets 401 at the gateway.
4. A `POST` or `PATCH` with a missing or foreign `Origin` gets 403.
5. No frontend code reads, stores or passes a token.
6. The list pages through more than 20 claims, and the cards show totals over all visible claims.
7. A claimant's list and stats never include another customer's claims.
8. Invalid form fields show a message and send no request.
9. The folder structure and rules in section 5 hold.
10. Tests, lint, build and `docker compose up` pass. New tests cover the cookie and CSRF behaviour, the new endpoints, login, the route guards and the status change.

## 9. Known limitations

- Signing out clears the cookie, but a copied token stays valid until it expires. Planned fix: a short access token with a refresh token stored in the database.
- A deactivated employee keeps access until the token expires (at most 4 hours).
- One session per browser.
- With `Secure` on, Safari cannot sign in over plain HTTP on localhost.
- Testing the API by hand needs a cookie jar and an `Origin` header.
- Page-number pagination can shift rows between pages when claims are added.

## 10. Left to the builder

Component and hook names, loading and error markup, library versions (current stable releases compatible with React 19), and the split into reviewable stages in the plan. Each stage must leave the system working.
