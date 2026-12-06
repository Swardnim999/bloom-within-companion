# Data Synchronization & Local-First Storage

Bloom Within adopts a local-first architecture across core wellness modules so user actions stay responsive offline or on slow mobile networks while converging cleanly with Supabase PostgreSQL when online.

---

## 1. Persistence Architecture Overview

| Domain Module | Storage Key Pattern | Cloud Table | Conflict / Sync Mechanism |
| --- | --- | --- | --- |
| **Journal (`journal-store.ts`)** | `bloom.journal.entries.v1`<br>`bloom.journal.pending_sync.<userId>.v1`<br>`bloom.journal.tombstones.<userId>.v1` | `journal_entries` | Optimistic create/delete, outbox + tombstones, upsert on `(user_id, client_entry_id)`, keyset pagination |
| **Daily Logs, Mood, Symptoms (`daily-log-store.ts`, `mood-store.ts`, `symptoms-store.ts`)** | `bloom.notes.byDay.v1`, `bloom.water.byDay.v1`, `bloom.onPeriod.byDay.v1`, `bloom.mood.byDay.v1`, `bloom.symptoms.byDay.v1`, `bloom.daily_logs.pending_sync.<userId>.v1` | `daily_logs` | Per-date upsert on `(user_id, log_date)` + pending sync queue + month-level hydration cache |
| **Profile & Onboarding (`profile-store.ts`)** | Active profile + pending profile/onboarding keys | `profiles` | Hydrate from Supabase + pending outbox |
| **Settings (`settings-store.ts`)** | `bloom.settings.v1`<br>`bloom.settings.pending_sync.<userId>.v1` | `profiles.settings` (JSONB) | Read/write normalized JSONB settings + pending queue |
| **Nourish (`nourish-store.ts`)** | `bloom.nourish.v1.<userId>`<br>`bloom.nourish.pending_sync.<userId>.v1` | `nourish_preferences`<br>`nourish_plans` | User-scoped local state + upserts on `user_id` and `(user_id, plan_date)` |
| **Move & Flow (`move-session-store.ts`)** | `bloom.move.sessions.v1` | `movement_sessions` | Local user-tagged session log + cloud persistence |
| **Affirmations (`affirmations.ts`)** | `bloom.affirmations.v1.<userId>` | *(Local only)* | Same-day calendar rotation persisted locally per account |

---

## 2. Journal Outbox & Idempotency (`src/lib/journal-store.ts`)

Journal persistence was hardened in Milestone B2 to eliminate duplicate creations, lost offline drafts, and deleted-entry resurrection:

1. **Client-Generated Idempotency (`client_entry_id`):** Every new reflection created via `addJournalEntry()` generates a stable UUID `clientEntryId` before attempting remote persistence.
2. **Schema Constraint:** Migration [`20261027140000_b2_sync_and_schema_parity.sql`](../supabase/migrations/20261027140000_b2_sync_and_schema_parity.sql) adds `client_entry_id TEXT` to `journal_entries` with `UNIQUE (user_id, client_entry_id)`.
3. **Optimistic Write & Quota Rollback:** Entries are written to `bloom.journal.entries.v1` immediately for instant UI feedback. If `localStorage.setItem` throws a storage quota error, local state rolls back cleanly rather than silently succeeding or losing coherence.
4. **Durable Pending Outbox:** Pending creations are recorded in `bloom.journal.pending_sync.${userId}.v1` prior to Supabase upsert (`.upsert(..., { onConflict: "user_id,client_entry_id" })`). Once confirmed by Supabase, the outbox entry is removed and the local cache row is reconciled with the server-assigned row (`id`, `created_at`) without duplication.

---

## 3. Deletion Tombstones & Tombstone-First Drain

Deleting a journal entry while offline or during transient transport failures cannot safely rely on immediate `DELETE` requests alone, because a subsequent cloud hydration could re-fetch the undeleted cloud row and resurrect it.

