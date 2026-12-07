-- ============================================================================
-- 021_payments_subscriptions.sql — payments, credits and the subscription
-- month change-over (remediation batch 4, decision D3)
--
-- monthly_subscriptions.payment_deadline
--   Set when a month is published. Until it passes, publishing a new month
--   changes nobody's membership (D3). At the deadline, members who have not
--   paid for this month (or a later published one) become one-time players.
-- monthly_subscriptions.transition_at / transition_summary
--   When the deadline change-over ran, and whom it affected. The change-over
--   claims the row with `UPDATE … WHERE transition_at IS NULL`, so it runs
--   exactly once even across restarts or two API processes.
--
-- subscription_signups.member_before_paid
--   Whether the player was already a member when this payment was marked.
--   Un-marking the payment before the deadline restores exactly that, so an
--   accidental tap never removes a membership the player had anyway.
--
-- notification_log.subscription_id, notification_log.dedupe_key
--   Payment and subscription notices say which month they are about. A
--   notice with a dedupe key exists at most once per club (unique index):
--   retries, refreshes and concurrent requests cannot create a second copy.
--
-- financial_items
--   Money that needs an admin decision but whose registration no longer
--   exists — today only cash payments on a deleted round. Never refunded
--   automatically; resolved once (resolved_at) with a note.
--
-- Locking: metadata-only ADD COLUMNs (brief ACCESS EXCLUSIVE per table), one
-- new table, one partial unique index on notification_log (built on existing
-- rows — all dedupe keys are NULL, so it is instant). No data is changed.
-- players.credits already has CHECK (credits >= 0) from the base schema.
-- Rollback: db/migrations/021_payments_subscriptions.down.sql
-- Idempotent: safe to run more than once.
--     pg_dump -Fc -d <database> -f backup_pre_021.dump
--     psql -d <database> -v ON_ERROR_STOP=1 -1 -f db/migrations/021_payments_subscriptions.sql
-- ============================================================================

ALTER TABLE monthly_subscriptions ADD COLUMN IF NOT EXISTS payment_deadline TIMESTAMPTZ;
ALTER TABLE monthly_subscriptions ADD COLUMN IF NOT EXISTS transition_at TIMESTAMPTZ;
ALTER TABLE monthly_subscriptions ADD COLUMN IF NOT EXISTS transition_summary JSONB;

ALTER TABLE subscription_signups ADD COLUMN IF NOT EXISTS member_before_paid BOOLEAN;

ALTER TABLE notification_log ADD COLUMN IF NOT EXISTS subscription_id UUID REFERENCES monthly_subscriptions(id) ON DELETE SET NULL;
ALTER TABLE notification_log ADD COLUMN IF NOT EXISTS dedupe_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS notification_log_dedupe
  ON notification_log (org_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS financial_items (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  player_id    UUID REFERENCES players(id) ON DELETE SET NULL,
  player_name  TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('deleted_round_payment')),
  amount       INTEGER NOT NULL DEFAULT 0 CHECK (amount >= 0),
  match_id     UUID,               -- the deleted round (no FK: it no longer exists)
  match_title  TEXT,
  match_date   DATE,
  details      JSONB NOT NULL DEFAULT '{}',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at  TIMESTAMPTZ,
  resolved_by  UUID REFERENCES players(id) ON DELETE SET NULL,
  resolution   TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS financial_items_once
  ON financial_items (org_id, kind, match_id, player_id);
CREATE INDEX IF NOT EXISTS financial_items_open
  ON financial_items (org_id) WHERE resolved_at IS NULL;
