# Local environment setup

Prerequisites (Windows, Git Bash):

- Node.js ≥24 (26 LTS recommended — upgrade when convenient; VERIFY-LOG V-RUNTIME)
- Git 2.x
- Docker Desktop (free) — for local Postgres
- pnpm via Corepack (no global install): Node ships `corepack` only up to Node 24 (removed from the Node 25+ distribution — V-ACTIONS); run `corepack pnpm --version` — it downloads the version pinned in `package.json` (`packageManager`). CI does not use Corepack: it installs pnpm 12.23.0 via `pnpm/action-setup@v6`.

Note for this machine: `corepack enable` failed (needs admin on `C:\Program Files\nodejs`), so `pnpm` shims live at `C:\Users\Zee\bin` (`pnpm.cmd` for cmd/PowerShell, `pnpm` for Git Bash). That directory is on PATH. If `pnpm` is not found in a fresh shell, use `corepack pnpm` instead.

## One-time setup

```bash
cd /e/JustFishd
corepack pnpm install          # install workspace dependencies
cp .env.example .env           # local defaults; never commit .env
docker compose up -d           # start local Postgres 18 (role justfishd_app, db justfishd)
corepack pnpm -F @justfishd/api run db:migrate   # apply forward-only migrations
```

`docker/postgres/init.sql` also creates the disposable `justfishd_test` database, but it only runs when the Postgres volume is created fresh. On an existing volume, create the test database once:

```bash
docker exec justfishd-postgres-1 psql -U postgres -c "CREATE DATABASE justfishd_test OWNER justfishd_app;"
```

## Everyday commands (run from the repo root)

| Command | What it does |
|---|---|
| `corepack pnpm dev` | turbo dev: web + api (+ worker) with watch mode |
| `corepack pnpm build` | type-checked production builds (contracts → api/web/worker) |
| `corepack pnpm typecheck` / `pnpm lint` / `pnpm test` | turbo typecheck / lint / tests across packages |
| `corepack pnpm format` / `pnpm format:check` | Prettier write / check |
| `corepack pnpm -F @justfishd/api run db:generate` | generate a migration from `apps/api/src/db/schema.ts` (after editing the schema) |
| `corepack pnpm -F @justfishd/api run db:migrate` | apply pending migrations |
| `corepack pnpm -F @justfishd/api run dev` | API only, watch mode (`http://localhost:4000`) |
| `TEST_DATABASE_URL=postgres://justfishd_app:justfishd_app@localhost:5432/justfishd_test corepack pnpm -F @justfishd/api exec vitest run --fileParallelism=false` | run the real-Postgres integration tests (skipped when `TEST_DATABASE_URL` is unset, e.g. in CI). `--fileParallelism=false` is required: the seller-admin suite truncates the shared tables in `beforeAll` and must not race the membership suite |

Smoke checks:

```bash
curl http://localhost:4000/healthz   # {"status":"ok"}
curl http://localhost:4000/readyz    # {"status":"ok","database":"ok"} once Postgres is up
```

Stage A (deny by default): every route except `/healthz` and `/readyz` requires a session token. Local dev uses the fake identity provider (`IDENTITY_PROVIDER=fake`) with deterministic dev tokens (`fake_buyer_alice`, `fake_seller_sam`, `fake_founder_zee`):

```bash
curl -i http://localhost:4000/nope                                          # 401 UNAUTHORIZED — deny by default
curl -i -H "Authorization: Bearer fake_buyer_alice" http://localhost:4000/nope   # 404 NOT_FOUND — authenticated, unknown route
```

Role resolution (TA.2): the founder allow-list is the `FOUNDER_ALLOWLIST` env var — comma-separated Clerk userIds or emails (emails matched case-insensitively); empty/unset = no founder access. Seller membership is checked through `SellerMembershipRepositoryPort`, which is an in-memory fake until Stage B (TB.1) creates the real tables; the fake grants seller to `fake_user_sam`. Route groups enforce roles via `requireRole(app, 'seller' | 'founder')` (TA.3) — a 403 `FORBIDDEN` onRequest hook; roles are cumulative (founder passes seller gates). No seller/admin routes exist until Stage B/C, so today only the gate mechanism (and its denial-matrix tests) ships. Founder-gate attempts are audited (TA.4 — D-08's compensating control for deferred MFA): granted and denied access attempts are appended through `AuditWriterPort` (in-memory fake until the `audit_log` table in Stage B); an audit-write failure fails the request by design (no unaudited founder access).

The OpenAPI spec is generated from the Zod schemas via `app.swagger()`; an HTTP endpoint for it arrives with `@fastify/swagger-ui` in a later stage.

### Clerk (real sign-in, end-to-end)

To exercise real sign-in locally, set in root `.env` (values from Clerk Dashboard → API keys; never committed):

```
IDENTITY_PROVIDER=clerk
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
CLERK_AUTHORIZED_PARTIES=http://localhost:3000
```

Then run `corepack pnpm dev` (web on `http://localhost:3000`, API on `http://localhost:4000`), click **Sign in** in the web header, and complete an email-code sign-in. The API verifies the Clerk session token on every request — without `CLERK_SECRET_KEY` and `CLERK_AUTHORIZED_PARTIES` it refuses to start (fail-closed). `NEXT_PUBLIC_*` keys are public; the secret key must never appear in client code. Google sign-in needs the Google connection enabled in the Clerk Dashboard (SSO connections → Add connection → For all users → Google; dev uses Clerk's shared OAuth credentials, production needs custom Google Cloud credentials — V-CLERK-SDK).

## Rules

- Never run real payment or dispatch provider credentials locally — local development uses fake providers only for money movement (TECH-DESIGN §4.4). Clerk test-mode keys (`pk_test_`/`sk_test_`) are the documented local dev flow and are fine.
- Never set `IDENTITY_PROVIDER=fake` in production — the API fails to start by design.
- Never commit `.env` — `.gitignore` excludes it; `.env.example` is the committed template.
- Migrations are forward-only: never edit or delete an applied migration (AGENTS.md rule 6).
