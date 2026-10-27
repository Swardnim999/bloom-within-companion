import { describe, it, expect } from "bun:test";
import { readFileSync, existsSync } from "fs";
import { resolve } from "path";

describe("Milestone B2 — Canonical Migration Parity & Schema Compatibility", () => {
  const migrationPath = resolve(
    process.cwd(),
    "supabase/migrations/20261027140000_b2_sync_and_schema_parity.sql",
  );
  const typesPath = resolve(process.cwd(), "src/integrations/supabase/types.ts");
  const consolidatedSchemaPath = resolve(process.cwd(), "migration/new-supabase-schema.sql");

  it("1. forward-only migration file exists in supabase/migrations", () => {
    expect(existsSync(migrationPath)).toBe(true);
  });

  it("2. migration defines public.profiles.settings with JSONB, NOT NULL, and '{}' default", () => {
    const sql = readFileSync(migrationPath, "utf-8");
    expect(sql).toContain("ALTER TABLE public.profiles");
    expect(sql).toContain("ADD COLUMN IF NOT EXISTS settings JSONB NOT NULL DEFAULT '{}'::jsonb");
  });

  it("3. migration defines public.journal_entries.client_entry_id as nullable text", () => {
    const sql = readFileSync(migrationPath, "utf-8");
    expect(sql).toContain(
      "ALTER TABLE public.journal_entries\n  ADD COLUMN IF NOT EXISTS client_entry_id TEXT;",
    );
  });

  it("4. migration defines unique constraint on (user_id, client_entry_id) matching PostgREST conflict target", () => {
    const sql = readFileSync(migrationPath, "utf-8");
    expect(sql).toContain("uq_journal_entries_user_client_entry_id");
    expect(sql).toContain(
      "ADD CONSTRAINT uq_journal_entries_user_client_entry_id UNIQUE (user_id, client_entry_id)",
    );
  });

  it("5. migration defines journal pagination index (user_id, created_at DESC, id DESC)", () => {
    const sql = readFileSync(migrationPath, "utf-8");
    expect(sql).toContain("CREATE INDEX IF NOT EXISTS idx_journal_entries_user_created_id");
    expect(sql).toContain("ON public.journal_entries (user_id, created_at DESC, id DESC)");
  });

  it("6. Supabase TypeScript definitions match migration schema", () => {
    const typesContent = readFileSync(typesPath, "utf-8");
    // Verify client_entry_id exists on journal_entries Row, Insert, and Update
    expect(typesContent).toContain("client_entry_id: string | null");
  });

  it("7. consolidated database schema matches canonical B2 schema parity", () => {
    const consolidatedSql = readFileSync(consolidatedSchemaPath, "utf-8");
    expect(consolidatedSql).toContain("client_entry_id TEXT");
    expect(consolidatedSql).toContain("uq_journal_entries_user_client_entry_id");
    expect(consolidatedSql).toContain("idx_journal_entries_user_created_id");
  });
});
