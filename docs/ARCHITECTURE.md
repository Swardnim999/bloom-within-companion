# System Architecture — Bloom Within

Bloom Within is a full-stack, mobile-first TypeScript application built with **TanStack Start** (`@tanstack/react-start`), **React 19**, and **TanStack Router**, compiled by **Vite + Nitro** for deployment on **Cloudflare Workers**, and backed by **Supabase** (PostgreSQL, Auth, Row Level Security) and the **Google Gemini API**.

---

## 1. High-Level Architecture

```mermaid
flowchart TB
  subgraph Client["Browser / Mobile Web Client (React 19 + TanStack Router)"]
    UI["Routes & Components\n(/dashboard, /cycle, /move, /companion, /nourish, /journal, /me, /settings)"]
    Stores["Local-First Stores & Outboxes\n(localStorage + React hooks + custom events)"]
    AuthAttach["attachSupabaseAuth\n(client functionMiddleware)"]
    SupaClient["Supabase Browser Client\n(src/integrations/supabase/client.ts)"]
  end

  subgraph Edge["Cloudflare Workers (Vite + Nitro Server Entry)"]
    ServerEntry["src/server.ts\n(+ catastrophic SSR error fallback)"]
    AuthMW["requireSupabaseAuth\n(src/integrations/supabase/auth-middleware.ts)"]
    CompanionFn["sendCompanionMessage\n(src/lib/api/companion.functions.ts)"]
    DeleteFn["deleteUserAccountServerFn\n(src/lib/api/account-deletion.functions.ts)"]
    Deterministic["Deterministic Domain Logic\n(Move recommender, Nourish generator/swap, Read actions)"]
    Gemini["GeminiProvider\n(src/lib/companion/providers/gemini.ts)"]
  end

  subgraph Services["Managed Cloud Services"]
    SupaAuth["Supabase Auth (JWT + Email Auth)"]
    Postgres["Supabase PostgreSQL (RLS-enforced tables)"]
    SupaAdmin["Supabase Admin API (service-role deleteUser)"]
    GeminiAPI["Google Gemini API (@google/genai)"]
  end

  UI --> Stores
  Stores <-->|RLS-authenticated queries & upserts| SupaClient
  SupaClient <--> SupaAuth
  SupaClient <--> Postgres

  UI -->|TanStack Start serverFn RPC| AuthAttach
  AuthAttach -->|Authorization: Bearer JWT| ServerEntry
  ServerEntry --> AuthMW
  AuthMW -->|getClaims validation| SupaAuth

  AuthMW --> CompanionFn
  AuthMW --> DeleteFn

  CompanionFn -->|Read authoritative profiles & daily_logs| Postgres
  CompanionFn --> Deterministic
  CompanionFn --> Gemini
  Gemini -->|15s timeout + AbortController| GeminiAPI

  DeleteFn --> SupaAdmin
```

---

## 2. Responsibility Boundaries

| Layer | Key Files | Responsibilities |
| --- | --- | --- |
| **Worker Entry & Request Guard** | [`src/server.ts`](../src/server.ts), [`src/start.ts`](../src/start.ts) | Wraps TanStack Start request handling, registers global `functionMiddleware` (`attachSupabaseAuth`) and `requestMiddleware` (`errorMiddleware`), and normalizes unhandled SSR 500s into a safe HTML fallback page. |
| **Auth & Protected Routing** | [`src/routes/__root.tsx`](../src/routes/__root.tsx), [`src/routes/_authenticated/route.tsx`](../src/routes/_authenticated/route.tsx) | Hydrates authenticated stores (`profile`, `journal`, `dailyLogs`, `settings`, `moveSessions`, `nourish`), coordinates user-switch cleanup via `handleAuthUserTransition`, and wraps `/_authenticated/*` views in a client-side session guard and `AmbientBloomContainer`. |
| **Client Persistence & Outboxes** | [`src/lib/journal-store.ts`](../src/lib/journal-store.ts), [`src/lib/daily-log-store.ts`](../src/lib/daily-log-store.ts), [`src/lib/nourish/nourish-store.ts`](../src/lib/nourish/nourish-store.ts), [`src/lib/move/move-session-store.ts`](../src/lib/move/move-session-store.ts), [`src/lib/affirmations.ts`](../src/lib/affirmations.ts) | Optimistic local updates, React custom hooks, localStorage caching, offline pending outboxes, tombstones, and background Supabase reconciliation. |
| **Deterministic Domain Engines** | [`src/lib/move/recommender.ts`](../src/lib/move/recommender.ts), [`src/lib/nourish/meal-generator.ts`](../src/lib/nourish/meal-generator.ts), [`src/lib/companion/read-actions.ts`](../src/lib/companion/read-actions.ts), [`src/lib/companion/write-action-executor.ts`](../src/lib/companion/write-action-executor.ts) | Pure TypeScript cycle estimation, safety-gated movement recommendations, allergen-gated meal generation, deterministic read-action routing, and confirmed client store mutations. |
| **Server Functions** | [`src/lib/api/companion.functions.ts`](../src/lib/api/companion.functions.ts), [`src/lib/api/account-deletion.functions.ts`](../src/lib/api/account-deletion.functions.ts), [`src/lib/config.server.ts`](../src/lib/config.server.ts) | Server-only authentication verification, authoritative Postgres reads, Gemini inference with fallback handling, and privileged account deletion. |

