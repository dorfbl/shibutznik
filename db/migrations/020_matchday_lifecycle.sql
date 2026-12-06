-- ============================================================================
-- 020_matchday_lifecycle.sql — registration, cancellation, postponement
-- (remediation batch 3)
--
-- registrations.paid_with_credit
--   The seat was paid with a credit (not money). Shown to the player on the
--   ticket and to the admin on cancellation review. Backfilled from the
--   'credit_used' audit entries of rows that are still marked paid.
--
-- registrations.reconfirm_state
--   After a postponement with "ask to reconfirm": pending → confirmed /
--   declined. NULL = no reconfirmation asked. Independent of status and
--   payment (D4).
--
-- matches.previous_match_date / previous_starts_at / previous_location,
-- matches.rescheduled_at, matches.reconfirm_deadline
--   What the round was before its last postponement, when it moved, and the
--   admin's reconfirmation deadline. Nothing is released automatically when
--   the deadline passes; it is only highlighted to the admin.
--
-- notification_log.kind, notification_log.match_id
--   System notifications (standby promotion, postponement, late
--   cancellation) say what they are about, so the inbox can link straight to
--   the round or the payment.
--
-- Locking: metadata-only ADD COLUMNs (brief ACCESS EXCLUSIVE per table) and
-- one UPDATE of the registrations that were paid with a credit.
-- Rollback: db/migrations/020_matchday_lifecycle.down.sql
-- Idempotent: safe to run more than once.
--     pg_dump -Fc -d <database> -f backup_pre_020.dump
--     psql -d <database> -v ON_ERROR_STOP=1 -1 -f db/migrations/020_matchday_lifecycle.sql
-- ============================================================================

ALTER TABLE registrations ADD COLUMN IF NOT EXISTS paid_with_credit BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS reconfirm_state TEXT;
DO $$ BEGIN
  ALTER TABLE registrations ADD CONSTRAINT registrations_reconfirm_state_check
    CHECK (reconfirm_state IN ('pending', 'confirmed', 'declined'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE matches ADD COLUMN IF NOT EXISTS previous_match_date DATE;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS previous_starts_at TIME;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS previous_location TEXT;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS rescheduled_at TIMESTAMPTZ;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS reconfirm_deadline TIMESTAMPTZ;

ALTER TABLE notification_log ADD COLUMN IF NOT EXISTS kind TEXT;
ALTER TABLE notification_log ADD COLUMN IF NOT EXISTS match_id UUID REFERENCES matches(id) ON DELETE SET NULL;

-- Seats paid with a credit before this column existed.
UPDATE registrations r SET paid_with_credit = true
FROM audit_log a
JOIN players p ON p.id = a.entity_id
WHERE a.action = 'credit_used'
  AND a.entity_type = 'player'
  AND a.entity_id = r.player_id
  AND a.after_value->>'matchId' = r.match_id::text
  AND r.payment_confirmed
  AND NOT p.is_monthly_member
  AND NOT r.paid_with_credit;
