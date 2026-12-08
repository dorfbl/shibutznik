-- ============================================================================
-- 025_cash_vs_subscription.sql — a seat covered by the monthly subscription is
-- never mistaken for money received (remediation batch 8, decision of
-- 2026-12-08: "subscription lapse").
--
-- Until now registrations.payment_confirmed meant both "an admin received a
-- payment" and "covered by the subscription". When a member lapsed at the
-- payment deadline their seat stayed "paid": the payments screen listed them
-- as having paid cash, and deleting the round recorded a refund for money
-- that was never received.
--
--   registrations.paid_cash   true only when an admin confirmed an actual
--                             payment for this round (never set by the
--                             subscription and never by a credit).
--   financial_items.kind      + 'double_payment': a player paid for a round
--                             and then paid the month's subscription that
--                             covers it — for the admin to review (no
--                             automatic refund or credit).
--
-- Backfill (evidence only): a confirmed, non-credit registration is marked
-- paid_cash when the activity log shows an admin approving its payment
-- ('payment_confirmed', or 'admin_update_registration' turning
-- payment_confirmed from false to true). Nothing else is inferred.
--
-- Locking: one metadata-only column add; one UPDATE of the matching rows; the
-- CHECK is replaced NOT VALID then validated. Idempotent.
-- Rollback: db/migrations/025_cash_vs_subscription.down.sql
-- ============================================================================
SET lock_timeout = '5s';

ALTER TABLE registrations ADD COLUMN IF NOT EXISTS paid_cash BOOLEAN NOT NULL DEFAULT false;

UPDATE registrations r SET paid_cash = true
WHERE r.payment_confirmed AND NOT r.paid_with_credit AND NOT r.paid_cash
  AND EXISTS (
    SELECT 1 FROM audit_log a
    WHERE a.entity_id = r.id
      AND (a.action = 'payment_confirmed'
           OR (a.action = 'admin_update_registration'
               AND (a.after_value->>'payment_confirmed') = 'true'
               AND (a.before_value->>'payment_confirmed') = 'false'))
  );

ALTER TABLE financial_items DROP CONSTRAINT IF EXISTS financial_items_kind_check;
ALTER TABLE financial_items ADD CONSTRAINT financial_items_kind_check
  CHECK (kind IN ('deleted_round_payment', 'double_payment')) NOT VALID;
ALTER TABLE financial_items VALIDATE CONSTRAINT financial_items_kind_check;
