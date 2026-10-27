-- ============================================================================
-- Bloom Within: Complete Initial Database Schema for New Supabase Project
-- Source of truth: supabase/migrations/* and drizzle/migrations/*
-- Target environment: New, clean Supabase Project
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Helper Functions
-- ----------------------------------------------------------------------------

-- Function: Automatically maintain updated_at timestamps on row updates
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- Function: Automatically provision public.profiles when an auth user registers
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'display_name', ''))
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

-- Security hardening: revoke direct client execution on trigger functions
REVOKE EXECUTE ON FUNCTION public.update_updated_at_column() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;


-- ----------------------------------------------------------------------------
-- 2. Table: public.profiles
-- Includes base schema and settings JSONB (from drizzle/migrations/0000_add_profile_settings.sql)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  dob DATE,
  last_period DATE,
  cycle_length TEXT,
  period_length TEXT,
  goals TEXT[] NOT NULL DEFAULT '{}',
  reminders TEXT,
  onboarding_complete BOOLEAN NOT NULL DEFAULT false,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Permissions
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;

-- Row Level Security
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own profile"
  ON public.profiles FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own profile"
  ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own profile"
  ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own profile"
  ON public.profiles FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Triggers for profiles
CREATE OR REPLACE TRIGGER profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();


-- ----------------------------------------------------------------------------
-- 3. Table: public.daily_logs
-- Includes base schema and water_glasses (from supabase/migrations/20260707140841_*.sql)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.daily_logs (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  log_date DATE NOT NULL,
  mood TEXT,
  symptoms TEXT[] NOT NULL DEFAULT '{}',
  notes TEXT NOT NULL DEFAULT '',
  on_period BOOLEAN NOT NULL DEFAULT false,
  water_glasses INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, log_date)
);

-- Permissions
GRANT SELECT, INSERT, UPDATE, DELETE ON public.daily_logs TO authenticated;
GRANT ALL ON public.daily_logs TO service_role;

-- Row Level Security
ALTER TABLE public.daily_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own daily logs"
  ON public.daily_logs FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own daily logs"
  ON public.daily_logs FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own daily logs"
  ON public.daily_logs FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own daily logs"
  ON public.daily_logs FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Triggers for daily_logs
CREATE OR REPLACE TRIGGER update_daily_logs_updated_at
  BEFORE UPDATE ON public.daily_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();


-- ----------------------------------------------------------------------------
-- 4. Table: public.journal_entries
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.journal_entries (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_entry_id TEXT,
  mood TEXT,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_journal_entries_user_client_entry_id UNIQUE (user_id, client_entry_id)
);

-- Permissions
GRANT SELECT, INSERT, UPDATE, DELETE ON public.journal_entries TO authenticated;
GRANT ALL ON public.journal_entries TO service_role;

-- Row Level Security
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own journal entries"
  ON public.journal_entries FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own journal entries"
  ON public.journal_entries FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own journal entries"
  ON public.journal_entries FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own journal entries"
  ON public.journal_entries FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Indexes for journal_entries
CREATE INDEX IF NOT EXISTS journal_entries_user_created_idx
  ON public.journal_entries (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_journal_entries_user_created_id
  ON public.journal_entries (user_id, created_at DESC, id DESC);

-- Triggers for journal_entries
CREATE OR REPLACE TRIGGER update_journal_entries_updated_at
  BEFORE UPDATE ON public.journal_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();


-- ----------------------------------------------------------------------------
-- 5. Table: public.movement_sessions
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.movement_sessions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_session_id TEXT NOT NULL,
  activity_id TEXT NOT NULL,
  activity_name TEXT NOT NULL,
  category TEXT,
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds > 0),
  completed_at TIMESTAMPTZ NOT NULL,
  session_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_movement_sessions_user_client_id UNIQUE (user_id, client_session_id)
);

-- Permissions
GRANT SELECT, INSERT, UPDATE, DELETE ON public.movement_sessions TO authenticated;
GRANT ALL ON public.movement_sessions TO service_role;

-- Row Level Security
ALTER TABLE public.movement_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own movement sessions"
  ON public.movement_sessions FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own movement sessions"
  ON public.movement_sessions FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own movement sessions"
  ON public.movement_sessions FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own movement sessions"
  ON public.movement_sessions FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Indexes for movement_sessions
CREATE INDEX IF NOT EXISTS idx_movement_sessions_user_date
  ON public.movement_sessions (user_id, session_date DESC);

CREATE INDEX IF NOT EXISTS idx_movement_sessions_user_completed
  ON public.movement_sessions (user_id, completed_at DESC);

-- Triggers for movement_sessions
CREATE OR REPLACE TRIGGER update_movement_sessions_updated_at
  BEFORE UPDATE ON public.movement_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();


-- ----------------------------------------------------------------------------
-- 6. Table: public.nourish_preferences
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.nourish_preferences (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  dietary_preference TEXT,
  cuisines TEXT[] NOT NULL DEFAULT '{}',
  liked_foods TEXT[] NOT NULL DEFAULT '{}',
  avoided_foods TEXT[] NOT NULL DEFAULT '{}',
  allergies TEXT[] NOT NULL DEFAULT '{}',
  cooking_time TEXT,
  wellness_goal TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Permissions
GRANT SELECT, INSERT, UPDATE, DELETE ON public.nourish_preferences TO authenticated;
GRANT ALL ON public.nourish_preferences TO service_role;

-- Row Level Security
ALTER TABLE public.nourish_preferences ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own nourish preferences"
  ON public.nourish_preferences FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own nourish preferences"
  ON public.nourish_preferences FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own nourish preferences"
  ON public.nourish_preferences FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own nourish preferences"
  ON public.nourish_preferences FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Triggers for nourish_preferences
CREATE OR REPLACE TRIGGER update_nourish_preferences_updated_at
  BEFORE UPDATE ON public.nourish_preferences
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();


-- ----------------------------------------------------------------------------
-- 7. Table: public.nourish_plans
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.nourish_plans (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_date DATE NOT NULL,
  breakfast JSONB,
  lunch JSONB,
  snack JSONB,
  dinner JSONB,
  swaps JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, plan_date)
);

-- Permissions
GRANT SELECT, INSERT, UPDATE, DELETE ON public.nourish_plans TO authenticated;
GRANT ALL ON public.nourish_plans TO service_role;

-- Row Level Security
ALTER TABLE public.nourish_plans ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own nourish plans"
  ON public.nourish_plans FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own nourish plans"
  ON public.nourish_plans FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own nourish plans"
  ON public.nourish_plans FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own nourish plans"
  ON public.nourish_plans FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

-- Indexes for nourish_plans
CREATE INDEX IF NOT EXISTS idx_nourish_plans_user_date
  ON public.nourish_plans (user_id, plan_date DESC);

-- Triggers for nourish_plans
CREATE OR REPLACE TRIGGER update_nourish_plans_updated_at
  BEFORE UPDATE ON public.nourish_plans
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();
