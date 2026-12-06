# Security & Privacy Architecture

Bloom Within processes sensitive personal cycle, mood, symptom, nutrition, and journaling data. The codebase combines Supabase Auth, PostgreSQL Row Level Security (RLS), strict server/client credential separation, privacy-scoped AI context filtering, and client/server cleanup controls.

> **Important Scope Notice:** These controls represent engineered security and privacy safeguards, not an independent third-party penetration test, SOC 2 audit, or regulatory certification (such as HIPAA or GDPR legal attestation).

---

## 1. Authentication & Server Authorization

- **Identity Provider:** Supabase Auth (`supabase.auth`) manages sign-up, email verification, password recovery, and JWT sessions (`src/integrations/supabase/client.ts`).
- **Route Protection:** [`src/routes/_authenticated/route.tsx`](../src/routes/_authenticated/route.tsx) gates authenticated application views client-side (`ssr: false`), redirecting unauthenticated requests to `/sign-in` while preserving sessions through temporary network outages.
- **Authenticated RPC Calls:** [`src/integrations/supabase/auth-attacher.ts`](../src/integrations/supabase/auth-attacher.ts) attaches `Authorization: Bearer <access_token>` to outgoing TanStack Start server function requests.
- **Server-Side JWT Verification:** [`src/integrations/supabase/auth-middleware.ts`](../src/integrations/supabase/auth-middleware.ts) (`requireSupabaseAuth`) enforces:
  - Presence of `Bearer` token on every protected server function (`sendCompanionMessage`, `deleteUserAccountServerFn`).
  - Cryptographic claim validation via `supabase.auth.getClaims(token)` (never trusting unverified client user IDs).
  - Propagation of an ephemeral, user-scoped `supabase` client configured with that request's `Authorization` header so PostgreSQL RLS evaluates `auth.uid()` accurately.

---

## 2. Database Row Level Security (RLS)

