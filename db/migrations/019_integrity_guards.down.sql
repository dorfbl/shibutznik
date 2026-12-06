-- Rollback for 019_integrity_guards.sql.
-- Drops only what 019 added. Loses: idempotency keys (harmless) and which
-- standby registrations were explicitly held by an admin (the queue would
-- then be free to re-seat them, as before 019). Deploy the pre-019 API first,
-- or the current API will fail on the missing columns.
--     psql -d <database> -v ON_ERROR_STOP=1 -1 -f db/migrations/019_integrity_guards.down.sql
DROP INDEX IF EXISTS game_results_pitch_client_key;
DROP INDEX IF EXISTS goal_events_game_client_key;
ALTER TABLE game_results DROP COLUMN IF EXISTS client_key;
ALTER TABLE goal_events DROP COLUMN IF EXISTS client_key;
ALTER TABLE registrations DROP COLUMN IF EXISTS held_on_standby;
