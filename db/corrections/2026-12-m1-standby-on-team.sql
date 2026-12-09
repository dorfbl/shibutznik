-- ============================================================================
-- M1 correction (prepared in Batch 8, NOT applied): one historical
-- registration is "standby" while the player holds a team place.
--
-- Round of 29.7.2026 (results published), registration
-- fae058d5-f16f-4fee-8f4c-a78fffa0772e: status standby, payment confirmed,
-- requested_at moved to 16.10.2026 (a later "move to standby", before such
-- moves released team places — Batch 3), on team לבן (מגרש בכיר), with one
-- assist recorded in that round. The assist and the team place say the player
-- played, so the registration is set back to "attending". Nothing else is
-- changed: team, goals, assists, scores, standings and payments stay as they
-- are (standings don't depend on the registration row).
--
-- Safe to run more than once; refuses if the row is no longer in the reviewed
-- state, or if the participation evidence (team place AND a goal or assist
-- recorded for the player in that round) is missing. Changes only this one
-- row's status/held flag — never payment, credit, requested_at, team, goals
-- or standings. One transaction. Approved in principle 2026-12-08; optional
-- release step (docs/PRODUCTION_RELEASE_PLAN.md §5). Run only when scheduled:
--     psql -d badat_football -v ON_ERROR_STOP=1 -1 -f db/corrections/2026-12-m1-standby-on-team.sql
-- ============================================================================
DO $$
DECLARE r record; contributions int;
BEGIN
  SELECT reg.id, reg.status, reg.held_on_standby, reg.org_id, reg.player_id, reg.match_id, m.status AS round_status,
         EXISTS (SELECT 1 FROM team_players tp JOIN teams t ON t.id = tp.team_id JOIN pitches p ON p.id = t.pitch_id
                 WHERE p.match_id = reg.match_id AND tp.player_id = reg.player_id) AS on_team
    INTO r
    FROM registrations reg JOIN matches m ON m.id = reg.match_id
   WHERE reg.id = 'fae058d5-f16f-4fee-8f4c-a78fffa0772e'
   FOR UPDATE OF reg;
  IF NOT FOUND THEN RAISE EXCEPTION 'registration not found — nothing changed'; END IF;
  IF r.status = 'attending' AND EXISTS (SELECT 1 FROM audit_log WHERE action = 'data_correction' AND entity_id = r.id) THEN
    RAISE NOTICE 'already applied — nothing changed'; RETURN;
  END IF;
  IF r.status <> 'standby' OR NOT r.on_team OR r.round_status <> 'stats_published' THEN
    RAISE EXCEPTION 'row is not in the reviewed state (status %, on team %, round %) — nothing changed', r.status, r.on_team, r.round_status;
  END IF;
  -- Evidence that the player took part: a goal or an assist in that round.
  SELECT count(*) INTO contributions
    FROM goal_events g JOIN game_results gr ON gr.id = g.game_id JOIN pitches p ON p.id = gr.pitch_id
   WHERE p.match_id = r.match_id AND (g.scorer_id = r.player_id OR g.assist_id = r.player_id);
  IF contributions = 0 THEN
    RAISE EXCEPTION 'no goal or assist recorded for the player in that round — participation not confirmed, nothing changed';
  END IF;
  UPDATE registrations SET status = 'attending', held_on_standby = false WHERE id = r.id AND status = 'standby';
  INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
  VALUES (r.org_id, NULL, 'data_correction', 'registration', r.id,
          jsonb_build_object('status', 'standby', 'held_on_standby', r.held_on_standby),
          jsonb_build_object('status', 'attending', 'evidence_goals_or_assists', contributions, 'reason', 'M1: on a team with an assist recorded in this round; standby left over from an old move (Batch 8 review)'));
  RAISE NOTICE 'M1 corrected: registration % → attending', r.id;
END $$;
