-- ============================================================================
-- 024_keep_player_history.sql — removing a player never erases match history
-- (remediation batch 7, decision of 2026-12-08)
--
-- Until now deleting a player cascaded into their goals (goal_events.scorer_id
-- ON DELETE CASCADE), team places, registrations, standouts and subscription
-- signups, and blanked their assists and financial items (SET NULL). Stored
-- game scores stayed, so a deleted scorer turned a recorded game into one with
-- missing goal records.
--
-- The app now archives a player with history (status 'inactive') instead of
-- deleting them, and refuses a permanent delete when any history exists. This
-- migration is the database's own guard behind that rule: the history
-- references become ON DELETE NO ACTION, so a DELETE of a player who still has
-- goals, assists, team places, registrations, standouts, subscription signups
-- or financial items fails instead of erasing or blanking them.
--
-- Unchanged on purpose (personal data with no historical meaning, or already
-- kept with a snapshot): push devices, notification inbox rows, notes, join
-- answers, memberships (CASCADE); audit_log.actor_id, notification senders,
-- financial_items.resolved_by (SET NULL — every delete is itself logged with
-- the player's name). Deleting a whole organization still works: its cascade
-- removes the history rows in the same statement, and NO ACTION is checked at
-- the end of the statement.
--
-- Locking: each constraint is re-added NOT VALID (brief lock, no scan) and then
-- validated (SHARE UPDATE EXCLUSIVE on the referencing table: reads and writes
-- continue). Existing rows already satisfy every constraint. No data changed.
-- Rollback: db/migrations/024_keep_player_history.down.sql
-- Idempotent: safe to run more than once.
--     pg_dump -Fc -d <database> -f backup_pre_024.dump
--     psql -d <database> -v ON_ERROR_STOP=1 -1 -f db/migrations/024_keep_player_history.sql
-- ============================================================================

SET lock_timeout = '5s';

ALTER TABLE goal_events DROP CONSTRAINT IF EXISTS goal_events_scorer_id_fkey;
ALTER TABLE goal_events ADD CONSTRAINT goal_events_scorer_id_fkey
  FOREIGN KEY (scorer_id) REFERENCES players(id) ON DELETE NO ACTION NOT VALID;
ALTER TABLE goal_events DROP CONSTRAINT IF EXISTS goal_events_assist_id_fkey;
ALTER TABLE goal_events ADD CONSTRAINT goal_events_assist_id_fkey
  FOREIGN KEY (assist_id) REFERENCES players(id) ON DELETE NO ACTION NOT VALID;
ALTER TABLE team_players DROP CONSTRAINT IF EXISTS team_players_player_id_fkey;
ALTER TABLE team_players ADD CONSTRAINT team_players_player_id_fkey
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE NO ACTION NOT VALID;
ALTER TABLE registrations DROP CONSTRAINT IF EXISTS registrations_player_id_fkey;
ALTER TABLE registrations ADD CONSTRAINT registrations_player_id_fkey
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE NO ACTION NOT VALID;
ALTER TABLE match_standouts DROP CONSTRAINT IF EXISTS match_standouts_player_id_fkey;
ALTER TABLE match_standouts ADD CONSTRAINT match_standouts_player_id_fkey
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE NO ACTION NOT VALID;
ALTER TABLE subscription_signups DROP CONSTRAINT IF EXISTS subscription_signups_player_id_fkey;
ALTER TABLE subscription_signups ADD CONSTRAINT subscription_signups_player_id_fkey
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE NO ACTION NOT VALID;
ALTER TABLE financial_items DROP CONSTRAINT IF EXISTS financial_items_player_id_fkey;
ALTER TABLE financial_items ADD CONSTRAINT financial_items_player_id_fkey
  FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE NO ACTION NOT VALID;

ALTER TABLE goal_events VALIDATE CONSTRAINT goal_events_scorer_id_fkey;
ALTER TABLE goal_events VALIDATE CONSTRAINT goal_events_assist_id_fkey;
ALTER TABLE team_players VALIDATE CONSTRAINT team_players_player_id_fkey;
ALTER TABLE registrations VALIDATE CONSTRAINT registrations_player_id_fkey;
ALTER TABLE match_standouts VALIDATE CONSTRAINT match_standouts_player_id_fkey;
ALTER TABLE subscription_signups VALIDATE CONSTRAINT subscription_signups_player_id_fkey;
ALTER TABLE financial_items VALIDATE CONSTRAINT financial_items_player_id_fkey;
