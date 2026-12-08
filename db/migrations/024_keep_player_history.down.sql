-- Rollback of 024_keep_player_history.sql: the previous ON DELETE behaviour
-- (deleting a player erases their goals, team places, registrations,
-- standouts and subscription signups, and blanks assists and financial items).
-- No data changed. Idempotent.
--     psql -d <database> -v ON_ERROR_STOP=1 -1 -f db/migrations/024_keep_player_history.down.sql
SET lock_timeout = '5s';
ALTER TABLE goal_events DROP CONSTRAINT IF EXISTS goal_events_scorer_id_fkey;
ALTER TABLE goal_events ADD CONSTRAINT goal_events_scorer_id_fkey FOREIGN KEY (scorer_id) REFERENCES players(id) ON DELETE CASCADE;
ALTER TABLE goal_events DROP CONSTRAINT IF EXISTS goal_events_assist_id_fkey;
ALTER TABLE goal_events ADD CONSTRAINT goal_events_assist_id_fkey FOREIGN KEY (assist_id) REFERENCES players(id) ON DELETE SET NULL;
ALTER TABLE team_players DROP CONSTRAINT IF EXISTS team_players_player_id_fkey;
ALTER TABLE team_players ADD CONSTRAINT team_players_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE;
ALTER TABLE registrations DROP CONSTRAINT IF EXISTS registrations_player_id_fkey;
ALTER TABLE registrations ADD CONSTRAINT registrations_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE;
ALTER TABLE match_standouts DROP CONSTRAINT IF EXISTS match_standouts_player_id_fkey;
ALTER TABLE match_standouts ADD CONSTRAINT match_standouts_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE;
ALTER TABLE subscription_signups DROP CONSTRAINT IF EXISTS subscription_signups_player_id_fkey;
ALTER TABLE subscription_signups ADD CONSTRAINT subscription_signups_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE;
ALTER TABLE financial_items DROP CONSTRAINT IF EXISTS financial_items_player_id_fkey;
ALTER TABLE financial_items ADD CONSTRAINT financial_items_player_id_fkey FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE SET NULL;
