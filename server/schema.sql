BEGIN;

CREATE TABLE IF NOT EXISTS public.users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique_idx
  ON public.users (LOWER(email));

CREATE TABLE IF NOT EXISTS public.collections (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.saved_requests (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  collection TEXT NOT NULL DEFAULT 'Default',
  method TEXT NOT NULL,
  url TEXT NOT NULL,
  headers JSONB NOT NULL DEFAULT '{}'::jsonb,
  query_params JSONB NOT NULL DEFAULT '{}'::jsonb,
  body JSONB,
  user_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.request_history (
  id SERIAL PRIMARY KEY,
  method VARCHAR(10) NOT NULL,
  url TEXT NOT NULL,
  status_code INTEGER,
  response_time_ms INTEGER,
  created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT NOW(),
  request_headers JSONB NOT NULL DEFAULT '{}'::jsonb,
  query_params JSONB NOT NULL DEFAULT '{}'::jsonb,
  request_body JSONB,
  response_headers JSONB NOT NULL DEFAULT '{}'::jsonb,
  response_body JSONB,
  user_id INTEGER
);

CREATE TABLE IF NOT EXISTS public.environments (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  variables JSONB NOT NULL DEFAULT '{}'::jsonb,
  user_id INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS environments_user_name_unique_idx
  ON public.environments (user_id, LOWER(name));

ALTER TABLE public.saved_requests
  ADD COLUMN IF NOT EXISTS folder_path TEXT,
  ADD COLUMN IF NOT EXISTS body_type TEXT NOT NULL DEFAULT 'json',
  ADD COLUMN IF NOT EXISTS body_data JSONB,
  ADD COLUMN IF NOT EXISTS "authorization" JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS pre_request_script TEXT,
  ADD COLUMN IF NOT EXISTS test_script TEXT,
  ADD COLUMN IF NOT EXISTS tests JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.request_history
  ADD COLUMN IF NOT EXISTS request_headers JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS query_params JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS request_body JSONB,
  ADD COLUMN IF NOT EXISTS response_headers JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS response_body JSONB,
  ADD COLUMN IF NOT EXISTS user_id INTEGER;

ALTER TABLE public.saved_requests
  ADD COLUMN IF NOT EXISTS example_status_code INTEGER,
  ADD COLUMN IF NOT EXISTS example_status_text TEXT,
  ADD COLUMN IF NOT EXISTS example_response_time_ms INTEGER,
  ADD COLUMN IF NOT EXISTS example_response_headers JSONB,
  ADD COLUMN IF NOT EXISTS example_response_body JSONB,
  ADD COLUMN IF NOT EXISTS example_created_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS user_id INTEGER;

ALTER TABLE public.collections DROP CONSTRAINT IF EXISTS collections_name_key;

CREATE UNIQUE INDEX IF NOT EXISTS collections_user_name_unique_idx
  ON public.collections (user_id, LOWER(name));

CREATE INDEX IF NOT EXISTS collections_user_id_idx
  ON public.collections (user_id);

CREATE INDEX IF NOT EXISTS saved_requests_user_id_idx
  ON public.saved_requests (user_id);

CREATE INDEX IF NOT EXISTS request_history_user_id_idx
  ON public.request_history (user_id);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'collections_user_id_fkey'
      AND conrelid = 'public.collections'::regclass
  ) THEN
    ALTER TABLE public.collections
      ADD CONSTRAINT collections_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users (id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'saved_requests_user_id_fkey'
      AND conrelid = 'public.saved_requests'::regclass
  ) THEN
    ALTER TABLE public.saved_requests
      ADD CONSTRAINT saved_requests_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users (id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'request_history_user_id_fkey'
      AND conrelid = 'public.request_history'::regclass
  ) THEN
    ALTER TABLE public.request_history
      ADD CONSTRAINT request_history_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users (id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'environments_user_id_fkey'
      AND conrelid = 'public.environments'::regclass
  ) THEN
    ALTER TABLE public.environments
      ADD CONSTRAINT environments_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users (id);
  END IF;
END $$;

INSERT INTO public.collections (name, user_id)
VALUES ('Default', NULL)
ON CONFLICT (LOWER(name)) DO NOTHING;

INSERT INTO public.collections (name, user_id)
SELECT DISTINCT COALESCE(NULLIF(BTRIM(collection), ''), 'Default'), NULL
FROM public.saved_requests
ON CONFLICT (LOWER(name)) DO NOTHING;

COMMIT;
