-- Rollback for 022_notification_push_delay.sql. Deploy the pre-022 API first.
-- Loses only the delayed-push bookkeeping (pending delayed pushes are not sent).
--     psql -d <database> -v ON_ERROR_STOP=1 -1 -f db/migrations/022_notification_push_delay.down.sql
DROP INDEX IF EXISTS notification_log_push_due;
ALTER TABLE notification_log DROP COLUMN IF EXISTS pushed_at;
ALTER TABLE notification_log DROP COLUMN IF EXISTS push_after;
