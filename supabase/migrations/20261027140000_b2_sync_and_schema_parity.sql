-- ============================================================================
-- Migration: 20261027140000_b2_sync_and_schema_parity.sql
-- Description: Milestone B2 schema parity, journal idempotency key, and keyset index
-- ============================================================================

-- 1. Ensure profiles.settings exists with JSONB type, NOT NULL constraint, and empty object default
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS settings JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 2. Add nullable client-generated idempotency key to journal_entries
ALTER TABLE public.journal_entries
  ADD COLUMN IF NOT EXISTS client_entry_id TEXT;

-- 3. Add unique constraint on (user_id, client_entry_id) for idempotent upserts.
-- In PostgreSQL, standard UNIQUE constraints allow multiple NULLs, so historical
-- entries without a client_entry_id remain completely unaffected.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'uq_journal_entries_user_client_entry_id'
      AND conrelid = 'public.journal_entries'::regclass
  ) THEN
    ALTER TABLE public.journal_entries
      ADD CONSTRAINT uq_journal_entries_user_client_entry_id UNIQUE (user_id, client_entry_id);
  END IF;
END $$;

-- 4. Compound index for keyset pagination on (user_id, created_at DESC, id DESC)
-- Aligns with fetchOlderJournalEntries keyset ordering and prevents heap re-sorts.
CREATE INDEX IF NOT EXISTS idx_journal_entries_user_created_id
  ON public.journal_entries (user_id, created_at DESC, id DESC);
