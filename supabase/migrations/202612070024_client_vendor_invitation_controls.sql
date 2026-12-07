BEGIN;
ALTER TABLE enlighten_operational.vendor_schedule_invitations
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS access_revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS mail_sent_at timestamptz;
COMMIT;
