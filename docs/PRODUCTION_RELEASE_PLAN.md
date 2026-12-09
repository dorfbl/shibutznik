# SQUADIO — production release plan (Batches 1–8)

**Status: prepared, NOT executed.** Nothing here may be run before the product owner explicitly approves the release. No step may create real payments or send real notifications as a test.

Evidence for every claim below: `docs/FINAL_ACCEPTANCE.md` (combined migration rehearsal on a copy of production, 2026-12-08).

## 0. What is being released

| | Value |
|---|---|
| Release commit | the release-preparation commit on local `main` — exact hash in `docs/FINAL_ACCEPTANCE.md` §14 "Release commit" (Batch 8 code + the three pre-release fixes: avatar upload, sign-in rate limiting, push deep links). |
| Current production | **`c987f9b`**. Verified without changing production: the API container's `server/index.js` is byte-identical to `c987f9b` (unchanged since `f2234e9`); the `/next/` bundle rebuilt from `c987f9b` with production build variables is byte-identical to the served `index-CEZF00E4.js`; the classic bundle hash `index-D8o1NLOt.js` matches too. Images: `bad-api` built 2026-12-04, `bad-client` 2026-12-05. |
| Database schema | production is at **018** (`game_results.penalty_winner_id` present, nothing of 019+). The release applies **019 → 025**. |
| Data size | 2 clubs, 195 players, 14 rounds, 525 registrations, 190 games, 315 goals, 5 subscription months, 1,611 activity entries; dump 289 KB. |

Behaviour that changes for real people on deploy (all approved in Batches 3–8 and the release preparation): automatic in-app notices **and pushes** (push keys are configured in production) for standby promotions, seat losses, late cancellations (to staff), lineup fills, postponements, reconfirmation, payment requests, subscription lapses and round deletion; archive instead of delete; subscription deadline change-over for months that have a deadline (the two open production months have none — nothing lapses until an admin sets one); lapsed members owe the one-time price for current rounds (decision 2026-12-08); **photo upload needs a sign-in or, during signup, the club's join code**; **repeated wrong passwords are paused for up to 15 minutes** ("יותר מדי ניסיונות התחברות שגויים…"); **tapping a push opens `/next/`** on the related screen.

## 1. Before deployment

