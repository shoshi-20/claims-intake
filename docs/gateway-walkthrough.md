# Gateway walkthrough

The gateway (`gateway/`) is a small Express service and the only backend address the browser knows. It checks who is calling, limits how often, and forwards the request to the service that owns it. It holds no data and makes no business decisions. The whole pipeline is in `gateway/src/app.js`.

## Request flow

Every request passes these steps in order. A step that answers stops the request there.

1. **Request id.** The gateway keeps a well-formed `X-Request-Id` from the caller or creates a UUID. It sends the id to the service and returns it on the response. The services do not log it yet; structured logging that uses the id to follow a request across services is planned for a later phase.
2. **Security headers and CORS.** `helmet` adds headers such as `X-Content-Type-Options: nosniff`. CORS allows only the frontend origin (`CORS_ORIGIN`), with credentials. Preflight `OPTIONS` requests are answered here.
3. **`GET /health`** is answered by the gateway itself.
4. **Unknown paths get 404.** Only `/auth/*` (user-service) and `/claims/*` (claims-service) are routed. Anything else, including user-service's `/.well-known/jwks.json`, is 404.
5. **Session token.** The token is read from the `access_token` cookie. The caller's own `Authorization` and `Cookie` headers are deleted.
6. **Origin check (CSRF).** Anything but `GET`, `HEAD` and `OPTIONS` needs an `Origin` equal to `CORS_ORIGIN`, otherwise `403`. It runs before the limits, so another site cannot use up a user's quota.
7. **Per-IP limits** on login and register (see below).
8. **Token check.** Every request needs a valid token except `POST /auth/register`, `POST /auth/login`, `POST /auth/staff/login` and `POST /auth/logout`. These are matched exactly, so any variation falls back to needing a token. A verified token is forwarded as `Authorization: Bearer`.
9. **Per-user limits** on `/claims`.
10. **Proxy.** The request is streamed to the service: path, query, body and the remaining headers. Services never see cookies. The gateway never parses bodies. A service that is down gives `502 {"error": "Service unavailable"}`.

## Sessions

`user-service` puts the token in an `HttpOnly`, `SameSite=Strict` cookie, so frontend code cannot read it. `GET /auth/me` tells the frontend who is signed in, and `POST /auth/logout` clears the cookie.

## Token verification

- `user-service` is the only service that signs tokens. It holds an RSA private key and signs with RS256. It publishes the matching public key as a JWKS (JSON Web Key Set) at `/.well-known/jwks.json`, on the internal network only.
- The gateway and claims-service fetch that key set with `jose`'s `createRemoteJWKSet`. They cache it and fetch it again when a token names a key id (`kid`) they have not seen, which is what makes key rotation possible.
- A token is accepted only if:
  - it is signed with RS256. Pinning the algorithm blocks tokens signed with `HS256` or `none`.
  - the signature matches the public key.
  - `iss` and `aud` are the expected values and `exp` has not passed.
  - it names a user (`sub`).
- A bad token gets `401`. If the key set cannot be fetched, the answer is `503 Authentication service unavailable`, not 401. The token may be fine; the key server is the problem.
- claims-service verifies the same token again with the same rules. It never trusts the gateway: if someone reaches it directly, it still refuses a bad token. The services share no code, so this small piece is copied on purpose.

## How rate limits are keyed

| Rule | Applies to | Keyed by | Limit |
|---|---|---|---|
| login | `POST /auth/login` and `POST /auth/staff/login`, one shared counter | client IP | 10 per 15 minutes |
| register | `POST /auth/register` | client IP | 5 per hour |
| check-description | `POST /claims/check-description` | user id from the token | 30 per minute |
| claims | every other `/claims` route | user id from the token | 100 per minute |

- Login and register happen before anyone is signed in, so the only key available is the IP address. The two login forms share one counter, so switching forms does not double the guesses.
- `/claims` limits run after the token check. A request with a bad token is refused before it uses up anyone's quota. Counting per user means people behind one office IP do not block each other.
- check-description has its own, tighter limit because every call costs an OpenAI request.
- Over the limit, the answer is `429 {"error": "Too many requests, please try again later"}`. Every limited response carries `RateLimit-*` headers showing the limit and what is left.
- Counters live in the gateway's memory. That is fine for one instance. Several instances would need a shared store such as Redis.
- The gateway does not set Express's `trust proxy` because nothing sits in front of it in compose. Behind a load balancer it must be set to the right number of hops. Otherwise every client looks like the balancer's IP, or a forged `X-Forwarded-For` header could dodge the per-IP limits.

## Why the gateway holds no business logic

The gateway answers one question: *who is calling?* Whether that caller may do something is answered in claims-service, next to the data:
- who may create, list or open which claim
- which roles exist
- which status changes are legal

This split has three benefits:
- **One place for each rule.** A rule cannot drift between the gateway and the service.
- **Safety in depth.** A service reached directly is still safe, because it checks the token and the rules itself.
- **A replaceable gateway.** Its job is routing, authentication and limits, which products such as Kong, Traefik or a cloud API gateway do in production. Swapping it for one of them would not move any business rule.
