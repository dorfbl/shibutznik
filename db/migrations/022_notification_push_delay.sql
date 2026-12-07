-- ============================================================================
-- 022_notification_push_delay.sql — calmer queue notices before lineups
-- (remediation batch 4 follow-up, decision of 2026-12-07)
--
-- notification_log.push_after
--   For seat changes before lineups are published, the in-app notice is
--   written at once but its push waits until push_after. If the player's seat
--   flips back within that window (someone cancels and someone else joins a
--   minute later) the pending notice is withdrawn and nothing is pushed.
-- notification_log.pushed_at
--   When the delayed push was sent. The sender claims a row with
--   `UPDATE … WHERE pushed_at IS NULL`, so each push goes out at most once.
--
-- Locking: two metadata-only ADD COLUMNs and one small partial index (all
-- existing rows have push_after NULL, so it is empty). No data changed.
-- Rollback: db/migrations/022_notification_push_delay.down.sql
-- Idempotent: safe to run more than once.
--     pg_dump -Fc -d <database> -f backup_pre_022.dump
--     psql -d <database> -v ON_ERROR_STOP=1 -1 -f db/migrations/022_notification_push_delay.sql
-- ============================================================================

ALTER TABLE notification_log ADD COLUMN IF NOT EXISTS push_after TIMESTAMPTZ;
ALTER TABLE notification_log ADD COLUMN IF NOT EXISTS pushed_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS notification_log_push_due
  ON notification_log (push_after) WHERE push_after IS NOT NULL AND pushed_at IS NULL;
