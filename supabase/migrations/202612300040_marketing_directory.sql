BEGIN;
ALTER TABLE enlighten_operational.marketing_records DROP CONSTRAINT marketing_records_kind_check,
 ADD CONSTRAINT marketing_records_kind_check CHECK(kind IN ('Case study','Relationship','Enquiry','Directory'));
CREATE UNIQUE INDEX IF NOT EXISTS directory_link_idx ON enlighten_operational.marketing_records ((details->>'projectId'),(details->>'contactId')) WHERE kind='Directory' AND details->>'contactId'<>'';
COMMIT;
