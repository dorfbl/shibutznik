-- ============================================================================
-- 018_penalties_and_rain_credits.sql — penalty shoot-outs, and rain-out subscription credits
--
-- The scoreline stays the real one (a 1-1 is still 1-1, goals and W-D-L are
-- untouched); penalty_winner_id just names the side that won the shoot-out.
-- Standings: a plain draw is 1 point each, a draw decided on penalties is
-- 2 points to the shoot-out winner and 1 to the loser. Only valid while the
-- game is level — the API clears it whenever the score stops being a draw.
--
-- Idempotent: safe to run more than once.
-- Run as the database owner:
--     psql -d badat_football -f db/migrations/018_penalties_and_rain_credits.sql
-- ============================================================================

ALTER TABLE game_results
  ADD COLUMN IF NOT EXISTS penalty_winner_id UUID REFERENCES teams(id) ON DELETE SET NULL;

-- Subscriptions: what a payment actually covered, so a rain-out can be
-- compensated and a credit is spent once rather than discounting every month.
--   paid_days     how many match days the payment covered (NULL = unpaid)
--   credits_used  credits consumed by that payment (refunded if un-marked)
--   rain_credits  credits granted because days were later removed (rain);
--                 taken back (if still unspent) when a replacement day is added
ALTER TABLE subscription_signups ADD COLUMN IF NOT EXISTS paid_days INTEGER;
ALTER TABLE subscription_signups ADD COLUMN IF NOT EXISTS credits_used INTEGER NOT NULL DEFAULT 0;
ALTER TABLE subscription_signups ADD COLUMN IF NOT EXISTS rain_credits INTEGER NOT NULL DEFAULT 0;
-- Payments recorded before this migration covered the month's current days.
UPDATE subscription_signups s SET paid_days = jsonb_array_length(m.match_dates)
FROM monthly_subscriptions m
WHERE m.id = s.subscription_id AND s.paid AND s.paid_days IS NULL;
