# Deployment & Operations Guide

Bloom Within runs as a **TanStack Start** application built with **Vite + Nitro** (`nitro.config.ts`, `compatibilityDate: "2025-04-01"`) and deployed to **Cloudflare Workers**, backed by **Supabase** and the **Google Gemini API**.

---

## 1. Local Development Prerequisites

- **Git** (repository access required while private)
- **Node.js** & **Bun** (lockfile managed via `bun.lock`)
- **Supabase Project** (use a dedicated development project rather than pointing local dev at production user data)
- **Google Gemini API Key** (required only for conversational AI; deterministic Move & Nourish flows still run locally)
- **Wrangler (`npx wrangler`)** & Cloudflare account access (for Workers deployment)

### Setup

```bash
git clone -b bloom-companion-dev https://github.com/Swardnim999/bloom-within-companion.git
cd bloom-within-companion
bun install --frozen-lockfile
```

---

## 2. Environment Configuration

Use [`.env.example`](../.env.example) as a reference template.

### Development Files

| File | Ignored by Git? | Intended Variables |
| --- | --- | --- |
| `.env` | Yes (`.gitignore`) | Public client/SSR vars (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`) |
| `.env.local` | Yes (`*.local`) | Local server-only secrets (`SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, optional `GEMINI_MODEL`) |
| `.dev.vars` | Yes (`.gitignore`) | Local Wrangler Worker secret overrides if previewing with Wrangler |

> **Never** expose `SUPABASE_SERVICE_ROLE_KEY` or `GEMINI_API_KEY` with a `VITE_` prefix. Public `VITE_*` variables are inlined into client bundles at build time by Vite; server secrets are read at request time inside [`src/lib/config.server.ts`](../src/lib/config.server.ts) and [`src/integrations/supabase/client.server.ts`](../src/integrations/supabase/client.server.ts).

*(Note: [`drizzle.config.ts`](../drizzle.config.ts) contains a `LOVABLE_DB_MIGRATION_URL` reference from initial scaffolding; runtime execution and standard database setup use Supabase migrations below.)*

---

## 3. Supabase Database Migrations & Auth Setup

Apply the eight migrations in [`supabase/migrations/`](../supabase/migrations/) in chronological order to your target Supabase PostgreSQL database (via Supabase CLI or SQL Editor):

1. `20260620154041_f27e47ae-4d39-4802-9b74-6ff040ca690f.sql` (`profiles` + RLS)
2. `20260620154058_ebb606d5-2d8d-4469-8a78-8b6837876ed9.sql`
3. `20260621111209_98252c5f-61be-4ce0-959d-78e1d2a17375.sql` (`journal_entries` + RLS)
4. `20260624141538_c184827e-9b69-4458-8eff-49988dce9a7c.sql` (`daily_logs` + RLS)
5. `20260707140841_78c1a50e-1af8-4edf-94e0-98442870e18c.sql` (`daily_logs.water_glasses`)
6. `20261024144500_create_movement_sessions.sql` (`movement_sessions` + RLS)
7. `20261025200000_create_nourish_persistence.sql` (`nourish_preferences` & `nourish_plans` + RLS)
8. `20261027140000_b2_sync_and_schema_parity.sql` (`profiles.settings`, `journal_entries.client_entry_id`, unique constraint & keyset index)

After applying migrations:

- Configure **Site URL** and **Redirect URLs** in Supabase Auth settings (local dev URL and deployed Worker URL, covering verification and password-reset flows).
- Confirm all 20 media files exist under `public/move-media/` so Vite copies them to `.output/public/move-media/`.

---

## 4. Verification & Build Pipeline

Run local dev server and verification commands:

```bash
# Development server
bun run dev

# Full automated test suite
bun test

# TypeScript static typecheck
bun x tsc --noEmit

# Production Nitro + Vite build
bun run build
```

`bun run build` outputs the Worker bundle and generated Wrangler configuration to `.output/server/wrangler.json` (referenced automatically by [`.wrangler/deploy/config.json`](../.wrangler/deploy/config.json)).

---

## 5. Cloudflare Workers Deployment & Runtime Secrets

1. Ensure Cloudflare Wrangler authentication is active (`npx wrangler whoami`).
2. Configure Worker runtime secrets (required once per environment or upon rotation):

```bash
npx wrangler secret put SUPABASE_URL --config .output/server/wrangler.json
npx wrangler secret put SUPABASE_PUBLISHABLE_KEY --config .output/server/wrangler.json
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY --config .output/server/wrangler.json
npx wrangler secret put GEMINI_API_KEY --config .output/server/wrangler.json
# Optional (defaults to "gemini-3.5-flash-lite" if omitted):
npx wrangler secret put GEMINI_MODEL --config .output/server/wrangler.json
```

3. Build with production `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` available to Vite, then deploy:

```bash
bun run build
npx wrangler deploy --config .output/server/wrangler.json
```

Production Worker URL:
`https://swardnim999-bloom-within-companion.bloom-within-companion.workers.dev`

---

## 6. Post-Deploy Verification & Troubleshooting

| Check / Symptom | Cause & Resolution |
| --- | --- |
| **Missing `.output/server/wrangler.json`** | Run `bun run build` first; Nitro generates `.output/` during the build step. |
| **Server functions return 401** | Check that `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` runtime secrets match the `VITE_*` project baked into the frontend bundle, and that browser cookies/session tokens belong to that project. |
| **Companion returns quiet fallback message** | Verify `GEMINI_API_KEY` is set in Worker secrets (or `.env.local` locally). Note `GeminiProvider` enforces a `15,000 ms` timeout via `AbortController`. |
| **Account deletion fails with config error** | Verify `SUPABASE_SERVICE_ROLE_KEY` is set cleanly as a server runtime secret. |
| **Move & Flow media 404s** | Confirm all 20 assets (19 `.mp4`, 1 `.png`) exist inside `public/move-media/` and `.output/public/move-media/` after build. |
| **Known test note on days 1–5 of a month** | `src/routes/_authenticated/-moments-kept.test.tsx` test #5 uses `Date.now() - 86400000 * 5`, crossing a month accordion boundary during the first 5 days of a calendar month (documented in [`roadmap.md`](../roadmap.md)). |