---

## 3. Authentication & Request Flow

1. Client sign-in is handled via Supabase Auth (`src/integrations/supabase/client.ts`).
2. Protected routes live under `src/routes/_authenticated/`; `route.tsx` sets `ssr: false` on the authenticated layout so client-side session checks inspect the active Supabase session cleanly and redirect unauthenticated visitors to `/sign-in` while avoiding false sign-outs on transient network errors.
3. All TanStack Start server function invocations pass through the global client middleware `attachSupabaseAuth` ([`src/integrations/supabase/auth-attacher.ts`](../src/integrations/supabase/auth-attacher.ts)), which reads the current session access token and injects `Authorization: Bearer <token>`.
4. On the server, `requireSupabaseAuth` ([`src/integrations/supabase/auth-middleware.ts`](../src/integrations/supabase/auth-middleware.ts)) extracts the Bearer JWT, validates it with `supabase.auth.getClaims(token)` using an ephemeral user-scoped Supabase client, and injects `{ supabase, userId, claims }` into the server handler context.

---

## 4. Bloom Companion Server Data Flow

```mermaid
sequenceDiagram
  autonumber
  participant User as Mobile Client (/companion)
  participant MW as requireSupabaseAuth
  participant DB as Supabase PostgreSQL
  participant Det as Deterministic Evaluators
  participant LLM as GeminiProvider (gemini-3.5-flash-lite)

  User->>MW: sendCompanionMessage(message, history, clientCheckIn?, clientNourish?)
  MW-->>MW: Validate JWT via getClaims(token) -> userId
  MW->>DB: Fetch profiles & 30-day daily_logs (no journal text/notes)
  DB-->>MW: Authoritative profile, mood, symptoms, water_glasses, on_period
  MW->>Det: Validate & execute closed read action (e.g., get_move_recommendations)
  alt Read action is get_move_recommendations
    Det-->>User: Immediate deterministic response + curated cards (ZERO Gemini call)
  else Meal swap handoff / slot disambiguation
    Det-->>User: Immediate deterministic Nourish handoff or clarification
  else General / grounded wellness conversation
    MW->>LLM: System prompt + filtered relevance context + 15s timeout
    LLM-->>MW: Model reply (or SAFE_FALLBACK_REPLY on failure/timeout)
    MW-->>MW: sanitizeWriteSuccessClaims() guard
    MW-->>User: CompanionResponse { reply, ok, activeContext }
  end
```

### Key Architectural Precedence & Safety Guarantees

- **Authoritative identity & history:** `sendCompanionMessage` ignores any client identity claims and reads `profiles` and 30-day `daily_logs` directly from Supabase under the verified `userId`.
- **Private journal isolation:** Server database queries select only `log_date, mood, symptoms, water_glasses, on_period` — raw `notes` and `journal_entries` content are never queried or sent to Gemini.
- **Zero-LLM deterministic bypasses:** Move & Flow requests (`get_move_recommendations`) and direct Nourish swap handoffs (`evaluateNourishSwapIntent`) return deterministically without invoking Gemini.
- **Closed action contract:** Supported companion capabilities are strictly enumerated in [`src/lib/companion/actions.ts`](../src/lib/companion/actions.ts) (navigation, 9 read actions, and 5 confirmation-gated write actions executed client-side through canonical stores via `executeCompanionWriteAction`).

---

## 5. Database Integration

Schema evolution is managed via eight SQL migrations in [`supabase/migrations/`](../supabase/migrations/):

| Table | Primary Purpose | Sync Model |
| --- | --- | --- |
| `profiles` | Profile name, onboarding goals, cycle metadata, JSONB `settings` | Last-write / cloud hydration + pending outbox |
| `daily_logs` | Daily mood, symptoms, hydration (`water_glasses`), `on_period`, notes | Upsert keyed on `(user_id, log_date)` + pending outbox |
| `journal_entries` | Personal reflections, mood tag, `client_entry_id` | Local-first outbox + tombstones + `(user_id, client_entry_id)` upsert + keyset pagination |
| `movement_sessions` | Completed Move & Flow session records and durations | Local store + Supabase persistence |
| `nourish_preferences` | Dietary style, cuisines, allergies, targets | Upsert keyed on `user_id` + pending outbox |
| `nourish_plans` | Generated/swapped daily meal plans | Upsert keyed on `(user_id, plan_date)` + pending outbox |

Every user-owned table has PostgreSQL Row Level Security (`ENABLE ROW LEVEL SECURITY`) enabled at creation time.
