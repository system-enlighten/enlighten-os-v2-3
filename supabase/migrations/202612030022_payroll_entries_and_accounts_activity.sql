BEGIN;

CREATE TABLE enlighten_operational.payroll_attendance_entries (
  record_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_row_number integer,
  cells jsonb NOT NULL CHECK (jsonb_typeof(cells)='object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX payroll_attendance_entries_id
  ON enlighten_operational.payroll_attendance_entries ((cells->>'id'));

CREATE TABLE enlighten_operational.accounts_task_activity (
  record_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_row_number integer,
  cells jsonb NOT NULL CHECK (jsonb_typeof(cells)='object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX accounts_task_activity_id
  ON enlighten_operational.accounts_task_activity ((cells->>'id'));
CREATE INDEX accounts_task_activity_user_task
  ON enlighten_operational.accounts_task_activity ((cells->>'userId'),(cells->>'taskId'),record_id DESC);

ALTER TABLE enlighten_operational.payroll_attendance_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE enlighten_operational.accounts_task_activity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON enlighten_operational.payroll_attendance_entries,enlighten_operational.accounts_task_activity FROM PUBLIC,anon,authenticated;

COMMIT;
