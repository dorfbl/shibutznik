-- Rollback for 020_matchday_lifecycle.sql. Deploy the pre-020 API first.
-- Loses: which seats were paid with a credit, reconfirmation answers, the
-- previous date/place of postponed rounds, and notification kinds.
--     psql -d <database> -v ON_ERROR_STOP=1 -1 -f db/migrations/020_matchday_lifecycle.down.sql
ALTER TABLE notification_log DROP COLUMN IF EXISTS match_id;
ALTER TABLE notification_log DROP COLUMN IF EXISTS kind;
ALTER TABLE matches DROP COLUMN IF EXISTS reconfirm_deadline;
ALTER TABLE matches DROP COLUMN IF EXISTS rescheduled_at;
ALTER TABLE matches DROP COLUMN IF EXISTS previous_location;
ALTER TABLE matches DROP COLUMN IF EXISTS previous_starts_at;
ALTER TABLE matches DROP COLUMN IF EXISTS previous_match_date;
ALTER TABLE registrations DROP CONSTRAINT IF EXISTS registrations_reconfirm_state_check;
ALTER TABLE registrations DROP COLUMN IF EXISTS reconfirm_state;
ALTER TABLE registrations DROP COLUMN IF EXISTS paid_with_credit;
