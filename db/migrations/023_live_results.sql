-- ============================================================================
-- 023_live_results.sql — live match operation and results (remediation
-- batch 6: D2 / N-F02, N-F01, N-F03, A1-16)
--
-- goal_events.unknown_scorer
--   A goal whose scorer isn't known (D2: raising a score offers "לא ידוע").
--   It counts for the score and the standings, never for any player's
--   statistics (scorer_id stays NULL). The CHECK now allows a NULL scorer for
--   an own goal OR an unknown-scorer goal — never silently for a normal goal.
-- goal_events.created_at
--   Order of the goals within a game (the live list, "which goal to remove").
--   Existing goals all get the migration time (their order stays as today).
-- game_results.ended_at
--   When a game was ended on the live screen (or entered as a complete game
--   by an admin). A stale phone can no longer add a goal to an ended game;
--   starting the next game ends the previous one.
-- matches.results_published_at
--   When the results were last published. Kept when an admin reopens the
--   round, so the app can say "awaiting republication" instead of "draft".
--
-- Data: no existing row changes meaning. Existing games get ended_at NULL
-- (the app treats every game but the newest as complete anyway); rounds that
-- are already published get results_published_at from their last
-- status change in the audit log; where none is recorded it stays NULL (no
-- invented date — the app then shows "published" without a date).
--
-- Locking: metadata-only ADD COLUMNs; one CHECK swap on goal_events
-- (validated against the existing rows, which all satisfy it — small table);
-- one UPDATE of the published rounds (a handful of rows).
-- Rollback: db/migrations/023_live_results.down.sql (refuses while
-- unknown-scorer goals exist — those would violate the old CHECK).
-- Idempotent: safe to run more than once.
--     pg_dump -Fc -d <database> -f backup_pre_023.dump
--     psql -d <database> -v ON_ERROR_STOP=1 -1 -f db/migrations/023_live_results.sql
-- ============================================================================

ALTER TABLE goal_events ADD COLUMN IF NOT EXISTS unknown_scorer BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE goal_events DROP CONSTRAINT IF EXISTS goal_events_scorer_unless_own_goal;
ALTER TABLE goal_events
  ADD CONSTRAINT goal_events_scorer_unless_own_goal
  CHECK (own_goal OR unknown_scorer OR scorer_id IS NOT NULL);

ALTER TABLE goal_events ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE game_results ADD COLUMN IF NOT EXISTS ended_at TIMESTAMPTZ;

ALTER TABLE matches ADD COLUMN IF NOT EXISTS results_published_at TIMESTAMPTZ;
UPDATE matches m SET results_published_at =
    (SELECT max(a.created_at) FROM audit_log a
     WHERE a.entity_id = m.id AND a.action = 'admin_update_match'
       AND a.after_value->>'status' = 'stats_published'
       AND a.before_value->>'status' IS DISTINCT FROM 'stats_published')
  WHERE m.status = 'stats_published' AND m.results_published_at IS NULL;
