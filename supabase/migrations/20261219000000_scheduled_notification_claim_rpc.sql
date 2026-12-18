-- ============================================================================
-- Migration: 20261219000000_scheduled_notification_claim_rpc.sql
-- Description: Atomic server-side notification delivery claim RPC & durable
--   scheduler cursor state for Phase 2.
--   - Serializes concurrent claims per user across all local dates and timezones.
--   - Enforces 5/day local-date ceiling and global 90-minute minimum spacing.
--   - Rechecks user opt-in consent and active push subscriptions atomically.
--   - Persists durable scheduler pagination cursor across Worker restarts.
--   - Restricted strictly to service_role.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.notification_scheduler_state (
  id TEXT PRIMARY KEY DEFAULT 'default' CHECK (id = 'default'),
  last_user_id UUID,
  last_run_at TIMESTAMPTZ,
  last_completed_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.notification_scheduler_state ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.notification_scheduler_state FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_scheduler_state TO service_role;

CREATE OR REPLACE FUNCTION public.claim_notification_delivery(
  p_user_id UUID,
  p_local_date DATE,
  p_category TEXT,
  p_dedup_key TEXT,
  p_device_count INTEGER DEFAULT 1,
  p_max_daily INTEGER DEFAULT 5,
  p_min_spacing_minutes INTEGER DEFAULT 90,
  p_now TIMESTAMPTZ DEFAULT now()
)
RETURNS TABLE (
  claimed BOOLEAN,
  delivery_id UUID,
  reason TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_enabled BOOLEAN;
  v_active_subs INTEGER;
  v_daily_count INTEGER;
  v_last_delivery TIMESTAMPTZ;
  v_inserted_id UUID;
BEGIN
  -- Serialize concurrent claims per user across all categories, dates, and timezone changes
  PERFORM pg_advisory_xact_lock(hashtext('notif_user:' || p_user_id::text));

  -- 1. Recheck explicit user consent
  SELECT np.gentle_reminders_enabled
    INTO v_enabled
    FROM public.notification_preferences np
   WHERE np.user_id = p_user_id;

  IF COALESCE(v_enabled, FALSE) = FALSE THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 'opted_out'::TEXT;
    RETURN;
  END IF;

  -- 2. Recheck active device subscriptions owned by this user
  SELECT count(*)::INTEGER
    INTO v_active_subs
    FROM public.push_subscriptions ps
   WHERE ps.user_id = p_user_id
     AND ps.status = 'active';

  IF COALESCE(v_active_subs, 0) = 0 THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 'no_active_subscriptions'::TEXT;
    RETURN;
  END IF;

  -- 3. Enforce daily ceiling per local calendar date (5/day max, not a quota)
  SELECT count(*)::INTEGER
    INTO v_daily_count
    FROM public.notification_deliveries nd
   WHERE nd.user_id = p_user_id
     AND nd.local_date = p_local_date
     AND nd.status IN ('claimed', 'sent');

  IF COALESCE(v_daily_count, 0) >= p_max_daily THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 'daily_cap_reached'::TEXT;
    RETURN;
  END IF;

  -- 4. Enforce minimum spacing across ALL local dates and timezone boundaries (90 minutes)
  SELECT max(COALESCE(nd.sent_at, nd.created_at))
    INTO v_last_delivery
    FROM public.notification_deliveries nd
   WHERE nd.user_id = p_user_id
     AND nd.status IN ('claimed', 'sent');

  IF v_last_delivery IS NOT NULL
     AND v_last_delivery > (p_now - make_interval(mins => p_min_spacing_minutes)) THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 'min_spacing'::TEXT;
    RETURN;
  END IF;

  -- 5. Atomically insert delivery claim
  BEGIN
    INSERT INTO public.notification_deliveries (
      user_id, local_date, category, dedup_key, status, device_count, created_at
    )
    VALUES (
      p_user_id, p_local_date, p_category, p_dedup_key, 'claimed', GREATEST(p_device_count, 1), p_now
    )
    RETURNING id INTO v_inserted_id;
  EXCEPTION WHEN unique_violation THEN
    RETURN QUERY SELECT FALSE, NULL::UUID, 'duplicate_claim'::TEXT;
    RETURN;
  END;

  RETURN QUERY SELECT TRUE, v_inserted_id, 'claimed'::TEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_notification_delivery(UUID, DATE, TEXT, TEXT, INTEGER, INTEGER, INTEGER, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_delivery(UUID, DATE, TEXT, TEXT, INTEGER, INTEGER, INTEGER, TIMESTAMPTZ) TO service_role;