- **Tombstones:** `deleteJournalEntry()` immediately removes the item locally and records `{ id, clientEntryId, deletedAt }` in `bloom.journal.tombstones.${userId}.v1` when offline or if cloud deletion fails.
- **Hydration Filtering:** `hydrateJournalFromCloud()` filters all fetched cloud rows and `localOnly` rows against `isJournalTombstoned(userId, id, clientEntryId)` before merging into active storage.
- **Tombstone-First Reconciliation:** Inside `syncPendingJournalEntriesToCloud()`:
  1. Single-flight lock (`isSyncingJournal`) prevents overlapping drains in the same tab.
  2. **Step 1 — Process Tombstones First:** Executes remote `DELETE` scoped by `user_id` and `id` / `client_entry_id`, removing each tombstone only on success.
  3. **Step 2 — Process Pending Upserts:** Skips any queued draft that became tombstoned in the meantime (discarding it from the pending outbox), then drains creations in order, halting early if a transport/network error occurs.

---

## 4. Cloud Hydration & Keyset Pagination

- **Draft Preservation During Hydration:** When `hydrateJournalFromCloud()` completes, it retains any existing local entries (`localOnly`) that are neither present in the fetched cloud page (matching `id` or `clientEntryId`) nor tombstoned, sorts descending by timestamp, and triggers `syncPendingJournalEntriesToCloud(userId)`.
- **In-Flight Account Race Guard:** Before committing fetched cloud rows into local state, hydration re-checks `getUserId() === userId` to guarantee stale responses from an earlier session never overwrite a newly signed-in user.
- **Deterministic Keyset Pagination (`fetchOlderJournalEntries`):**
  - Instead of offset/limit queries (which drift when entries are created or deleted), pagination tracks a compound cursor `(createdAt, id)` matching database index `idx_journal_entries_user_created_id ON public.journal_entries (user_id, created_at DESC, id DESC)`.
  - Older pages query `.or("created_at.lt.<cursor>,and(created_at.eq.<cursor>,id.lt.<id>)")` in chunks of `JOURNAL_INITIAL_PAGE_SIZE`.

---

## 5. Multi-User Account Isolation (`src/lib/auth-session-cleanup.ts`)

`handleAuthUserTransition()` runs at app initialization and on auth state transitions in [`src/routes/__root.tsx`](../src/routes/__root.tsx):

- **Same User Refresh / Reconnect:** If `bloom.active_user_id.v1` matches the authenticated `userId`, local caches and pending offline outboxes are **preserved** so offline work is never discarded on reload.
- **Account Switch or Sign-Out:** Switching users or signing out clears all `PROTECTED_DATA_KEYS`, local stores (journal, daily logs, moods, symptoms, profile, settings, nourish, movement sessions, conversation, affirmations), and in-memory pagination/hydration flags before loading the next user's cloud state.

---

## 6. Known Synchronization Limitations

Documented in [`roadmap.md`](../roadmap.md) (Milestones B2 & Polish):

1. **Permanent Client-Error Retries:** Permanent 4xx rejections (e.g., validation/schema failures) remain in the pending outbox until cleared rather than transitioning into a bounded retry / dead-letter state.
2. **Cross-Tab Coordination:** Single-flight locking (`isSyncingJournal`) prevents concurrent sync within one tab, but does not yet use the Web Locks API or `BroadcastChannel` to deduplicate sync across multiple simultaneous browser tabs.
3. **Shared Active Cache Keys:** While Move & Flow sessions (`userId` field), Nourish (`bloom.nourish.v1.<userId>`), Affirmations (`bloom.affirmations.v1.<userId>`), and outboxes are user-tagged or key-scoped, active Journal, Mood, Symptom, Daily Log, and Settings caches still use shared un-prefixed localStorage keys that rely on `handleAuthUserTransition` cleanup for isolation.
4. **Companion Conversation Ephemerality:** Bloom Companion conversation messages are held in session memory/store and are not retained across page reloads.
