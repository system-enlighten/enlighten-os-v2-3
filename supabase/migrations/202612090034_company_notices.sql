BEGIN;

CREATE TABLE IF NOT EXISTS enlighten_operational.company_notices (
  id uuid PRIMARY KEY,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 140),
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 4000),
  effective_on date NOT NULL,
  action_due_on date CHECK (action_due_on >= effective_on),
  show_office_policy boolean NOT NULL DEFAULT false,
  published_by text NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE enlighten_operational.company_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.company_notices FROM PUBLIC, anon, authenticated;

COMMIT;
