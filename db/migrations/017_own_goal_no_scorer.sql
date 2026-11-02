-- ============================================================================
-- 017_own_goal_no_scorer.sql — an own goal records only the team it counts for
--
-- Recording an own goal used to mean picking the player who put it in their
-- own net, which nobody enjoys doing to a teammate. Now an own goal stores
-- just the team it is credited to (team_id) and no scorer; regular goals
-- still always have one (enforced below). Own goals recorded earlier keep
-- their scorer.
--
-- Idempotent: safe to run more than once.
-- Run as the database owner:
--     psql -d badat_football -f db/migrations/017_own_goal_no_scorer.sql
-- ============================================================================

BEGIN;

ALTER TABLE goal_events ALTER COLUMN scorer_id DROP NOT NULL;

ALTER TABLE goal_events DROP CONSTRAINT IF EXISTS goal_events_scorer_unless_own_goal;
ALTER TABLE goal_events
  ADD CONSTRAINT goal_events_scorer_unless_own_goal
  CHECK (own_goal OR scorer_id IS NOT NULL);

COMMIT;
