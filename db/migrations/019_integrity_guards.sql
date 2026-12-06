-- ============================================================================
-- 019_integrity_guards.sql — data-integrity guards (remediation batch 1)
--
-- game_results.client_key, goal_events.client_key
--   Idempotency keys sent by the live screen for "start game" and "goal".
--   A retried or double-sent request with the same key returns the row that
--   was already created instead of creating a second one. Unique per pitch
--   (games) and per game (goals); NULL for rows from before this migration
--   and for rows entered by admins, which partial indexes ignore.
--
-- registrations.held_on_standby
--   Set when an admin explicitly moves a player to standby. The automatic
--   queue never seats a held registration on its own; it stays where the
--   admin put it until an admin moves it again (add, reorder, replace, status
--   change) or the player re-registers after leaving.
--
-- Locking: ADD COLUMN with a constant default is metadata-only on PG 11+
-- (no table rewrite) but takes a brief ACCESS EXCLUSIVE lock per table.
-- The two partial unique indexes start empty (every existing client_key is
-- NULL), so building them is instant. Verified on a copy of production data:
-- see docs/REMEDIATION.md, "Migration 019 verification".
--
-- Rollback: db/migrations/019_integrity_guards.down.sql
-- Idempotent: safe to run more than once.
-- Run as the database owner, after a backup:
--     pg_dump -Fc -d <database> -f backup_pre_019.dump
--     psql -d <database> -v ON_ERROR_STOP=1 -1 -f db/migrations/019_integrity_guards.sql
-- ============================================================================

ALTER TABLE game_results ADD COLUMN IF NOT EXISTS client_key TEXT;
ALTER TABLE goal_events ADD COLUMN IF NOT EXISTS client_key TEXT;
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS held_on_standby BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS game_results_pitch_client_key
  ON game_results (pitch_id, client_key) WHERE client_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS goal_events_game_client_key
  ON goal_events (game_id, client_key) WHERE client_key IS NOT NULL;
