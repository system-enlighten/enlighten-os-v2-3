-- Entries the personal assistant ("Talk to Susie") records for Enlighten and Retina, awaiting Accounts review.
CREATE TABLE IF NOT EXISTS enlighten_operational.assistant_account_entries (
  id uuid PRIMARY KEY,
  request_id uuid NOT NULL UNIQUE,
  company text NOT NULL CHECK (company IN ('Enlighten','Retina')),
  kind text NOT NULL CHECK (kind IN ('expense','purchase','payment','receipt','float','contra')),
  entry_date date NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  mode text NOT NULL CHECK (mode IN ('UPI','Cash','Bank transfer','Card','Float')),
  party text NOT NULL DEFAULT '',
  head text NOT NULL DEFAULT '',
  person text NOT NULL DEFAULT '',
  holder text NOT NULL DEFAULT '',
  project text NOT NULL DEFAULT '',
  narration text NOT NULL DEFAULT '',
  bill text NOT NULL CHECK (bill IN ('attached','pending','none')),
  bill_image text CHECK (bill_image IS NULL OR length(bill_image) <= 4200000),
  status text NOT NULL DEFAULT 'review' CHECK (status IN ('review','posted','rejected')),
  author_email text NOT NULL,
  author_user_id text NOT NULL,
  author_name text NOT NULL,
  review_task_id text,
  bill_task_id text,
  reviewed_by text,
  reviewed_at timestamptz,
  review_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_account_entries_status ON enlighten_operational.assistant_account_entries (status, entry_date DESC);
CREATE INDEX IF NOT EXISTS assistant_account_entries_author ON enlighten_operational.assistant_account_entries (author_user_id, entry_date DESC);
ALTER TABLE enlighten_operational.assistant_account_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.assistant_account_entries FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON enlighten_operational.assistant_account_entries TO service_role;
