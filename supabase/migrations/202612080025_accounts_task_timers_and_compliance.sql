BEGIN;

ALTER TABLE enlighten_operational.accounts_recurring_tasks
  DROP CONSTRAINT IF EXISTS accounts_recurring_tasks_kind_check,
  DROP CONSTRAINT IF EXISTS accounts_recurring_tasks_status_check,
  ADD COLUMN IF NOT EXISTS timer_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS worked_seconds integer NOT NULL DEFAULT 0 CHECK (worked_seconds >= 0),
  ADD CONSTRAINT accounts_recurring_tasks_kind_check CHECK (kind IN ('payroll','petty','report','3b','2b','r1','gst-3b')),
  ADD CONSTRAINT accounts_recurring_tasks_status_check CHECK (status IN ('Ready','In Progress','Paused','Completed'));

UPDATE enlighten_operational.accounts_recurring_tasks
  SET status='Paused'
  WHERE status='In Progress' AND timer_started_at IS NULL;

COMMIT;
