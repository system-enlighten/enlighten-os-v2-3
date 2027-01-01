BEGIN;
-- One row per morning run of the agent schedule: when it started and finished, and each agent's outcome.
CREATE TABLE IF NOT EXISTS enlighten_operational.agent_schedule_log(
 id uuid PRIMARY KEY, day date NOT NULL, started timestamptz NOT NULL, finished timestamptz, outcome jsonb NOT NULL DEFAULT '{}'::jsonb);
CREATE INDEX IF NOT EXISTS agent_schedule_log_day ON enlighten_operational.agent_schedule_log(day DESC);
ALTER TABLE enlighten_operational.agent_schedule_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.agent_schedule_log FROM PUBLIC;
COMMIT;
