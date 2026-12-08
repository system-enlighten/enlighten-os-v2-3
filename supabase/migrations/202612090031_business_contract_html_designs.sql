BEGIN;

CREATE TABLE IF NOT EXISTS enlighten_operational.business_contract_html_designs (
  kind text NOT NULL DEFAULT 'contract' CHECK (kind = 'contract'),
  document_id text PRIMARY KEY,
  design jsonb NOT NULL CHECK (jsonb_typeof(design) = 'object'),
  FOREIGN KEY (kind,document_id) REFERENCES enlighten_operational.business_document_archive(kind,id)
);

ALTER TABLE enlighten_operational.business_contract_html_designs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.business_contract_html_designs FROM PUBLIC,anon,authenticated;

COMMIT;
