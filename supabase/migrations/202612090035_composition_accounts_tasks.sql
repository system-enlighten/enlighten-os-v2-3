BEGIN;

ALTER TABLE enlighten_operational.accounts_recurring_tasks
  DROP CONSTRAINT IF EXISTS accounts_recurring_tasks_kind_check,
  ADD CONSTRAINT accounts_recurring_tasks_kind_check
    CHECK (kind IN ('payroll','petty','report','3b','2b','r1','gst-3b','machine-attendance','cmp-08','gstr-4'));

UPDATE enlighten_operational.accounts_recurring_tasks
  SET status='Paused',
      worked_seconds=worked_seconds+COALESCE(GREATEST(0,FLOOR(EXTRACT(epoch FROM (CURRENT_TIMESTAMP-timer_started_at))))::int,0),
      timer_started_at=NULL
  WHERE kind IN ('r1','gst-3b','3b') AND status='In Progress';

COMMIT;
