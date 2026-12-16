# PharmaFlow

Pharmacy management SaaS (MVP). It covers batch-based inventory with FEFO, purchasing, a point of sale, returns, expiry tracking, financial reports and a read-only AI assistant. Arabic is the default language (RTL); English (LTR) is a toggle away.

**Live demo:** https://pharmaflow-wheat.vercel.app. Pick a role on the login page (Owner, Manager, Pharmacist or Cashier). All data is fake and resets every night.

| Part | Stack |
|---|---|
| `apps/api` | NestJS 11 (REST), Prisma 6, PostgreSQL, JWT access + rotating refresh tokens, Swagger, class-validator |
| `apps/web` | Next.js 15 (App Router), TypeScript strict, Tailwind 4, shadcn/ui, TanStack Query, React Hook Form + Zod, Recharts |
| `packages/shared` | Permission keys, role defaults and enums shared by both apps |

**For a single pharmacy without internet:** [desktop/](desktop/README.md) is a separate offline Windows edition (Windows 7 SP1 and later).

More docs:
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): structure, data model, security model
- [docs/BUSINESS_RULES.md](docs/BUSINESS_RULES.md): FEFO, purchases, returns, financial formulas, AI rules

## Quick start (local development)

You need Node 20+ and PostgreSQL 14+.

```bash
npm install                                   # also builds packages/shared
cp apps/api/.env.example apps/api/.env        # set DATABASE_URL and JWT_ACCESS_SECRET
cp apps/web/.env.example apps/web/.env.local  # API_URL=http://localhost:4000
npm run db:migrate                            # prisma migrate dev
npm run db:seed                               # demo data, development only
npm run dev:api                               # http://localhost:4000/api, Swagger at /api/docs
npm run dev:web                               # http://localhost:3000
```

The browser only talks to the web origin. The web app's middleware ([apps/web/src/middleware.ts](apps/web/src/middleware.ts)) proxies `/api/*` to `API_URL`, so the refresh-token cookie stays first-party (`SameSite=Strict`, `httpOnly`). No API origin or API key reaches client code. When `PROXY_SHARED_SECRET` is set in both apps, the proxy also forwards the visitor's IP, so the API's rate limits apply per visitor rather than to the proxy as a whole.

### Demo accounts (development seed only)

`npm run db:seed` refuses to run when `NODE_ENV=production`, and it is idempotent: it exits if the demo pharmacy already exists. All four demo accounts use the password `Demo@12345`.

| Role | Email |
|---|---|
| Owner | owner@demo.pharmaflow.local |
| Manager | manager@demo.pharmaflow.local |
| Pharmacist | pharmacist@demo.pharmaflow.local |
| Cashier | cashier@demo.pharmaflow.local |

The seed creates:
- 6 categories and 20 products
- 3 suppliers
- 3 confirmed purchases and 1 draft
- 3 expired batches
- about 75 sales spread over the last 30 days
- 2 expenses

Purchases and sales are created through the same services the API uses, so stock movements and balances are consistent.

## Environment

`apps/api/.env` (see [apps/api/.env.example](apps/api/.env.example)):

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_ACCESS_SECRET` | yes | 32+ chars. Placeholder values are rejected when `NODE_ENV=production` |
| `JWT_ACCESS_TTL` / `REFRESH_TOKEN_TTL_DAYS` | no | Default `15m` / `7` |
| `CORS_ORIGINS` | no | Only needed if a browser calls the API directly |
| `ANTHROPIC_API_KEY`, `AI_MODEL` | no | Enables the AI assistant. Without them the assistant says it isn't configured and everything else works |
| `WHATSAPP_*` | no | WhatsApp Cloud API; inactive until set |
| `DEMO_MODE`, `CRON_SECRET` | no | Public demo only: locks account settings and enables the nightly reset (see Vercel below). Never on a real pharmacy: the reset empties the database |
| `PROXY_SHARED_SECRET` | recommended in production | Same value in web and API. Without it, every request reaches the API from the proxy, so rate limits are shared by all visitors |

`apps/web/.env.local`: `API_URL`, the proxy target, read at runtime, and optionally `PROXY_SHARED_SECRET`, which must match the API's value.

Note: if `ANTHROPIC_API_KEY` is already exported in your shell, the API uses it, because a `.env` file does not override existing environment variables.

## Docker

```bash
cp .env.example .env     # set POSTGRES_PASSWORD, JWT_ACCESS_SECRET and PROXY_SHARED_SECRET
docker compose up --build
```

This starts PostgreSQL, the API (which runs `prisma migrate deploy` on start) and the web app on `http://localhost:3000`. The API is not published on the host; it is reached through the web proxy. Containers run with `NODE_ENV=production`, so Swagger is off and the demo seed refuses to run. To load demo data into a local Docker stack:

```bash
docker compose run --rm -e NODE_ENV=development api npm run prisma:seed
```

## Database

