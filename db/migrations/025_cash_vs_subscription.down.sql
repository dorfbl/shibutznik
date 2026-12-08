-- Rollback of 025_cash_vs_subscription.sql. Refuses while 'double_payment'
-- review items exist (resolve or remove them first). Idempotent.
--     psql -d <database> -v ON_ERROR_STOP=1 -1 -f db/migrations/025_cash_vs_subscription.down.sql
SET lock_timeout = '5s';
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM financial_items WHERE kind = 'double_payment') THEN
    RAISE EXCEPTION 'double_payment items exist — resolve or remove them before rolling back 025';
  END IF;
END $$;
ALTER TABLE financial_items DROP CONSTRAINT IF EXISTS financial_items_kind_check;
ALTER TABLE financial_items ADD CONSTRAINT financial_items_kind_check CHECK (kind IN ('deleted_round_payment'));
ALTER TABLE registrations DROP COLUMN IF EXISTS paid_cash;
