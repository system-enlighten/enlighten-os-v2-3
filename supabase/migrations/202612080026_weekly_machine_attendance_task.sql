BEGIN;

ALTER TABLE enlighten_operational.accounts_recurring_tasks
  DROP CONSTRAINT IF EXISTS accounts_recurring_tasks_kind_check,
  ADD CONSTRAINT accounts_recurring_tasks_kind_check
    CHECK (kind IN ('payroll','petty','report','3b','2b','r1','gst-3b','machine-attendance'));

COMMIT;
