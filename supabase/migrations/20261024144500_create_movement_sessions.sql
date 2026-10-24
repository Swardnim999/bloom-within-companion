CREATE TABLE public.movement_sessions (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_session_id text NOT NULL,
  activity_id text NOT NULL,
  activity_name text NOT NULL,
  category text,
  duration_seconds integer NOT NULL CHECK (duration_seconds > 0),
  completed_at timestamptz NOT NULL,
  session_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_movement_sessions_user_client_id UNIQUE (user_id, client_session_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.movement_sessions TO authenticated;
GRANT ALL ON public.movement_sessions TO service_role;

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

CREATE INDEX idx_movement_sessions_user_date
  ON public.movement_sessions (user_id, session_date DESC);

CREATE INDEX idx_movement_sessions_user_completed
  ON public.movement_sessions (user_id, completed_at DESC);

CREATE TRIGGER update_movement_sessions_updated_at
  BEFORE UPDATE ON public.movement_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();
