-- ============================================================================
-- 019_integrity_guards.sql — data-integrity guards (remediation batch 1)
--
-- game_results.created_at
--   When a game was started. Lets the API recognise a second "kick-off" for
--   the same pairing a few seconds after the first (two phones, a double tap,
--   a retried request) and return the existing game instead of a duplicate.
--
-- registrations.held_on_standby
--   Set when an admin explicitly moves a player to standby. The automatic
--   queue never seats a held registration on its own; it stays where the
--   admin put it until an admin moves it again (add, reorder, replace, status
--   change) or the player re-registers after leaving.
--
-- Idempotent: safe to run more than once.
-- Run as the database owner:
--     psql -d <database> -f db/migrations/019_integrity_guards.sql
-- ============================================================================

ALTER TABLE game_results ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS held_on_standby BOOLEAN NOT NULL DEFAULT false;
