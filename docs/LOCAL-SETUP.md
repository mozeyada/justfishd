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
corepack pnpm -F @justfishd/api run db:migrate   # apply forward-only migrations (empty journal for now)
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

Smoke checks:

```bash
curl http://localhost:4000/healthz   # {"status":"ok"}
curl http://localhost:4000/readyz    # {"status":"ok","database":"ok"} once Postgres is up
```

Stage A (deny by default): every route except `/healthz` and `/readyz` requires a session token. Local dev uses the fake identity provider (`IDENTITY_PROVIDER=fake`) with deterministic dev tokens (`fake_buyer_alice`, `fake_founder_zee`):

```bash
curl -i http://localhost:4000/nope                                          # 401 UNAUTHORIZED — deny by default
curl -i -H "Authorization: Bearer fake_buyer_alice" http://localhost:4000/nope   # 404 NOT_FOUND — authenticated, unknown route
```

The OpenAPI spec is generated from the Zod schemas via `app.swagger()`; an HTTP endpoint for it arrives with `@fastify/swagger-ui` in a later stage.

## Rules

- Never run real provider credentials locally — local development uses fake providers only (TECH-DESIGN §4.4).
- Never set `IDENTITY_PROVIDER=fake` in production — the API fails to start by design.
- Never commit `.env` — `.gitignore` excludes it; `.env.example` is the committed template.
- Migrations are forward-only: never edit or delete an applied migration (AGENTS.md rule 6).
