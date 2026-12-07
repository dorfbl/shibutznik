-- ============================================================================
-- Correction proposal (NOT APPLIED): one credit lost when the round "מחזור 3"
-- (a07baea3-f2d6-4cdb-b75c-14143d2093c7, dated 23.9.2026, never played: still
-- "teams_draft", 0 pitches/teams/games) was deleted on 23.10.2026, before
-- round deletion restored credits (decision D10, Batch 4).
--
-- Evidence (production, read-only, 2026-12-07) — see docs/REMEDIATION.md,
-- "Lost October credits":
--   שי סימקוביץ (bdc16866-…) credits 2 → 1: `credit_used` 4.10.2026 06:00:51
--     for this round (audit d9add44d-…); the registration 2cba50bd-… went
--     standby → cancelled → standby with the credit, and was deleted with the
--     round. No restore, no grant linked to it. Later: +1 `credit_granted`
--     22.10.2026 for another round (unrelated); manual edit 4.12.2026 2 → 1
--     (reason not recorded). Current balance: 1.
--   דור פייבל (49fd1f89-…) credits 1 → 0: `credit_used` 27.9.2026 05:30 for
--     this round; restored by hand 27.9.2026 08:53 (0 → 1). Already
--     compensated → NOT part of this correction.
--
-- Run ONLY after approval, in one transaction, after `pg_dump -Fc`:
--     psql -d badat_football -v ON_ERROR_STOP=1 -1 -f db/corrections/2026-12-credit-machzor3.sql
-- Idempotent: a second run finds its own audit entry and changes nothing.
-- Guarded: aborts (nothing changed) if the balance is no longer the reviewed
-- value (1) — re-review in that case instead of forcing it.
-- ============================================================================
SET lock_timeout = '3s';
DO $$
DECLARE
  v_player uuid := 'bdc16866-9356-415c-8e9f-f4052ef7ae8a';
  v_org uuid := '70058f3e-a92d-406a-b96b-4fbbd88c8283';
  v_key text := 'credit-restore:machzor3:2026-10-23:bdc16866';
  v_credits int;
BEGIN
  IF EXISTS (SELECT 1 FROM audit_log WHERE org_id = v_org AND action = 'credit_correction'
             AND entity_id = v_player AND after_value->>'correction' = v_key) THEN
    RAISE NOTICE 'already applied — nothing changed';
    RETURN;
  END IF;
  -- The original consumption must still be on record.
  IF NOT EXISTS (SELECT 1 FROM audit_log WHERE id = 'd9add44d-cb21-4bdf-92b7-6d4871f20b76'
                 AND action = 'credit_used' AND entity_id = v_player
                 AND after_value->>'matchId' = 'a07baea3-f2d6-4cdb-b75c-14143d2093c7') THEN
    RAISE EXCEPTION 'original credit_used record not found — aborting';
  END IF;
  SELECT credits INTO v_credits FROM players WHERE id = v_player AND org_id = v_org FOR UPDATE;
  IF v_credits IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'balance is % (reviewed: 1) — re-review before correcting', v_credits;
  END IF;
  UPDATE players SET credits = credits + 1 WHERE id = v_player AND org_id = v_org;
  INSERT INTO audit_log (org_id, actor_id, action, entity_type, entity_id, before_value, after_value)
  VALUES (v_org, NULL, 'credit_correction', 'player', v_player,
          jsonb_build_object('credits', v_credits),
          jsonb_build_object('credits', v_credits + 1, 'correction', v_key,
            'reason', 'זיכוי שנוצל למחזור 3 (23.9.2026) שנמחק ב־23.10.2026 לפני שמחיקה החזירה זיכויים',
            'matchId', 'a07baea3-f2d6-4cdb-b75c-14143d2093c7',
            'creditUsedAudit', 'd9add44d-cb21-4bdf-92b7-6d4871f20b76'));
  RAISE NOTICE 'credit restored: % → %', v_credits, v_credits + 1;
END $$;
