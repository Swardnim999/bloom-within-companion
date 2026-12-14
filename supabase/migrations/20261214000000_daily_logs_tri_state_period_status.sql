-- ============================================================================
-- Migration: 20261214000000_daily_logs_tri_state_period_status.sql
-- Description: Add nullable tri-state period_status (true | false | null) to
--              public.daily_logs plus a BEFORE INSERT OR UPDATE compatibility
--              trigger for legacy on_period-only clients.
--
-- Semantics of period_status:
--   TRUE  = User explicitly recorded bleeding ("On my period")
--   FALSE = User explicitly recorded "Not today" (suppresses cycle estimate)
--   NULL  = Unrecorded or cleared ("Use cycle estimate"; follows cycle model)
--
-- Unavoidable ambiguity in legacy boolean-only clients:
--   Older clients write only `on_period` (NOT NULL DEFAULT false) and omit
--   `period_status`.
--   - Legacy inserts with `on_period = false` cannot be distinguished from
--     unrelated mood/hydration/symptom/note check-ins, so `period_status` stays
--     NULL (never fabricating an explicit FALSE record).
--   - Legacy updates changing `on_period` from true -> false without sending
--     `period_status` clear stale `period_status = TRUE` back to NULL rather
--     than leaving TRUE/false skew or guessing between "Not today" vs cleared.
--
-- Deployment ordering, backward compatibility & rollback:
--   1. Apply this migration BEFORE deploying the updated application bundle.
--      Existing clients writing only `on_period` remain compatible via the
--      BEFORE INSERT OR UPDATE compatibility trigger.
--   2. Deploy the updated application bundle, which dual-writes `on_period` and
--      `period_status` (`true | false | null`) and hydrates tri-state safely.
--   3. Rollback: If reverting the application bundle, RETAIN this additive
--      `period_status` column (and trigger) in Postgres so existing explicit
--      FALSE overrides and cleared NULL records are not destroyed.
-- ============================================================================

ALTER TABLE public.daily_logs
  ADD COLUMN IF NOT EXISTS period_status BOOLEAN DEFAULT NULL;

COMMENT ON COLUMN public.daily_logs.period_status IS
  'Tri-state daily period status: TRUE = recorded bleeding, FALSE = explicit Not today override, NULL = unrecorded / follow cycle estimate.';

-- Preserve all previously confirmed positive bleeding records
UPDATE public.daily_logs
SET period_status = TRUE
WHERE on_period = true
  AND period_status IS NULL;

-- Synchronize legacy on_period-only writes and new dual-writes without recursion.
-- Runs SECURITY INVOKER so existing RLS policies on public.daily_logs apply identically.
CREATE OR REPLACE FUNCTION public.sync_daily_logs_period_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.period_status IS TRUE AND NEW.on_period IS NOT TRUE THEN
      NEW.on_period := true;
    ELSIF NEW.on_period IS TRUE AND NEW.period_status IS NULL THEN
      -- Legacy boolean-only positive bleeding insert
      NEW.period_status := true;
    ELSIF NEW.period_status IS NOT TRUE AND NEW.on_period IS TRUE THEN
      -- Ensure on_period matches explicit FALSE period_status
      NEW.on_period := false;
    END IF;
    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  IF NEW.period_status IS DISTINCT FROM OLD.period_status THEN
    -- Updated client wrote period_status explicitly; keep on_period consistent
    NEW.on_period := (NEW.period_status IS TRUE);
    RETURN NEW;
  END IF;

  -- Legacy client changed only on_period without touching period_status
  IF NEW.on_period IS DISTINCT FROM OLD.on_period THEN
    IF NEW.on_period IS TRUE THEN
      NEW.period_status := true;
    ELSIF NEW.period_status IS TRUE THEN
      -- Legacy client turned bleeding off: clear stale TRUE to NULL without guessing FALSE
      NEW.period_status := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS sync_daily_logs_period_status_trg ON public.daily_logs;

CREATE TRIGGER sync_daily_logs_period_status_trg
  BEFORE INSERT OR UPDATE ON public.daily_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_daily_logs_period_status();
