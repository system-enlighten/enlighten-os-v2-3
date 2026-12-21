CREATE TABLE IF NOT EXISTS enlighten_operational.sales_mockup_requests (
  id uuid PRIMARY KEY,
  enquiry_id text NOT NULL REFERENCES enlighten_operational.marketing_records(id),
  version uuid NOT NULL,
  details jsonb NOT NULL CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS sales_mockup_requests_enquiry
  ON enlighten_operational.sales_mockup_requests (enquiry_id, created_at DESC);

ALTER TABLE enlighten_operational.sales_mockup_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.sales_mockup_requests FROM PUBLIC;
