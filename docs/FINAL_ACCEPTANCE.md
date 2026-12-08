# SQUADIO /next/ — final acceptance (Batch 8, 2026-12-08)

Independent review of Batches 1–7 as a QA engineer, technical reviewer and usability reviewer. Earlier reports were treated as claims; each was re-checked against code, tests and data. Test data is synthetic (test database `squadio_test`); production was only read (`pg_dump`, catalog and read-only `SELECT`s) and copied into throw-away databases that were deleted afterwards. Nothing was pushed, deployed, migrated in production, notified or paid; no credit correction was run.

## Recommendation: **CONDITIONAL GO**

The application can run a real club safely once three conditions are met; none needs more development:

1. **Release procedure as written** in `docs/PRODUCTION_RELEASE_PLAN.md` — in particular migrations run with `lock_timeout` (019–023 don't set one), the API is stopped during the migration, the API is started before the client, and the pre-release backup is restored once as a check.
2. **One real iPhone check** (`docs/MANUAL_DEVICE_CHECKLIST.md` lines 2, 3, 8): automated WebKit now runs, but couldn't confirm swipe-to-register straight after sign-in.
3. **Admin awareness at release**: refresh the app once after the update; the October round "מחזור 2" is still open (finish or delete it); new pushes start reaching players (approved behaviour).

Why not a plain GO: two items remain unverified on real devices (WebKit swipe, push deep links) and one known UX defect (push tap opens the classic app). Why not NO-GO: every data-integrity, financial, permission and deployment-safety defect found in this review was fixed and verified, the full migration path was rehearsed end to end on a copy of production (including failure, recovery, old-code compatibility, rollback and downtime), and the full regression is green apart from the deferred tablet layout.

## Release commit

The commit that adds this document — HEAD of local `main` (code identical to `931709b`; that commit only adds documents and test adjustments). Batch 8 commits: `d055af2` (fixes, migration 025, acceptance tests), `931709b` (fixes found in the production rehearsal, M1 script), then documents + test adjustments.

## 1. Test results (final runs on the final code)

| Suite | Result | Classification |
|---|---|---|
| Original baseline (audit 1) | **99/99** | passed |
| Full audit + remediation Batches 1–8 + acceptance (Chromium, Firefox; 164 tests) | **160/164** | 3 × a11 at 1024/1280/1920 = N-K01 **deferred**; 1 × WebKit project on the host = **blocked by the environment** (run separately in a container, row below) |
| WebKit (isolated Playwright container, `mcr.microsoft.com/playwright:v1.65.2-noble`) | core journey: layout, fonts, sheet close, no console errors **pass**; swipe-to-register right after sign-in **fails** (passes in a separate WebKit run once the page settled) | **intermittent / unconfirmed — real-device check** |
| Business-state checks (persisted DB) | **861/866** | all 5 = N-K01 (deferred) |
| Batch 8 acceptance specs | b8-findings 4/4, b8-matchday 1/1 (55 checks), b8-postpone-delete 1/1 (28), b8-subscriptions 2/2 (21 + 2 DST), b8-compat 2/2 (17 request shapes + old UI), b8-a01-flake 1/1, u08 1/1 | passed (see §1.1 for u08) |
| Migration rehearsal (019→025, copy of production) | all checks passed — §4 | passed |

Outcome classes: **Passed** — everything not listed below. **Failed** — none open apart from the deferred/environment items. **Intermittent** — a01 (Batch 7; mechanism found and fixed, original error not reproduced), Back leaving a sheet open at 430×932 in u08 (2 of 4 runs), WebKit swipe after sign-in. **Deferred** — N-K01 (a11 at 1024/1280/1920). **Blocked by the environment** — WebKit on the host itself (missing system libraries, no `sudo`); worked around with the container. **Not tested** — real iPhone/Android devices, real push delivery, VoiceOver/TalkBack (checklist prepared).

### 1.0 The first final run, and why it was repeated
The first full run (155/164) had 5 failures beyond the expected ones; all were caused by tests, none by the application, and the full suite was run again after fixing them (results above):
- a09 "slow network: triple tap creates one round" hung: its extra taps were sent with `force` and no time limit, and used to land on the **closing** sheet — exactly what B8-08 now prevents. The extra taps now have a 1.5 s limit; the assertion (exactly one round) is unchanged and passes. a09 "500 on register" and a10 "swipe from the keyboard" failed only because the hung test left its round open (both pass in the clean run; both pass on the pre-Batch-8 code in the same order).
- r06 "last published table" saw a published round left behind by `b8-subscriptions` (rounds with results can't be deleted through the API); that spec now removes its rounds directly.
- u08 hung on a diagnostic `innerText` of a sheet that closed meanwhile; now time-limited.

### 1.1 Intermittent: Back at 430×932 (u08)
In `u08-mobile` the phone's Back after opening "השלמה מהמתנה" left the sheet open at 430×932 in 2 of 5 full runs and closed it in the other 3 (including the final run); at the other four sizes it always closed. History is correct in both cases (`{tab,sheet}` popped to `{tab}`), and a dedicated 6-run probe at 390/430 with Back at 0/300/1000 ms never reproduced it. Timeboxed (20 min) without a root cause. Impact: one more Back press (or ✕) closes the sheet; nothing is saved or lost. **Severity: low, not a release blocker.** Evidence: `docs/ux/batch8/metrics.json`, u08 runs in `e2e/audit2-report/state.json`.

## 2. The 52 original findings

Re-checked against the final run, not copied from earlier batches.

| Status | Count | Findings |
|---|---|---|
| Verified (fixed + regression test passing in the final run) | 51 | all except N-K01 — evidence per finding in `docs/REMEDIATION.md` tracking table |
| Deferred | 1 | N-K01 tablet/desktop layout (by decision; a11 at ≥ 1024 px fails by design) |
| Pending | 0 | |

Notes from the re-check: the Batch 7 statement "past player deletions lost no data" was based on goal records only. A wider check (activity log) found that one of the two deleted players had one standby registration (added by an admin on 9.9.2026, never seated, no payment, no team place, no goals) — that row was removed by the old cascade. No results, standings or money were affected; nothing was reconstructed.

## 3. Newly discovered issues

| ID | Severity | Area | Issue | Status |
|---|---|---|---|---|
| B8-01 | High | integrity / permissions | Archived players still got a seat or team place through the automatic paths (queue promotion, auto-balance, bench placement, fill from standby, swap, replace, status change) — only the manual "assign" refused them; round audiences included them. | **Fixed** (seats already held are kept — nothing cancelled) · b8-findings |
| B8-02 | High | money | A subscription payment approved while the deadline change-over ran was overwritten: paid, but lapsed and told so. | **Fixed** (change-over locks members first; a deadlock found in the first version was fixed with `FOR NO KEY UPDATE`) · b8-findings, 3 clean runs |
| B8-03 | Medium | deployment | The lazily loaded admin screen had no recovery: a missing file after a deploy (or a network drop) blanked the whole app. | **Fixed** (Hebrew message + refresh; the app stays usable) · b8-findings |
| B8-04 | Medium | matchday | "קידום" with every seat taken answered "קודם למגרש" while the queue put the player straight back. | **Fixed** (409 with an explanation, nothing saved; capacity rule unchanged) · b8-matchday |
| B8-05 | High | money | Subscription coverage was stored as "paid": after a lapse the seat stayed paid, the payments sheet listed it as cash, and deleting the round recorded a refund for money never received. | **Fixed per decision of 2026-12-08** — migration 025 (`paid_cash`, `double_payment` review item) · b8-subscriptions (21 checks incl. deletion) |
| B8-06 | High | deployment | Found in the rehearsal: the new lapse handling would, on its first minute in production, have told 14 real players to pay for an October round that was never closed. | **Fixed** (rounds whose date has passed are history) · rehearsal + b8-subscriptions |
| B8-07 | Medium | money / rollback | A payment approved by the old app (e.g. during an application rollback) has no cash marker and could be taken for subscription coverage. | **Fixed** (logged approvals always count as cash) · rehearsal + b8-subscriptions |
| B8-08 | Low–medium | UI | A closing sheet stayed tappable for its slide-out and its buttons acted on the next confirmation (found while investigating the a01 flake). | **Fixed** (closing sheets are inert and keep their content) · b8-a01-flake: tappable while closing 24/24 → 0/24 |
| B8-09 | Medium | deployment | Migrations 019–023 don't set `lock_timeout`; behind a long transaction they wait indefinitely (verified: 021 waited 11 s, then applied). | **Mitigated** in the release procedure (`PGOPTIONS='-c lock_timeout=5s'`; verified: clean failure after 5 s, full re-run recovers) |
| B8-10 | Low | UI | Back sometimes leaves a sheet open (430×932, §1.1). | Open, documented |
| B8-11 | Medium–low | notifications | Tapping a push opens the classic app at `/`, never `/next/` or the related screen (service worker unchanged since before remediation). | Open — pre-existing; one-line change possible after approval |
| B8-12 | Unknown | WebKit | Automated swipe-to-register right after sign-in fails in WebKit. | Open — real iPhone check is a release condition |
| B8-13 | Low–medium | security | `POST /api/uploads/avatar` accepts uploads without signing in (images ≤ 5 MB). | Open — pre-existing, outside remediation scope |
| B8-14 | Low | security | No rate limit on `/api/login`. | Open — pre-existing |
| B8-15 | Low | rollback | During an application rollback the old app shows a raw English database error when deleting a player with history (the delete is refused, nothing lost). | Accepted |

## 4. Combined production migration rehearsal (019 → 025)

Fresh read-only `pg_dump -Fc` of production (0.26 s, 289 KB) restored into a temporary database from `template0` (0.32 s). Push disabled, every setting passed explicitly. Copy and dump deleted afterwards.

| Check | Result |
|---|---|
| Starting schema | **018** (only `penalty_winner_id` of the later columns) |
| Order | 019 → 020 → 021 → 022 → 023 → 024 → 025, one transaction each |
| Time | **34 ms of SQL in total** (019 5.6, 020 5.7, 021 7.4, 022 1.8, 023 3.9, 024 7.4, 025 2.4 ms) |
| Data | counts, credits, memberships and checksums of registrations, goals, games, team places and subscription signups **identical** before/after; every game's score = its goal records (0 mismatches) |
| Constraints / indexes | 0 not validated, 0 invalid; 7 history FKs `NO ACTION`; `financial_items` kind check extended |
| 025 backfill | 6 registrations marked as cash, all from logged admin approvals; nothing inferred |
| Failure | another session holding a lock on `monthly_subscriptions`: with `lock_timeout=5s`, 019/020 applied, 021 failed after 5.1 s and left nothing behind |
| Recovery | the whole sequence re-run: 019/020 no-ops, 021–025 applied; data identical to production |
| Repeat run | all seven are no-ops |
| Rollback | 025 → 019 down scripts: schema identical to 018 (0 differing lines), data identical; re-apply clean |
| New API on the migrated copy | 11/11 smoke checks against SQL: login, bootstrap, admin data, 73 players, credit balances, 13 rounds with every registration, 12/12 published standings, top scorer = SQL, 4 subscription months, activity log. First ticks: no notification, no activity entry, no registration changed (after the B8-06 fix) |
| Old API (`c987f9b`) on the migrated copy | 10/10 reads correct (the activity log endpoint doesn't exist in the old version); register, approve payment work; deleting a player with goals refused by the database (goals kept) |
| Deadline during downtime | deadline set in the past while no API ran → change-over at start-up, once (4 lapsed); not repeated after a restart |

## 5. Scenario acceptance (persisted state checked at every step)

- **Matchday** (`b8-matchday`, 55 checks, 9 independent sessions: full admin, second admin, assistant, paid and unpaid subscriber, one-time players, credit player, standby players, senior player, a newly registered player): the 30 lifecycle steps — assistant creates and opens the round; join request approved; 11 registrations → 8 seats on 2 pitches + 3 waiting in order; payments (assistant refused, two admins → once); credit spent once despite a repeat; paid cancellation → seat to the first in line, told once; review credited once by two admins; capacity 2→3→2 per team without touching money; registration closed; sequential team building with the senior pitch; bench from a promotion while teams were drafted → placed; promote-when-full refused (B8-04); published; late cancellation → one short team + staff notices; two staff fill at once → one wins, player told once; games on both pitches with repeated kick-offs → one game each; goals with assist, from two phones, own goal, unknown scorer, a retried goal once; scorer corrected; goal removed and undone; goals into ended games refused; stale kick-off refused; published by the assistant; every score = records; statistics = records; reopen needs confirmation; correction; republished and logged; next round created; last week's published table still shown (API and browser, day theme).
- **Postponement and deletion** (`b8-postpone-delete`, 28 checks): two postponements by assistant and admin; money unchanged; every registered player told once per postponement; confirmed / declined / pending; decliner's payment kept, review open, labelled; published team short, flagged; deadline moved → only who hadn't answered told; release-all by two admins → once each; confirmed seats kept; reviews list payment state; credit returned once; standby fill told once; deletion preview; assistant refused; two admins delete → once; credit restored exactly once (not for the player already credited in review); cash kept as one open item; deletion logged once; notices once; item resolved once.
- **Subscriptions** (`b8-subscriptions`, 21 checks + DST): two months; paid early / never / late / paid next month only; reminder audience; change-over once; roles and admin access untouched; lapse told once; decision B8-05 lifecycle (seat and team kept, owes one-time price, told once with the payment request, idempotent, history and stale rounds untouched, cash and credit untouched, deletion records only real cash, late payment restores coverage and removes the request, paid twice → one review item with two admins and no automatic credit, deletion with both items → no duplicate); month without deadline does nothing; moving a future deadline runs nothing. **Israel time:** default deadline for April 2032 = 2.4 12:00 → stored 09:00 UTC (summer time), November 2032 = 5.11 12:00 → 10:00 UTC (winter time). Restarts, a second and third process, and downtime: r04 + rehearsal.
- **Archiving** (`b8-findings` B8-01 + r07): history byte-identical after archive (r07); existing sessions refused everywhere (401 on bootstrap, register, cancel, profile, stats, bundle); sign-in refused; audiences exclude them; no promotion, auto-balance, bench, swap or fill; held seats kept; restore twice → no duplicate registrations, credits or subscriptions, logged once; assistants refused (archive, delete, summary, restore); direct SQL delete refused (23503) for registrations, refunds, subscription signups and team places.
- **Concurrency and network** (existing r01–r06, a02, a05, a09 + Batch 8): last seat, promotion, payment, credit, cancellation, team fill, kick-off, goals, end-vs-goal, results correction, deletion and resolution races; deadline vs payment (B8-02); lost responses, retries, offline, slow server, refresh, expired sessions, stale screens — all pass in the final run.

## 6. Security and authorization review

Sessions are HMAC-signed tokens with expiry; **every request re-reads the player and requires `status = 'active'`**, so archiving or blocking ends existing sessions at once (verified). The role comes from the active club membership, never from the client. `/api/admin/*` requires admin or assistant; money, credits, subscriptions, deletion, settings, roles and archiving are full-admin only per endpoint and per field (D1; r05, r07, b8 checks). Live recording is limited to staff and the players of that pitch while it is being played. No SQL is built from input (parameters throughout; the one dynamic table name is allow-listed). Open: unauthenticated avatar upload (B8-13), no login rate limit (B8-14).

## 7. PWA and application updates

- Production today is `c987f9b` (byte-identical builds).
- Old `/next/` against the new API (`b8-compat`): of 17 request shapes, 4 work as before with correct effects (payment approval, typed game, profile; a cancellation after games started is refused as designed) and 13 are refused with a Hebrew message and **nothing saved** — 7 with "האפליקציה התעדכנה — רעננו את הדף ונסו שוב", the rest naming the safe path. The old UI renders new data (postponed round, unknown scorer, archived player) without crashing.
- Lazily loaded admin screen missing after a deploy → recovery message (B8-03).
- No offline caching anywhere: the service worker only displays pushes; `index.html` no-cache; hashed assets immutable. Multiple tabs on different versions: the old tab is refused on guarded writes and told to refresh.
- Not tested: installed iOS/Android PWAs on devices, push delivery and deep links (checklist).

## 8. Notifications

| Kind | Recipients | Dedup / timing | Evidence |
|---|---|---|---|
| promotion / demotion | the player whose seat changed (not the one who caused it) | once per real change; push delayed 10 min before lineups and withdrawn if it flips back; immediate after lineups | r03, r03b, b8-matchday |
| late_cancel | all staff | once | b8-matchday |
| lineup_change | the player filled into a team | once | b8-matchday, b8-postpone-delete |
| postponed / reconfirm_deadline / reconfirm_declined | registered players / those who haven't answered / released players | once per event | b8-postpone-delete, r03 |
| round_deleted | affected players (credit back / payment recorded / cancelled) | dedupe key per round and player | b8-postpone-delete, r04 |
| payment_request | the payer (link from club settings) | one push per request per day; coverage removal once per change | r04, b8-subscriptions |
| subscription_open / subscription_lapsed | members who must pay / lapsed members | dedupe per month | r04, b8-subscriptions |
| scheduled and manual sends | audience resolved at send time; claimed before sending | never twice across processes | r04, r05b |

Archived and blocked players never get pushes; routine audiences exclude them (B8-01); a system notice addressed to one archived player is stored in-app only and isn't visible while archived. Push transport is disabled in tests (no keys); delivery, permission prompts and deep links need devices (B8-11 known).

## 9. Mobile UX acceptance (u08 + r07b + r06)

320×568, 360×780, 375×667, 390×844, 430×932, night; day at 320 and 390 — admin round screen with real problems, a fill sheet, LIVE, and a player who owes: no sideways scroll, nothing stuck under the navigation, zoom allowed, "דורש טיפול עכשיו" at 229 px on every phone, LIVE goal buttons above the navigation (bottom ≤ 451 px), the player's payment request at ~100 px. Screenshots: `docs/ux/batch8/`. Hebrew wording reviewed in the new texts. N-K01 deferred.

## 10. Performance

Unchanged from Batch 7 apart from the small error boundary: build 472.5 KB / 149.1 KB gzip + admin chunk 160.8 / 42.6 KB (Batch 7: 470 / 148 + 160 / 42). Batch 7 measurements (slow 4G, CPU ×4) stand: player app ready 1,677 ms, admin screen 2,243 ms. Synchronisation intervals unchanged.

## 11. Maintenance items

- **M1** — registration `fae058d5…` (round 29.7.2026, results published): `standby` while on team לבן (מגרש בכיר) with one assist in that round; standby time 16.10.2026 = a later "move to standby" from before such moves released team places. Impact: that round's attendance view only (standings don't use registrations). Correction prepared (set to attending, audited, idempotent, refuses if the row changed): `db/corrections/2026-12-m1-standby-on-team.sql`, verified on the copy. **Not applied.** Not a release blocker.
- **M2** — collation version 2.41 vs 2.31 on `badat_football`, `postgres`, `template1`. Collation-dependent indexes are all unique indexes on ASCII-like keys (phone, slug, join code, settings key, push endpoint, plus new dedupe/client keys built during migration under the current library). Read-only check on production: every key is found through its own unique index (0 misses), no duplicate phones. **No functional impact found; not a release blocker.** Procedure in the release plan §5.

## 12. Accepted non-blocking limitations

N-K01 (tablet/desktop layout); month-grid days 41 px wide at 390 (36 at 320); classic app can't do the new money flows (sends to `/next/`); an archived player who keeps a seat must be resolved by the admin; Back occasionally needs a second press (B8-10); push tap opens the classic app (B8-11); old app needs one refresh after deploy.

## 13. Outstanding decisions

1. Shay's credit correction — pending (unchanged).
2. Applying migrations 019–025 and the release — needs approval.
3. M1 correction — approve or reject.
4. B8-11 (push tap target `/next/`) and B8-13/14 (upload auth, login rate limit) — fix now or after release.
