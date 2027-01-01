ALTER TABLE enlighten_operational.marketing_library ADD COLUMN IF NOT EXISTS cover_png bytea CHECK (octet_length(cover_png) <= 150000);
