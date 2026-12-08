BEGIN;

CREATE TABLE enlighten_operational.business_document_archive (
  kind text NOT NULL CHECK (kind IN ('contract','invoice')),
  id text NOT NULL CHECK (id ~ '^[a-f0-9]{64}$'),
  title text NOT NULL,
  reference text NOT NULL DEFAULT '',
  issue_date date,
  source_paths jsonb NOT NULL CHECK (jsonb_typeof(source_paths) = 'array'),
  pages jsonb NOT NULL CHECK (jsonb_typeof(pages) = 'array'),
  preview text,
  imported_by text NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind,id)
);
CREATE INDEX business_document_archive_dates ON enlighten_operational.business_document_archive (kind,issue_date DESC);
ALTER TABLE enlighten_operational.business_document_archive ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.business_document_archive FROM PUBLIC,anon,authenticated;

COMMIT;
