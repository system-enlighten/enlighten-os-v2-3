BEGIN;
CREATE TABLE IF NOT EXISTS enlighten_operational.marketing_performance (
 plan text PRIMARY KEY, version integer NOT NULL DEFAULT 0, ledger jsonb NOT NULL DEFAULT '{}'
);
ALTER TABLE enlighten_operational.marketing_performance ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.marketing_performance FROM PUBLIC, anon, authenticated;
INSERT INTO enlighten_operational.marketing_performance(plan) VALUES ('2027') ON CONFLICT DO NOTHING;
COMMIT;
