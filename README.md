# Claims Intake

A microservices reference project for insurance claims intake. Customers file claims with an optional document and get AI hints while they write. Adjusters review every claim, see an AI risk assessment and move claims through a fixed workflow. A hand-built API gateway sits in front of the services.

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
| `user-service` | Customer registration and login, staff login. The only service that signs tokens (RS256); publishes its public key as a JWKS. |
| `claims-service` | Claims, ownership and roles, the status workflow, AI assessment (OpenAI) and document upload/download links (S3). Verifies every token itself. |
| `frontend` | React + TypeScript app. Customers see their own claims; adjusters see all claims, filter them and change their status. |

Customers and employees are separate tables with separate login endpoints: an employee cannot register, and a customer cannot sign in as staff. Claim statuses move only `Pending → In review → Approved` or `Rejected`, and each change is recorded in the claim's `statusHistory`.

In production, the gateway's job (routing, token checks, rate limits) is usually done by a product such as Kong, Traefik or a cloud API gateway. It is hand-built here so every step is visible.

## Run everything with Docker

Requirements: Docker Desktop, and Node.js 26 to generate the signing key.

1. **Create `.env`** in the repository root (it is never committed). It holds:
   - `POSTGRES_PASSWORD`: the local database password. Use letters and digits only, because it becomes part of a connection URL.
   - `JWT_PRIVATE_KEY`: the key user-service signs tokens with. Generate it with `node scripts/generate-keys.mjs`, which prints the whole `JWT_PRIVATE_KEY="..."` line.
   - `OPENAI_API_KEY`, and optionally `OPENAI_MODEL` (default `gpt-4o-mini`). Without a key, claims are still saved, just without AI assessment and hints.
   - `AWS_REGION`, `AWS_BUCKET_NAME`, `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` for document uploads.
   - Optional: `POSTGRES_USER`, `POSTGRES_DB`, `JWT_ISSUER` and `JWT_AUDIENCE`. They have defaults, and compose passes the same token settings to every service.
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

The S3 bucket's CORS configuration must allow `PUT` and `GET` from `http://localhost:8080`, or the browser cannot upload documents to it. Add `http://localhost:5173` as well for the Vite dev server.

**Start from a fresh database.** This version uses `customers` and `employees` tables, created from `user-service/db/init.sql` the first time the Postgres volume is empty. Data from earlier versions is not migrated. `docker compose down -v` deletes both database volumes for a clean start.

## Local development without Docker

Run each part in its own terminal, with Postgres and MongoDB running locally:

```bash
cd user-service   && npm install && npm start     # http://localhost:3001
cd claims-service && npm install && npm start     # http://localhost:3002
cd gateway        && npm install && npm start     # http://localhost:3000
cd frontend       && npm install && npm run dev   # http://localhost:5173
```

Each service reads a `.env` file in its own folder:

| Service | Variables |
|---|---|
| `user-service` | `PORT`, `DATABASE_URL`, `JWT_PRIVATE_KEY`, `JWT_ISSUER`, `JWT_AUDIENCE` |
| `claims-service` | `PORT`, `MONGO_URI`, `JWKS_URL` (user-service's `/.well-known/jwks.json`), `JWT_ISSUER`, `JWT_AUDIENCE`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `AWS_REGION`, `AWS_BUCKET_NAME`, and AWS credentials |
| `gateway` | `PORT`, `USER_SERVICE_URL`, `CLAIMS_SERVICE_URL`, `JWKS_URL`, `JWT_ISSUER`, `JWT_AUDIENCE`, `CORS_ORIGIN` (`http://localhost:5173` for the dev server) |
| `frontend` | `VITE_API_URL` (the gateway; default `http://localhost:3000`) |

`JWT_ISSUER` and `JWT_AUDIENCE` must be identical in all three backend services.

## Tests

```bash
npm test   # in user-service, claims-service, gateway or frontend
```

The tests never call OpenAI or AWS. claims-service runs against an in-memory MongoDB, and the gateway is tested against small stub servers.

## Known limitations

- Plain HTTP. A real deployment puts TLS (HTTPS) in front of the gateway.
- The presigned upload URL does not limit file size.
- The services do not log the gateway's request id yet. Structured logging is planned for a later phase.
- MongoDB runs without authentication inside compose; it is not reachable from outside the compose network.
