-- Rollback for 021_payments_subscriptions.sql. Deploy the pre-021 API first.
-- Loses: subscription payment deadlines and change-over records, which
-- membership a payment replaced, notification de-duplication keys, and any
-- open financial items from deleted rounds (export them first:
--     \copy (SELECT * FROM financial_items) TO 'financial_items.csv' CSV HEADER ).
--     psql -d <database> -v ON_ERROR_STOP=1 -1 -f db/migrations/021_payments_subscriptions.down.sql
DROP TABLE IF EXISTS financial_items;
DROP INDEX IF EXISTS notification_log_dedupe;
ALTER TABLE notification_log DROP COLUMN IF EXISTS dedupe_key;
ALTER TABLE notification_log DROP COLUMN IF EXISTS subscription_id;
ALTER TABLE subscription_signups DROP COLUMN IF EXISTS member_before_paid;
ALTER TABLE monthly_subscriptions DROP COLUMN IF EXISTS transition_summary;
ALTER TABLE monthly_subscriptions DROP COLUMN IF EXISTS transition_at;
ALTER TABLE monthly_subscriptions DROP COLUMN IF EXISTS payment_deadline;
