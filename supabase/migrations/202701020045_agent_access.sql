BEGIN;
-- Extra agents a team member may use beyond their department's default agents. One row per person and agent.
-- Additive only: no existing table or record changes. Removing a row takes the extra access away.
CREATE TABLE IF NOT EXISTS enlighten_operational.agent_access(
 member_id text NOT NULL, agent text NOT NULL, granted_by text NOT NULL, granted_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(member_id,agent));
ALTER TABLE enlighten_operational.agent_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.agent_access FROM PUBLIC;
COMMIT;
