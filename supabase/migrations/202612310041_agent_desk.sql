BEGIN;
CREATE TABLE IF NOT EXISTS enlighten_operational.agent_runs(
 id uuid PRIMARY KEY, member_id text NOT NULL, scope text NOT NULL, agent text NOT NULL,
 brief text NOT NULL, started timestamptz NOT NULL DEFAULT now(), finished timestamptz,
 status text NOT NULL DEFAULT 'Running', report jsonb, review text, reviewed_at timestamptz, parent_id uuid, daily date);
CREATE UNIQUE INDEX IF NOT EXISTS agent_daily ON enlighten_operational.agent_runs(member_id,scope,agent,daily) WHERE daily IS NOT NULL;
CREATE INDEX IF NOT EXISTS agent_history ON enlighten_operational.agent_runs(member_id,scope,started DESC);
CREATE TABLE IF NOT EXISTS enlighten_operational.agent_contact_log(
 id uuid PRIMARY KEY,ref text NOT NULL,member_id text NOT NULL,day date NOT NULL,note text NOT NULL,follow date,created timestamptz DEFAULT now());
ALTER TABLE enlighten_operational.agent_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE enlighten_operational.agent_contact_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.agent_runs,enlighten_operational.agent_contact_log FROM PUBLIC;
COMMIT;
