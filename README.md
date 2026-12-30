# Claims Intake

A microservices reference project for insurance claims intake. Customers file claims with an optional document and get AI hints while they write. Adjusters review every claim, see an AI risk assessment that customers never receive, and move claims through a fixed workflow. A hand-built API gateway sits in front of the services.

## Architecture

```
Browser ──► Gateway :3000 ──┬─► user-service    /auth/*     (users DB: PostgreSQL)
            · verify JWT    │     · customers table, employees table
            · rate limit    │     · signs RS256 tokens
            · CORS, helmet  │     · GET /.well-known/jwks.json  (public key)
            · routing       └─► claims-service  /claims/*   (claims DB: MongoDB)
                                  · verifies token itself
                                  · ownership, roles, transitions
```

| Part | What it does |
|---|---|
| `gateway` | The only backend address the browser uses. Verifies tokens, rate limits, applies CORS and security headers, routes to the services. Holds no data and makes no business decisions. See [docs/gateway-walkthrough.md](docs/gateway-walkthrough.md). |
| `user-service` | Customer registration and login, staff login, sessions (an `HttpOnly` cookie). The only service that signs tokens (RS256); publishes its public key as a JWKS. |
| `claims-service` | Claims, ownership and roles, the status workflow, AI assessment (OpenAI) and document upload/download links (S3). Verifies every token itself. |
| `frontend` | React + TypeScript app. Customers see their own claims; adjusters see all claims, filter them and change their status. |

Customers and employees are separate tables with separate login endpoints: an employee cannot register, and a customer cannot sign in as staff. Claim statuses move only `Pending → In review → Approved` or `Rejected`, and each change is recorded in the claim's `statusHistory`.

In production, the gateway's job (routing, token checks, rate limits) is usually done by a product such as Kong, Traefik or a cloud API gateway. It is hand-built here so every step is visible.

## Run everything with Docker

Requirements: Docker Desktop, and Node.js 26 to generate the signing key.

1. **Create `.env`** in the repository root. It is the only settings file: compose reads it and gives each container just the values it needs. It is never committed. It holds:
   - `POSTGRES_PASSWORD`: the local database password. Use letters and digits only, because it becomes part of a connection URL.
   - `JWT_PRIVATE_KEY`: the key user-service signs tokens with. Generate it with `node scripts/generate-keys.mjs`, which prints the whole `JWT_PRIVATE_KEY="..."` line.
   - `OPENAI_API_KEY`, and optionally `OPENAI_MODEL` (default `gpt-4o-mini`). Without a key, claims are still saved, just without AI assessment and hints.
   - `AWS_REGION`, `AWS_BUCKET_NAME`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` for document uploads.
   - Optional: `POSTGRES_USER`, `POSTGRES_DB`, `JWT_ISSUER` and `JWT_AUDIENCE`. They have defaults, and compose passes the same token settings to every service.
   - Optional: `COOKIE_SECURE` (default `true`). Set it to `false` only if your browser refuses the session cookie over plain HTTP, as Safari does.
2. **Start the system:**
   ```bash
   docker compose up --build -d
   docker compose ps        # wait until every service is "healthy"
   ```
3. **Open http://localhost:8080.** The API (the gateway) is at http://localhost:3000. Nothing else is published: the services and both databases are reachable only inside the compose network.
4. **Create an adjuster.** Employees cannot register, so the first one is created with a script:
   ```bash
   docker compose exec user-service npm run seed:adjuster -- adjuster@example.com 'a-local-password'
   ```
   Then sign in at http://localhost:8080/staff/login. The password goes through your shell history, so use a throwaway local one.

The S3 bucket's CORS configuration must allow `PUT` and `GET` from `http://localhost:8080`, or the browser cannot upload documents to it.

**Start from a fresh database.** This version uses `customers` and `employees` tables, created from `user-service/db/init.sql` the first time the Postgres volume is empty. Data from earlier versions is not migrated. `docker compose down -v` deletes both database volumes for a clean start.

## Working on the code

The system runs only through docker compose. After changing a service, rebuild and restart just that one:

```bash
docker compose up --build -d claims-service
docker compose logs -f claims-service
```

`docker compose down` stops everything and keeps the data; `docker compose down -v` also deletes both databases.

## Tests

The tests run on your machine without Docker and need no `.env`:

```bash
npm install && npm test   # in user-service, claims-service, gateway or frontend
```

The tests never call OpenAI or AWS. claims-service runs against an in-memory MongoDB, and the gateway is tested against small stub servers.

## Known limitations

- Plain HTTP. A real deployment puts TLS (HTTPS) in front of the gateway.
- Signing out clears the cookie, but a copied token stays valid until it expires (1 day for customers, 4 hours for staff). The planned fix is a short access token with a refresh token stored in the database.
- A browser holds one session: signing in as staff replaces a customer session in every tab. Open tabs switch to the new user right away.
- With `COOKIE_SECURE` on, Safari cannot sign in over plain HTTP on localhost.
- Calling the API by hand needs a cookie jar, and an `Origin: http://localhost:8080` header on anything but `GET`.
- The presigned upload URL does not limit file size.
- The services do not log the gateway's request id yet. Structured logging is planned for a later phase.
- MongoDB runs without authentication inside compose; it is not reachable from outside the compose network.
