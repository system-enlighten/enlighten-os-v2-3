BEGIN;

CREATE TABLE enlighten_operational.hr_offer_letters (
  id uuid PRIMARY KEY,
  version uuid NOT NULL,
  draft jsonb NOT NULL CHECK (jsonb_typeof(draft) = 'object'),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE enlighten_operational.hr_offer_letters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.hr_offer_letters FROM PUBLIC, anon, authenticated;

COMMIT;