All six application tables created across [`supabase/migrations/`](../supabase/migrations/) enforce PostgreSQL Row Level Security (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY`):

- `profiles` (`SELECT`, `INSERT`, `UPDATE`, `DELETE` scoped to owner `user_id`)
- `journal_entries` (`SELECT`, `INSERT`, `UPDATE`, `DELETE` scoped to owner `user_id`)
- `daily_logs` (`SELECT`, `INSERT`, `UPDATE`, `DELETE` scoped to owner `user_id`)
- `movement_sessions` (`SELECT`, `INSERT`, `UPDATE`, `DELETE` scoped to owner `user_id`)
- `nourish_preferences` (`SELECT`, `INSERT`, `UPDATE`, `DELETE` scoped to owner `user_id`)
- `nourish_plans` (`SELECT`, `INSERT`, `UPDATE`, `DELETE` scoped to owner `user_id`)

---

## 3. Server-Side Credential & Boundary Management

- **Client vs. Server Env Isolation:** Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are exposed via Vite's `VITE_` client prefix.
- **Server-Only Configuration (`src/lib/config.server.ts`):** `GEMINI_API_KEY` and `GEMINI_MODEL` are read dynamically inside server handlers via `process.env` (required for Cloudflare Workers request-time secret bindings).
- **Admin Client Isolation (`src/integrations/supabase/client.server.ts`):** `supabaseAdmin` uses TanStack Start's `.server.ts` module boundary and lazy Proxy initialization to wrap `SUPABASE_SERVICE_ROLE_KEY`, ensuring the service-role client cannot execute in client bundles and is dynamically imported solely inside privileged operations such as account deletion.

---

## 4. AI Privacy Boundaries & Action Safety

[`src/lib/api/companion.functions.ts`](../src/lib/api/companion.functions.ts) and [`src/lib/companion/actions.ts`](../src/lib/companion/actions.ts) restrict what Bloom Companion can read, transmit, or mutate:

- **No Journal Exfiltration:** Server queries for `sendCompanionMessage` explicitly select only `log_date, mood, symptoms, water_glasses, on_period` from `daily_logs` — `journal_entries` and freeform `notes` are never fetched or passed to Gemini.
- **Closed Vocabulary Actions:** Companion navigation, read (`COMPANION_READ_ACTIONS`), and write (`COMPANION_WRITE_ACTIONS`) operations are validated against strict Zod schemas.
- **Explicit User Confirmation:** All write actions (`log_today_mood`, `log_today_symptom`, `log_hydration_glass`, `log_period_start`, `log_period_end`) require explicit confirmation (`requiresConfirmation: true`) and execute client-side through canonical stores (`executeCompanionWriteAction` in [`src/lib/companion/write-action-executor.ts`](../src/lib/companion/write-action-executor.ts)) with single-flight locking.
- **Anti-Hallucination Guard:** `sanitizeWriteSuccessClaims()` inspects LLM replies to ensure unconfirmed conversations cannot falsely claim data was saved.

---

## 5. User Data Isolation, Export & Account Deletion

- **Cross-User Cache Isolation ([`src/lib/auth-session-cleanup.ts`](../src/lib/auth-session-cleanup.ts)):** Tracks `bloom.active_user_id.v1` and purges all local stores (`PROTECTED_DATA_KEYS`, outboxes, tombstones, Nourish, Move, Affirmations, and Companion memory) whenever switching users or signing out, preventing data leakage on shared browsers.
- **User Data Export ([`src/lib/data-export.ts`](../src/lib/data-export.ts)):** Settings provides `"Download my archive"`, generating a `BloomArchiveData` (`schemaVersion: "2.0"`) JSON file containing profile, settings, journal entries, daily logs, movement sessions, and Nourish history — excluding tokens, passwords, and internal auth metadata.
- **Account Deletion ([`src/lib/api/account-deletion.functions.ts`](../src/lib/api/account-deletion.functions.ts), [`src/routes/_authenticated/settings.tsx`](../src/routes/_authenticated/settings.tsx)):** `deleteUserAccountServerFn` (`POST`, authenticated via `requireSupabaseAuth`, empty strict schema) resolves identity from verified claims, invokes `supabaseAdmin.auth.admin.deleteUser(userId)` (cascading user-owned records), sanitizes error responses so internal tokens/stack traces never reach the client, and `executeAccountDeletionFlow()` wipes local storage and signs out the session.

---

## 6. User Privacy & Comfort Controls

Implemented in [`src/routes/_authenticated/settings.tsx`](../src/routes/_authenticated/settings.tsx) and backed by `settings-store.ts`:

- **Private mode (`privateMode`):** Hides sensitive wellness text in supported UI previews.
- **Appearance & Accessibility:** Light/dark theme selector, reduced-motion mode, and comfort-mode preferences.
- *(Note: Notification/reminder and biometric unlock UI controls are intentionally hidden because native push notifications and WebAuthn/biometric locks are not implemented in web v1.0, while schema fields remain backward-compatible.)*

---

## 7. Known Security & Privacy Limitations

1. **Client `localStorage` Trust Model:** Local-first entries cached in browser `localStorage` remain accessible to any same-origin script execution (making XSS hygiene critical) and rely on `handleAuthUserTransition` cleanup when switching accounts on shared devices.
2. **Ephemeral Client Guard:** The `/_authenticated` layout uses `ssr: false`; true data confidentiality rests on PostgreSQL RLS policies and server-function `requireSupabaseAuth` verification rather than router guards alone.
3. **Clinical & Legal Readiness:** Independent security review, privacy policy review, and domain wellness-safety verification are recommended prior to opening public beta access.

---

## 8. Responsible Vulnerability Reporting

If you discover a potential security or privacy issue in this repository:

- **Do not** disclose exploit details, credentials, or personal wellness payloads in public issues, pull requests, or commit messages.
- Report findings privately to the repository owner using the repository host's private communication or private security advisory channels (where enabled on the repository).
- Include reproduction steps, affected files or routes, and expected vs. observed impact so the issue can be verified and patched safely before disclosure.
