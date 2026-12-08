BEGIN;

ALTER TABLE enlighten_operational.hr_offer_letters ADD COLUMN kind text NOT NULL DEFAULT 'offer'
  CHECK (kind IN ('offer','experience'));

COMMIT;
