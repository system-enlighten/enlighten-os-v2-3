BEGIN;

CREATE TABLE enlighten_operational.accounts_schedule (
  id text PRIMARY KEY CHECK (id='accounts'),
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings)='object')
);

CREATE TABLE enlighten_operational.accounts_recurring_tasks (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('payroll','petty','report','3b','2b')),
  title text NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  reminder_date date NOT NULL,
  due_date date NOT NULL,
  owner_id text,
  status text NOT NULL DEFAULT 'Ready' CHECK (status IN ('Ready','In Progress','Completed')),
  started_at timestamptz,
  started_by text,
  completed_at timestamptz,
  completed_by text,
  notes text NOT NULL DEFAULT '',
  supplier_bills jsonb NOT NULL DEFAULT '[]',
  report jsonb,
  reminder_delivery text NOT NULL DEFAULT 'pending' CHECK (reminder_delivery IN ('pending','sending','sent','failed','uncertain')),
  report_delivery text NOT NULL DEFAULT 'pending' CHECK (report_delivery IN ('pending','sending','sent','failed','uncertain')),
  reminder_attempt_date date,
  emailed_at timestamptz,
  shared_at timestamptz
);

CREATE INDEX accounts_recurring_tasks_due ON enlighten_operational.accounts_recurring_tasks (due_date DESC);
ALTER TABLE enlighten_operational.accounts_schedule ENABLE ROW LEVEL SECURITY;
ALTER TABLE enlighten_operational.accounts_recurring_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.accounts_schedule,enlighten_operational.accounts_recurring_tasks FROM PUBLIC,anon,authenticated;

COMMIT;