1. **Approval** of this plan and of the release commit.
2. **Git:** on the server, `git status` must show only the known untracked files (`bade.png`, `dom.png`, `goode.png`, `design/`); `git log -1` = release commit. Never commit `db/backups/`.
3. **Environment variables (API, `compose.yml` + `.env`):** `PGHOST`, `PGPORT`, `PGDATABASE=badat_football`, `PGUSER`, `PGPASSWORD`, `API_PORT=3015`, `SESSION_SECRET` (**required, ≥ 32 characters** — the API refuses to start otherwise; keep the current value so sessions stay valid), `WEB_ORIGIN`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Must **not** be set in production: `SUBSCRIPTION_DEADLINE_TICK_MS`, `QUEUE_PUSH_DELAY_MS` (test-only overrides; defaults 60 s / 10 min). `TRUST_PROXY` — leave unset: the default (`loopback, 172.16.0.0/12`) trusts `X-Forwarded-For` only from the host nginx, which reaches the container through the Docker bridge (verified on this server: requests through `127.0.0.1:3116` arrive from `172.x`; direct connections to port 3116 arrive with their own address and their forwarded header is ignored). `UPLOAD_DIR` unchanged (volume `api_uploads` → `/app/uploads`, existing photos keep working). Client build args: `VITE_API_URL`, `VITE_VAPID_PUBLIC_KEY` (unchanged).
4. **Background jobs:** none separate — all run inside the single API process: payment-deadline change-over and subscription-coverage reconciliation (every 60 s, and 2 s after start), scheduled notifications (60 s), delayed queue pushes. Run exactly **one** API container (the jobs are safe with more — claimed in the database — but one is the tested set-up; the sign-in rate limits are kept in the process's memory, so a second container would double them and a restart clears them).
5. **Build verification (no deploy yet):** tag the running images for rollback: `docker tag bad-api:latest bad-api:pre-b8` and `docker tag bad-client:latest bad-client:pre-b8`. Then `docker compose build api client`. The client build must produce `next/assets/index-*.js`, `Admin-*.js`, `Platform-*.js` (≈ 472 / 161 / 4 KB).
6. **Disk:** ≥ 2 GB free on `/` (currently 86 GB free). Dump ≈ 0.3 MB.
7. **Maintenance window:** 15 minutes, announced to admins; **no live game**, no round between "teams published" and "finished" if avoidable, not within an hour of any subscription payment deadline. The data migration itself takes ≈ 35 ms of SQL; the window covers backup, verification and smoke tests.
8. **Operational clean-up recommended before the window** (admin decisions, no code): round "מחזור 2" (4.10.2026) is still in "teams_draft" — finish or delete it; the two open subscription months have no payment deadline (the app warns and offers to set one).
9. **External integrations:** push is the only one. No payments are processed by the app (payment links point to the club's own provider). During smoke tests do not send notifications, do not approve payments, do not grant credits.

## 2. Deployment (exact sequence)

All database commands use the `postgres` container and **always** a lock timeout (migrations 019–023 don't set one themselves — found in the rehearsal: without it a migration waits indefinitely behind a long transaction while the app queues behind it).

```bash
cd /opt/apps/bad
# 2.1 Pause traffic: stop the API (clients show "אין חיבור לשרת — נסו שוב"; nothing is half-written).
docker compose stop api

# 2.2 Backup (and prove it restores)
TS=$(date +%Y%m%d-%H%M)
docker exec postgres pg_dump -U postgres -Fc badat_football > db/backups/pre-release-$TS.dump
docker exec postgres psql -U postgres -c "CREATE DATABASE restore_check TEMPLATE template0"
docker exec -i postgres pg_restore -U postgres -d restore_check --no-owner < db/backups/pre-release-$TS.dump
#   compare counts (players, matches, registrations, goal_events, subscription_signups, audit_log) between
#   badat_football and restore_check, then:
docker exec postgres psql -U postgres -c "DROP DATABASE restore_check"

# 2.3 Migrations, in this order, each in one transaction, stop at the first error
for f in 019_integrity_guards 020_matchday_lifecycle 021_payments_subscriptions 022_notification_push_delay \
         023_live_results 024_keep_player_history 025_cash_vs_subscription; do
  docker exec -i -e PGOPTIONS='-c lock_timeout=5s' postgres \
    psql -U postgres -d badat_football -v ON_ERROR_STOP=1 -1 < db/migrations/$f.sql || { echo "FAILED at $f"; break; }
done
#   On "lock timeout": something still holds a lock (check pg_stat_activity), wait, and run the WHOLE loop again —
#   every migration is idempotent and a failed one leaves nothing behind (verified).

# 2.4 Verify schema
docker exec postgres psql -U postgres -d badat_football -c "SELECT count(*) FROM pg_constraint WHERE NOT convalidated" \
  -c "SELECT column_name FROM information_schema.columns WHERE table_name='registrations' AND column_name IN ('held_on_standby','paid_with_credit','reconfirm_state','paid_cash')"
#   expect 0 invalid constraints and the 4 columns.

# 2.5 Start the new API, then watch its first two minutes
docker compose up -d api
curl -s http://127.0.0.1:3116/api/health
docker logs -f badat-api   # no errors; first deadline/reconcile ticks run silently
docker exec postgres psql -U postgres -d badat_football -c \
  "SELECT action, count(*) FROM audit_log WHERE created_at > now() - interval '5 minutes' GROUP BY 1"
#   expect only logins; NO 'subscription_deadline_transition', NO 'subscription_coverage_removed'.

# 2.6 Then the client (nginx: index.html no-cache, hashed assets immutable)
docker compose up -d client
```

Order rationale: the **new API with the old client** is verified safe (every old request either works or is refused with "האפליקציה התעדכנה — רעננו את הדף ונסו שוב" and saves nothing); the new client against the old API was not verified, so the client goes last.

**PWA / caches:** there is no offline cache (the service worker only shows pushes). `index.html` is revalidated on every load, assets are content-hashed. Open tabs keep the old code until refreshed: their guarded actions answer 428 with the Hebrew refresh message; an admin screen whose old file has gone shows "יש גרסה חדשה של האפליקציה…" with a refresh button. Tell the admins: "after the update, refresh the app once".

## 3. After deployment (read-only smoke tests, ≈ 10 minutes)

| Check | How | Expect |
|---|---|---|
| Login | full admin, an assistant and a player sign in on their phones | home screen |
| Admin access | ניהול → המחזור / שחקנים / מועדון | screens load; assistant sees no money controls |
| Player access | a player's home, הרכב, טבלה | own ticket; last published table |
| Existing rounds | open each recent round | registrations and teams as before |
| Balances | `SELECT sum(credits), count(*) FILTER (WHERE credits > 0) FROM players` | **3 / 3** (as on 2026-12-08, unless changed since) |
| Payments | payments sheet of the open round | paid / unpaid as before; members under "מכוסים במנוי" |
| Subscriptions | מועדון → מנוי | open months listed; "אין מועד לתשלום" warning on the two months without one |
| Historical standings | טבלה, an old round | unchanged; every game's score = its goal records (`0` mismatches query in the acceptance report) |
| LIVE | open the LIVE tab of a published round **without** recording anything | renders; no writes |
| Sign-in protection | from a laptop: `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://shib.kefar-sava.co.il/api/uploads/avatar` | `401` (no photo uploads without sign-in). **Do not** test the sign-in limit against a real account in production. |
| Existing photos | open the profile of a player with an uploaded photo | photo shows (`/api/uploads/<uuid>.jpg`, `nosniff`) |
| Notifications | מועדון → התראות | scheduled list visible; **do not send** |
| Background jobs | audit query in 2.5 again after 5 minutes | nothing unexpected |
| Logs | `docker logs --since 15m badat-api` | no stack traces |
| Database | `SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock'` | 0 |

## 3a. Optional step — M1 historical registration correction (separate, only when scheduled)

Approved in principle (2026-12-08) — **not** part of the release itself; run only after the release is verified and only when the product owner schedules it. One registration (`fae058d5…`, round 29.7.2026, results published) is `standby` although the player holds a team place there and has an assist recorded in that round.

```bash
docker exec -i postgres psql -U postgres -d badat_football -v ON_ERROR_STOP=1 -1 < db/corrections/2026-12-m1-standby-on-team.sql
#   expect: NOTICE  M1 corrected: registration fae058d5-… → attending   (a second run: "already applied — nothing changed")
```
The script refuses (and changes nothing) unless the row is still `standby`, the round is `stats_published`, the player holds a team place in that round **and** a goal or assist is recorded for them there. It changes only that row's `status` (and `held_on_standby`), never payment, credit, `requested_at`, team, goals or standings, and writes one `data_correction` activity entry with the evidence. Verified on a fresh migrated copy of production (2026-12-08): every other registration, that row's payment fields, team places, goals, games, credit balances and financial items byte-identical before/after; second run a no-op. Undo (if ever needed): set the row back to `standby` and log it — nothing else depends on it.

## 4. Rollback

**Triggers:** the API doesn't become healthy within 5 minutes; repeated 5xx in the logs; admins or players can't sign in; any mismatch in balances, payments, standings or registrations versus the pre-release numbers; migrations fail again after one full re-run.

**4.1 Application rollback (first choice, ≈ 3 minutes, no data loss).**
```bash
docker tag bad-api:pre-b8 bad-api:latest && docker tag bad-client:pre-b8 bad-client:latest
docker compose up -d --no-build api client
```
Keep the migrated schema: the old API (`c987f9b`) was run against the fully migrated database in the rehearsal — login, every round, standings, credits, statistics and subscriptions read correctly; its writes work; deleting a player with history is refused by the database (no history lost; the old app shows a raw error). Data written by the new version stays in its columns. Payments approved with the old app during a rollback are recognised as cash again when the new version returns (logged approvals — verified rule). The rolled-back API has no upload/sign-in protection (as today). Pushes from the old API carry no address: the new service worker (if already installed on a phone) then opens `/next/`; the old service worker comes back on the next visit when the old client is served again.

**4.2 Schema rollback (`*.down.sql`, 025 → 019): only if 4.1 is not enough AND before real use.** It restores exactly the 018 schema (verified: 0 differing lines, data identical). **It is destructive after any real use:** it drops open refund items (`financial_items`), payment deadlines and change-over records, credit-paid and cash markers, reconfirmation state, publish dates and live-game keys; 023's down script refuses while unknown-scorer goals exist. Never describe it as harmless.

**4.3 Restore from the pre-release backup (last resort).** Replaces everything written after the deploy (registrations, payments, credits, games, goals). Before restoring: stop the API, export what was written since the deploy (`audit_log`, `registrations`, `game_results`, `goal_events`, `financial_items`, `subscription_signups` where `created_at/requested_at > <deploy time>`), restore into a new database from `template0`, verify counts, switch `PGDATABASE`, start the **old** images, then re-enter the exported changes by hand with the admin. Measured: dump 0.3 s, restore 0.3 s; with verification and the switch ≈ 15–20 minutes, plus manual re-entry.

**Preventing lost registrations, payments or match events:** don't release during registration peaks or live games; pause traffic (2.1) before migrating; if rolling back after real use, prefer 4.1; record the deploy time so later writes can be identified.

## 5. Separate maintenance (not part of this release)

- **M1** (one historical registration): `db/corrections/2026-12-m1-standby-on-team.sql`, after the admin approves. Idempotent, audited.
- **M2** (collation version 2.41 vs 2.31): no functional impact found (read-only check: every key found through its unique index, no duplicates). In a later window, after a backup: `REINDEX DATABASE badat_football; ALTER DATABASE badat_football REFRESH COLLATION VERSION;` (also `template1`, `postgres`). Takes seconds on this data.
- **Shay's credit correction** (`db/corrections/2026-12-credit-machzor3.sql`): still pending the administrator's decision. Not part of the release.
