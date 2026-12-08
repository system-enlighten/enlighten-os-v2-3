BEGIN;

CREATE TABLE IF NOT EXISTS enlighten_operational.business_contract_page_layouts (
  kind text NOT NULL DEFAULT 'contract' CHECK (kind = 'contract'),
  document_id text NOT NULL,
  page_number integer NOT NULL CHECK (page_number BETWEEN 1 AND 80),
  image text NOT NULL CHECK (length(image) <= 100000 AND image ~ '^data:image/jpeg;base64,/9j/[A-Za-z0-9+/]+=*$'),
  complete_layout boolean NOT NULL DEFAULT false,
  PRIMARY KEY (document_id,page_number),
  FOREIGN KEY (kind,document_id) REFERENCES enlighten_operational.business_document_archive(kind,id)
);

ALTER TABLE enlighten_operational.business_contract_page_layouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.business_contract_page_layouts FROM PUBLIC,anon,authenticated;

COMMIT;
