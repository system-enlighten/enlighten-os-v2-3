BEGIN;

CREATE TABLE IF NOT EXISTS enlighten_operational.business_contract_artwork (
  document_id text NOT NULL REFERENCES enlighten_operational.business_contract_html_designs(document_id) ON DELETE CASCADE,
  page_number integer NOT NULL CHECK (page_number BETWEEN 1 AND 80),
  artwork text NOT NULL CHECK (length(artwork) <= 2900000 AND artwork ~ '^data:image/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$'),
  logos jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(logos)='array'),
  PRIMARY KEY (document_id,page_number)
);
ALTER TABLE enlighten_operational.business_contract_artwork ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.business_contract_artwork FROM PUBLIC,anon,authenticated;

COMMIT;
