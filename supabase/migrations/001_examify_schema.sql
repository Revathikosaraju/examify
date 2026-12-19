-- EXAMIFY PostgreSQL / Supabase Reference Migration
-- Mirrors src/db/schema.ts with Row Level Security (RLS) policy guidance.
-- Note: In the live AI Studio Cloud SQL deployment, Drizzle manages schema push via src/db/schema.ts.

CREATE TABLE IF NOT EXISTS institutions (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS profiles (
  id SERIAL PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  avatar_url TEXT,
  institution_id INTEGER REFERENCES institutions(id) ON DELETE SET NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'examiner', 'candidate')) DEFAULT 'candidate',
  department TEXT NOT NULL DEFAULT '',
  student_code TEXT NOT NULL DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable RLS on all sensitive tables when deploying to Supabase directly:
-- ALTER TABLE private_answer_keys ENABLE ROW LEVEL SECURITY;
-- (No candidate SELECT policy is ever granted on private_answer_keys.)
--
-- ALTER TABLE exam_versions ENABLE ROW LEVEL SECURITY;
-- (Examiners/admins only for private_keys_json; candidates read questions via SECURITY DEFINER RPC.)
