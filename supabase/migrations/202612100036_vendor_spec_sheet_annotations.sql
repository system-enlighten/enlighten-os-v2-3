ALTER TABLE enlighten_operational.vendor_schedule_invitations
  ADD COLUMN IF NOT EXISTS spec_sheet_review jsonb NOT NULL DEFAULT '{}'::jsonb;
