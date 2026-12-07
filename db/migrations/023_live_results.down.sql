-- Rollback for 023_live_results.sql. Deploy the pre-023 API first.
-- Refuses (nothing changed) while unknown-scorer goals exist: the old CHECK
-- would reject them. Decide first whether to name their scorers or remove
-- them (each removal lowers that game's score by one).
--     psql -d <database> -v ON_ERROR_STOP=1 -1 -f db/migrations/023_live_results.down.sql
DO $$
DECLARE found boolean := false;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'goal_events' AND column_name = 'unknown_scorer') THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM goal_events WHERE unknown_scorer)' INTO found;
  END IF;
  IF found THEN
    RAISE EXCEPTION 'unknown-scorer goals exist — resolve them before rolling back 023';
  END IF;
END $$;
ALTER TABLE goal_events DROP CONSTRAINT IF EXISTS goal_events_scorer_unless_own_goal;
ALTER TABLE goal_events ADD CONSTRAINT goal_events_scorer_unless_own_goal CHECK (own_goal OR scorer_id IS NOT NULL);
ALTER TABLE goal_events DROP COLUMN IF EXISTS unknown_scorer;
ALTER TABLE goal_events DROP COLUMN IF EXISTS created_at;
ALTER TABLE game_results DROP COLUMN IF EXISTS ended_at;
ALTER TABLE matches DROP COLUMN IF EXISTS results_published_at;
