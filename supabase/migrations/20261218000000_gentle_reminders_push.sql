-- ============================================================================
-- Migration: 20261218000000_gentle_reminders_push.sql
-- Description: Additive schema for Intelligent Wellness Notifications (Phase 1)
--   - public.notification_preferences (single Gentle reminders toggle + timezone)
--   - public.push_subscriptions (user-owned Web Push endpoints & keys)
--   - public.notification_deliveries (privacy-safe delivery deduplication)
-- ============================================================================

-- 1. Single authoritative user preference for Gentle reminders (disabled by default)
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  gentle_reminders_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'notification_preferences'
      AND policyname = 'Users can view their own notification preferences'
  ) THEN
    CREATE POLICY "Users can view their own notification preferences"
      ON public.notification_preferences
      FOR SELECT
      USING (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'notification_preferences'
      AND policyname = 'Users can insert their own notification preferences'
  ) THEN
    CREATE POLICY "Users can insert their own notification preferences"
      ON public.notification_preferences
      FOR INSERT
      WITH CHECK (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'notification_preferences'
      AND policyname = 'Users can update their own notification preferences'
  ) THEN
    CREATE POLICY "Users can update their own notification preferences"
      ON public.notification_preferences
      FOR UPDATE
      USING (auth.uid() = user_id)
      WITH CHECK (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'notification_preferences'
      AND policyname = 'Users can delete their own notification preferences'
  ) THEN
    CREATE POLICY "Users can delete their own notification preferences"
      ON public.notification_preferences
      FOR DELETE
      USING (auth.uid() = user_id);
  END IF;
END $$;

DROP TRIGGER IF EXISTS update_notification_preferences_updated_at ON public.notification_preferences;
CREATE TRIGGER update_notification_preferences_updated_at
  BEFORE UPDATE ON public.notification_preferences
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- 2. User-owned Web Push device subscriptions
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  device_label TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired')),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error_code INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_push_subscriptions_user_endpoint UNIQUE (user_id, endpoint)
);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_active
  ON public.push_subscriptions (user_id, status);

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_endpoint
  ON public.push_subscriptions (endpoint);

CREATE UNIQUE INDEX IF NOT EXISTS uq_push_subscriptions_active_endpoint
  ON public.push_subscriptions (endpoint)
  WHERE status = 'active';

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'push_subscriptions'
      AND policyname = 'Users can view their own push subscriptions'
  ) THEN
    CREATE POLICY "Users can view their own push subscriptions"
      ON public.push_subscriptions
      FOR SELECT
      USING (auth.uid() = user_id);
  END IF;

  -- Push subscription mutations are restricted to trusted server-side validation (service_role)
  -- so direct PostgREST writes cannot bypass endpoint SSRF or key length validation.
  DROP POLICY IF EXISTS "Users can insert their own push subscriptions" ON public.push_subscriptions;
  DROP POLICY IF EXISTS "Users can update their own push subscriptions" ON public.push_subscriptions;
  DROP POLICY IF EXISTS "Users can delete their own push subscriptions" ON public.push_subscriptions;
END $$;

DROP TRIGGER IF EXISTS update_push_subscriptions_updated_at ON public.push_subscriptions;
CREATE TRIGGER update_push_subscriptions_updated_at
  BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- 3. Privacy-safe delivery deduplication & daily cap tracking (stores NO sensitive wellness text)
CREATE TABLE IF NOT EXISTS public.notification_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  local_date DATE NOT NULL,
  category TEXT NOT NULL,
  dedup_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'claimed' CHECK (status IN ('claimed', 'sent', 'failed', 'suppressed')),
  device_count INTEGER NOT NULL DEFAULT 0,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_notification_deliveries_user_dedup UNIQUE (user_id, dedup_key)
);

CREATE INDEX IF NOT EXISTS idx_notification_deliveries_user_date
  ON public.notification_deliveries (user_id, local_date DESC);

ALTER TABLE public.notification_deliveries ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'notification_deliveries'
      AND policyname = 'Users can view their own notification deliveries'
  ) THEN
    CREATE POLICY "Users can view their own notification deliveries"
      ON public.notification_deliveries
      FOR SELECT
      USING (auth.uid() = user_id);
  END IF;

  -- Delivery ledger writes are restricted to trusted server-side operations (service_role).
  -- Drop any legacy authenticated write policies if present.
  DROP POLICY IF EXISTS "Users can insert their own notification deliveries" ON public.notification_deliveries;
  DROP POLICY IF EXISTS "Users can update their own notification deliveries" ON public.notification_deliveries;
  DROP POLICY IF EXISTS "Users can delete their own notification deliveries" ON public.notification_deliveries;
END $$;

REVOKE ALL ON public.notification_preferences FROM anon;
REVOKE ALL ON public.push_subscriptions FROM anon;
REVOKE ALL ON public.notification_deliveries FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.push_subscriptions FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.notification_deliveries FROM authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_preferences TO authenticated, service_role;
GRANT SELECT ON public.push_subscriptions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO service_role;
GRANT SELECT ON public.notification_deliveries TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notification_deliveries TO service_role;

-- Atomic endpoint ownership transfer & subscription claim (service_role only)
CREATE OR REPLACE FUNCTION public.claim_push_subscription(
  p_user_id UUID,
  p_endpoint TEXT,
  p_p256dh TEXT,
  p_auth TEXT,
  p_device_label TEXT DEFAULT NULL,
  p_timezone TEXT DEFAULT 'UTC'
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Serialize concurrent claims for the same browser push endpoint
  PERFORM pg_advisory_xact_lock(hashtext(p_endpoint));

  INSERT INTO public.notification_preferences (user_id, gentle_reminders_enabled, timezone)
  VALUES (p_user_id, TRUE, COALESCE(NULLIF(trim(p_timezone), ''), 'UTC'))
  ON CONFLICT (user_id) DO UPDATE
    SET gentle_reminders_enabled = TRUE,
        timezone = COALESCE(NULLIF(trim(p_timezone), ''), public.notification_preferences.timezone),
        updated_at = now();

  -- Revoke any previous account's active ownership of this shared-device endpoint
  UPDATE public.push_subscriptions
  SET status = 'revoked',
      updated_at = now()
  WHERE endpoint = p_endpoint
    AND user_id <> p_user_id
    AND status = 'active';

  INSERT INTO public.push_subscriptions (
    user_id, endpoint, p256dh, auth, device_label, status, last_seen_at, last_error_code
  )
  VALUES (
    p_user_id, p_endpoint, p_p256dh, p_auth, p_device_label, 'active', now(), NULL
  )
  ON CONFLICT (user_id, endpoint) DO UPDATE
    SET p256dh = EXCLUDED.p256dh,
        auth = EXCLUDED.auth,
        device_label = EXCLUDED.device_label,
        status = 'active',
        last_seen_at = now(),
        last_error_code = NULL,
        updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.claim_push_subscription(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_push_subscription(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
