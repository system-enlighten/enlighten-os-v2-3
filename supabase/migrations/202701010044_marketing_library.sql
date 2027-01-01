CREATE TABLE IF NOT EXISTS enlighten_operational.marketing_library (
 id text PRIMARY KEY, title text NOT NULL, filename text NOT NULL,
 pdf bytea NOT NULL CHECK (octet_length(pdf) BETWEEN 1 AND 2400000),
 member_id text NOT NULL, member_email text NOT NULL, member_name text NOT NULL,
 shared boolean NOT NULL DEFAULT false, version integer NOT NULL DEFAULT 0,
 changed_at timestamptz, changed_by text
);
ALTER TABLE enlighten_operational.marketing_library ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.marketing_library FROM PUBLIC, anon, authenticated;
