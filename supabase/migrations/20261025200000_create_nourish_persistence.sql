-- ============================================================================
-- Migration: 20261025200000_create_nourish_persistence.sql
-- Description: Create tables for Nourish cloud persistence (Milestone N10)
-- Tables: public.nourish_preferences, public.nourish_plans
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Table: public.nourish_preferences
-- User-scoped dietary preferences, cuisines, cooking time, and allergies.
-- CRITICAL INVARIANT: Allergies are hard safety constraints strictly kept
-- separate from avoided_foods and liked_foods.
-- ----------------------------------------------------------------------------

CREATE TABLE public.nourish_preferences (
  user_id uuid NOT NULL PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  dietary_preference text,
  cuisines text[] NOT NULL DEFAULT '{}',
  liked_foods text[] NOT NULL DEFAULT '{}',
  avoided_foods text[] NOT NULL DEFAULT '{}',
  allergies text[] NOT NULL DEFAULT '{}',
  cooking_time text,
  wellness_goal text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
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

-- Trigger: Automatically maintain updated_at
CREATE TRIGGER update_nourish_preferences_updated_at
  BEFORE UPDATE ON public.nourish_preferences
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();


-- ----------------------------------------------------------------------------
-- 2. Table: public.nourish_plans
-- User-scoped daily meal plans and meal swaps by calendar date.
-- Composite primary key (user_id, plan_date) ensures 1 plan record per day.
-- ----------------------------------------------------------------------------

CREATE TABLE public.nourish_plans (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_date date NOT NULL,
  breakfast jsonb,
  lunch jsonb,
  snack jsonb,
  dinner jsonb,
  swaps jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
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

-- Index: Date lookups and ordering
CREATE INDEX idx_nourish_plans_user_date
  ON public.nourish_plans (user_id, plan_date DESC);

-- Trigger: Automatically maintain updated_at
CREATE TRIGGER update_nourish_plans_updated_at
  BEFORE UPDATE ON public.nourish_plans
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();
