BEGIN;
CREATE TABLE enlighten_operational.vendor_schedule_invitations (
  id uuid PRIMARY KEY, project_id text NOT NULL, email text NOT NULL, vendor text NOT NULL,
  expires timestamptz NOT NULL, status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','in progress','revision','submitted','approved','rejected','revoked')),
  items jsonb NOT NULL CHECK (jsonb_typeof(items)='array'), unavailable jsonb NOT NULL DEFAULT '[]'
    CHECK (jsonb_typeof(unavailable)='array'), feedback text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vendor_schedule_project ON enlighten_operational.vendor_schedule_invitations(project_id,updated_at);
CREATE TABLE enlighten_operational.vendor_schedule_products (
  invitation_id uuid NOT NULL REFERENCES enlighten_operational.vendor_schedule_invitations(id) ON DELETE CASCADE,
  product_id text NOT NULL, item_id text NOT NULL, record jsonb NOT NULL CHECK (jsonb_typeof(record)='object'),
  PRIMARY KEY(invitation_id,product_id)
);
ALTER TABLE enlighten_operational.vendor_schedule_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE enlighten_operational.vendor_schedule_products ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.vendor_schedule_invitations,enlighten_operational.vendor_schedule_products FROM PUBLIC, anon, authenticated;
COMMIT;
