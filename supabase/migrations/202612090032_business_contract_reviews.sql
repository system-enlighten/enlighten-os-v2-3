BEGIN;

CREATE TABLE IF NOT EXISTS enlighten_operational.business_contract_reviews (
  kind text NOT NULL DEFAULT 'contract' CHECK (kind = 'contract'),
  document_id text PRIMARY KEY,
  project_id text,
  outcome text NOT NULL CHECK (outcome IN ('proposal','final','not-proceeded')),
  note text NOT NULL DEFAULT '' CHECK (length(note)<=1000),
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (outcome <> 'final' OR project_id IS NOT NULL),
  FOREIGN KEY (kind,document_id) REFERENCES enlighten_operational.business_document_archive(kind,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS business_contract_reviews_one_final
  ON enlighten_operational.business_contract_reviews(project_id)
  WHERE outcome='final';
ALTER TABLE enlighten_operational.business_contract_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.business_contract_reviews FROM PUBLIC,anon,authenticated;

COMMIT;