- Schema: [apps/api/prisma/schema.prisma](apps/api/prisma/schema.prisma). Migrations: `apps/api/prisma/migrations`.
- `npm run db:migrate` creates and applies migrations in development. Use `npm run prisma:deploy -w @pharmaflow/api` in CI and production.
- The second migration adds CHECK constraints: no negative batch stock, no over-returns, positive quantities. These hold even if application code has a bug.

## API documentation

Swagger UI is served at `http://localhost:4000/api/docs` when `NODE_ENV` is not `production`. All endpoints sit under `/api` and require a bearer token, except `/api/auth/login`, `/api/auth/refresh`, `/api/health` and the WhatsApp webhook.

## Testing

```bash
npm test                         # both apps
npm test -w @pharmaflow/api      # Jest + Supertest against a real PostgreSQL
npm test -w @pharmaflow/web      # Vitest + Testing Library (jsdom)
```

API tests use a separate database: `TEST_DATABASE_URL` if set, otherwise `DATABASE_URL` with the database name replaced by `pharmaflow_test`. Create it once. Global setup runs `prisma migrate deploy` (non-destructive), and every test creates its own pharmacy tenant, so tests don't depend on each other's data. They cover:
- auth: refresh rotation and reuse detection, logout
- role guards and cross-tenant 404s
- FEFO, expired and blocked batches, concurrent overselling
- purchase draft and confirm, returns with quarantine, ledger integrity
- report formulas, AI tool permissions, the "not configured" path
- WhatsApp signature check and medical refusal

Web tests cover the login form, the API client's refresh-on-401, the i18n/RTL switch and dictionary parity, and the POS and purchase calculators.

## Deployment notes

- Run the API behind HTTPS (cookies are `Secure` in production) and set a strong `JWT_ACCESS_SECRET`.
- Give the web container `API_URL` (internal API URL) and the same `PROXY_SHARED_SECRET` as the API.
- Run `prisma migrate deploy` before starting a new API version. The Docker CMD already does this.
- Back up PostgreSQL. Stock, money and the audit trail all live there.
- The API is stateless (refresh tokens are in the DB), so it can scale horizontally. The login rate limiter is in-memory per instance; use a shared store if you run several instances.

### Vercel (free tier)

Live: web https://pharmaflow-wheat.vercel.app, API https://pharmaflow-api-five.vercel.app (Neon Postgres, region fra1).

- Two Vercel projects from this repo: `pharmaflow` (root `apps/web`, Next.js) and `pharmaflow-api` (root `apps/api`, NestJS preset, Node 22.x).
- API env: `DATABASE_URL` (Neon integration), `JWT_ACCESS_SECRET`, `CORS_ORIGINS`, `PROXY_SHARED_SECRET`. Web env: `API_URL`, `PROXY_SHARED_SECRET`.
- Migrations: `DATABASE_URL=<Neon unpooled URL> npx prisma migrate deploy` from `apps/api` before deploying a schema change.
- Both projects are connected to this GitHub repo: a push to `main` deploys production, and other branches and PRs get preview deployments. Preview deployments have no env vars set, so they can't reach the database.
- This deployment is a public demo: `DEMO_MODE=true` (API) and `NEXT_PUBLIC_DEMO_MODE=true` (web) show one-click demo logins and a banner, and block password, employee and role changes so one visitor can't lock out the rest. A Vercel Cron job calls `GET /api/demo/reset` daily at 03:00 UTC (authorized by `CRON_SECRET`); it empties every table and reseeds the demo pharmacy.
- For a real pharmacy, deploy without the demo flags and create the first owner with:
  `OWNER_PASSWORD='<your password>' DATABASE_URL=<Neon unpooled URL> npm run create-owner -w apps/api -- "<pharmacy name>" "<owner name>" <email>`
- The rate limiter is in memory, so each warm function instance keeps its own counters.

## Integrations that need credentials

- **AI assistant**: set `ANTHROPIC_API_KEY`. The provider uses the model from `AI_MODEL` (default `claude-opus-5-5`) with the server-side fallback beta enabled. Without a key, `/api/ai/status` reports `configured: false`, the chat explains that, and the "quick insights" buttons still show real data from the same read-only tools.
- **WhatsApp Cloud API**: prepared, not active.
  1. Set `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET` and `WHATSAPP_ACCESS_TOKEN`.
  2. Put the pharmacy's Phone Number ID in Settings.
  3. Point the Meta webhook at `https://<host>/api/whatsapp/webhook`.

  Signatures (`X-Hub-Signature-256`) are verified. Replies only state availability and price from the database, and medical questions get a fixed refusal. Nothing is sent without an access token.

## Known limitations

- Single pharmacy per account. The schema is tenant-scoped (`pharmacyId` everywhere), but there is no sign-up or pharmacy switcher yet.
- One payment method per sale. No split payments, customer accounts or loyalty.
- No supplier returns or stock transfers between branches.
- The permission matrix shows raw permission keys (e.g. `sales.discount`) rather than translated labels.
- The Docker images were written but not built in this environment (no Docker daemon was running). `docker compose config` validates.
