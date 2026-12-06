# SQUADIO /next/ — remediation backlog and tracking

Sources: Audit 1 (`e2e/report/ux-report.html`: 10 review findings + 14 UX findings = 24) and Audit 2 (`e2e/audit2-report/audit2-report.html`: 28 findings). 52 in total.
Audit 1 had no IDs, so its findings are numbered here A1-01 … A1-24 (A1-01…10 = review findings, A1-11…24 = UX findings).

Classes: **Bug** = confirmed technical bug · **Rule** = needs product-owner approval · **UX** = UX improvement · **Opt** = optional enhancement.
Status: Pending · In Progress · Fixed · Verified · Requires Approval · Deferred.

## Root-cause groups

| Group | Root cause | Findings | Batch |
|---|---|---|---|
| RC1 | No atomicity/locking on credits, live games, goals and round edits; writes trust values read earlier | N-G04, N-E01, N-E02, N-B03 | 1 |
| RC2 | Automatic queue re-derives every status and overrides explicit admin decisions | A1-02, A1-15 | 1 |
| RC3 | Shared `Sheet` history handling: one history entry per sheet, popstate closes whichever sheet is listening | A1-01, A1-14, A1-12, N-I04, N-J01 | 2 |
| RC4 | Screens load once and never refresh (admin data, live state across phones) | N-B04 | 2 |
| RC5 | Raw/technical error copy, silent session expiry | N-I02, N-I03, A1-11 | 2 |
| RC6 | State changes made by someone else produce no message for the person affected | N-C02, N-D01, N-G03 (notify part) | 3–4 |
| RC7 | Published-lineup lifecycle: late cancellation, short teams, cancel after start | N-D04, N-D03, N-E03 | 3 |
| RC8 | Postponement is just an edit of date/time | N-D01, N-D02, A1-12 | 3 |
| RC9 | Registration state copy and defaults | A1-13, N-A01 | 3 |
| RC10 | Money state not visible where decisions are made | N-C01, N-C03, N-C04, N-G01 | 4 |
| RC11 | Subscription month rollover | N-G03, N-G02 | 4 |
| RC12 | Inverted safety: reversing is easier than doing | N-F01, N-G02, A1-16, A1-17, A1-21 | 5–6 |
| RC13 | Assistant role = admin minus push | N-H02 | Approval |
| RC14 | Results integrity (score vs scorers, table visibility) | N-F02, N-F03 | 6 |
| RC15 | Layout/visual/a11y polish | A1-03, A1-07…10, A1-18…20, A1-22…24, N-K01 | 6–7 |
| RC16 | Admin round screen hierarchy / discoverability | A1-05, N-A02 | 5 |

## Tracking table

| ID | Sev | Title | Class | Group | Batch | Status |
|---|---|---|---|---|---|---|
| N-G04 | high | One credit pays for two rounds when registrations race | Bug | RC1 | 1 | **Verified** (r01, B1) |
| N-E01 | high | Two phones starting the same game create two games | Bug | RC1 | 1 | **Verified** (r01, a05; B1 rev.) |
| N-E02 | high | Goal on a stale screen goes into the previous game | Bug | RC1 | 1 | **Verified** (r01, a05; B1 rev.) |
| N-B03 | high | Two admins: second save silently undoes the first | Bug | RC1 | 1 | **Verified** (r01, a02; B1 rev.) |
| A1-02 | high | "Move to standby" undone on next load (members / paid) | Bug | RC2 | 1 | **Verified** (r01) |
| A1-15 | high | Same as A1-02 (UX finding) | Bug | RC2 | 1 | **Verified** (dup of A1-02) |
| A1-01 | high | Closing a sheet also closes the next/parent sheet | Bug | RC3 | 2 | **Verified** (B2, r02 + baseline) |
| A1-14 | high | Confirm inside a sheet also closes the parent sheet | Bug | RC3 | 2 | **Verified** (B2, dup of A1-01) |
| A1-12 | high | Rain push-offer closes by itself | Bug | RC3/RC8 | 2 | **Verified** (B2, r02) |
| N-I04 | medium | Android back leaves the app instead of previous tab | Bug | RC3 | 2 | **Verified** (B2, r02 + a09) |
| N-J01 | medium | Sheets aren't real dialogs (focus, Escape, trap) | Bug | RC3 | 2 | **Verified** (B2, r02 + a10) |
| N-B04 | medium | Admin screens never refresh on their own | UX | RC4 | 2 | **Verified** (B2, r02 + a02) |
| N-I02 | low | Server errors reach the player in raw English | UX | RC5 | 2 | **Verified** (B2, r02 + a09) |
| N-I03 | low | Expired session drops to login without saying why | UX | RC5 | 2 | **Verified** (B2, r02 + a09) |
| A1-11 | medium | Invalid invite code has no clear message | UX | RC5 | 2 | **Verified** (B2, baseline 01) |
| N-C02 | high | Standby player who gets a seat is never told | UX | RC6 | 3 | **Verified** (B3: r03 + audit 2) |
| N-D01 | high | Postponed round changes date silently | UX | RC6/RC8 | 3 | **Verified** (B3: r03 + audit 2) |
| N-D02 | medium | No way to ask players to re-confirm after a date change | Rule | RC8 | 3 | **Verified** (B3: r03 + audit 2) |
| N-D03 | medium | Cancel copy promises auto-replacement after lineups | Bug (copy) | RC7 | 3 | **Verified** (B3: r03 + audit 2) |
| N-D04 | high | Team short after lineups raises no alert | UX | RC7 | 3 | **Verified** (B3: r03 + audit 2) |
| N-E03 | medium | Players can cancel a match they're already playing | Bug | RC7 | 3 | **Verified** (B3: r03 + audit 2) |
| A1-13 | medium | First registrants are told they're on the waiting list | Bug (copy) | RC9 | 3 | **Verified** (B3: r03 + audit 2 + baseline 03) |
| N-A01 | medium | New round opens with registration closed, nothing says so | UX | RC9 | 3 | **Verified** (B3: r03 + audit 2) |
| N-C01 | medium | Cancellation alert doesn't say whether the player paid | UX | RC10 | 4 | **Verified** (B3: r03 + audit 2) |
| N-C03 | medium | Paying player isn't told what happens to the money on cancel | UX (copy) | RC10 | 4 | **Verified** (B3: r03 + audit 2) |
| N-C04 | low | Spending a credit is invisible to the player | UX | RC10 | 4 | **Verified** (B3: r03 + audit 2) |
| N-G01 | medium | After joining the subscription there's no way to pay | UX | RC10 | 4 | Pending |
| N-G03 | high | New month silently downgrades unpaid members (incl. admins) | Rule + UX | RC11 | 4 | Approved (D3) — Batch 4 |
| N-G02 | medium | Un-marking a paid subscription is one unconfirmed tap | UX | RC12 | 4 | Pending |
| N-H02 | high | Assistants have full admin power except push | Rule | RC13 | 5 | Approved (D1 final) — Batch 5 |
| N-F01 | medium | Un-publishing a finished round is one unconfirmed tap | UX | RC12 | 6 | Pending |
| A1-16 | medium | Deleting a goal has no confirmation or undo | UX | RC12 | 6 | Pending (Undo, per plan §6) |
| A1-17 | low | "Delete game" uses native confirm() | UX | RC12 | 6 | Pending |
| A1-21 | low | Deleting a scheduled notification has no confirmation | UX | RC12 | 5 | Pending |
| A1-05 | medium | Stage's main action is below the fold on a phone | UX | RC16 | 5 | Pending |
| N-A02 | low | Invite link buried in Club → Settings | UX | RC16 | 5 | Pending |
| A1-04 | medium | Re-balancing spreads players thinly over every open pitch | Rule | — | — | Requires Approval (D5 examples below) |
| N-F02 | medium | Editing a score by hand leaves scorers out of sync | Rule | RC14 | 6 | Approved (D2) — Batch 6 |
| N-F03 | medium | Last week's table disappears when the next round opens | UX | RC14 | 6 | Pending |
| A1-03 | high | Live screen scrolls sideways below 390px | Bug | RC15 | 6 | Pending |
| A1-06 | low | Whistle and horn load from the classic app's files | Bug | RC15 | 6 | Pending |
| A1-07 | medium | Day theme: lime accent text fails contrast | Bug (a11y) | RC15 | 7 | Pending |
| A1-08 | low | Subscription "paid" switch has no name | Bug (a11y) | RC15 | 7 | Pending |
| A1-09 | low | Small tap targets in admin settings and filters | UX | RC15 | 7 | Pending |
| A1-18 | low | Match-clock −/+ buttons have no accessible name | Bug (a11y) | RC15 | 7 | Pending |
| A1-19 | low | Team pickers in the results form are colour-only | Bug (a11y) | RC15 | 7 | Pending |
| A1-20 | low | Month-grid day buttons are bare numbers | Bug (a11y) | RC15 | 7 | Pending |
| A1-22 | low | Activity log shows raw internal action keys | UX | RC15 | 7 | Pending |
| A1-23 | low | Logins drown out admin actions in the activity log | UX | RC15 | 7 | Pending |
| A1-24 | low | Background animations ignore "reduce motion" | Bug (a11y) | RC15 | 7 | Pending |
| A1-10 | low | Players download the whole admin app | Opt | — | 7 | Pending |
| N-K01 | low | Tablet/desktop stays a phone column | Opt | RC15 | — | Deferred (plan §9: no desktop redesign) |

Count: 52 rows (A1-01…A1-24 and 28 N-…).

## Batch 1 — data integrity and concurrency

What changed (server `server/index.js`, migration `db/migrations/019_integrity_guards.sql`, client `client-next/src/lib/api.js`, `lib/store.jsx`, `screens/Live.jsx`, `screens/admin/Admin.jsx`):

- **Credits (N-G04).** Player register and admin add now lock the player row and take the credit with a conditional `UPDATE … WHERE credits > 0` inside the transaction. The registration is marked paid only if that decrement actually happened.
- **Duplicate requests.** Repeating "I'm coming" on an active registration is a no-op: it keeps the place in line and the payment and never spends a second credit (before: the repeat reset `payment_confirmed` to false after a credit had been spent, and moved the player to the back). Admin re-adding an already-paid active player keeps the payment. The client shares one in-flight request for identical writes (double taps on plain buttons).
- **Live games (N-E01).** Kick-off locks the pitch and must name the game it continues from (`afterGameId`); a stale view gets 409. *Revised in the follow-up below: the original 60 s same-pairing heuristic and `game_results.created_at` were replaced by idempotency keys.*
- **Stale goals (N-E02).** A live goal (`expectLatest`) for a game that is no longer the pitch's newest is refused (409, Hebrew message), checked under the pitch lock. *Revised below: now mandatory for every client (the classic app sends `backfill` for deliberate edits of older games).*
- **Two admins (N-B03).** The round edit sheet sends only the fields the admin changed, plus `expect` = the value each field had when the sheet opened. The server compares under a row lock and returns 409 with the current values if someone else changed one of those fields; different fields from two admins both save. Stage changes and registration switches send `expect` too. On any 409 the client reloads. The edit form no longer resets if data refreshes while it is open.
- **Standby hold (A1-02/A1-15).** New `registrations.held_on_standby`. "Move to standby" and the outgoing side of "replace with standby" set it; the automatic queue never seats a held registration. It is cleared by any explicit admin move (add, bench, reorder, status change, replace) or by the player re-registering after leaving. The freed seat goes to the next in line immediately.

Not in this batch (by design): score-vs-scorers consistency (N-F02) needs decision D2; live auto-sync is Batch 2/6.

## Batch 1 — follow-up (review of 2026-12-06)

1. **No time window for duplicate games.** The 60-second heuristic is gone. A kick-off must say which game it continues from (`afterGameId`, `null` for the first game); under the pitch lock the server refuses (409 `game_started`) if that isn't the pitch's newest game. A rematch of the same two teams right after a 0:0 is a normal new game (r01). Retries and double sends are made idempotent by a `clientKey` (one per kick-off / per goal), backed by unique partial indexes, not by time.
2. **The classic app can't bypass the guards.** The server now *requires* them: a kick-off without `afterGameId`, a goal without `expectLatest` or an explicit `backfill`, or a round edit that changes a guarded field without `expect` gets **428** with "האפליקציה התעדכנה — רעננו את הדף ונסו שוב" and changes nothing (r01). The classic app was updated to send them (kick-off, goals: newest game = `expectLatest`, an older game the player opened = `backfill`; round edits send only changed fields + `expect`; stage/registration toggles send `expect`) and reloads on 409. Old open tabs simply get the "refresh" message — the classic app has no offline cache, so a reload always gets the current code. Credits, the standby hold and registration idempotency were already unconditional on the server. The queue rebalance is also serialised per round now (in-process queue; the API is a single process), so concurrent admin screens can't interleave it.
3. **Migration 019 on a copy of production** (see below).
4. **Audit 1 count, corrected:** the 7 failures were 5 sheet failures (02 rain push-offer, 04 payment link, 04 add player, 05 team colour, 07 edit game score) + 2 Live overflow (10-ux 320 px, 375 px). The earlier summary said "6 sheet", which was wrong.
5. **Stale-goal test.** `a05` used to read `goals.at(-1)` — the goal list has no order, so when the stale goal was correctly *refused* it picked an older goal of game 1 and reported "previous game". It now compares the previous game's stored score before and after, checks whether the new game got the goal, and otherwise whether the phone showed the refresh prompt. Outcomes: `previous game` (bug), `new game` or `refused with a refresh prompt` (pass), `lost silently` (fail). **Proof it still catches the bug:** run against the pre-fix code (`c987f9b`, temporary worktree, current tests): `A05 goal from a stale screen … → previous game` (fail), and A05 duplicate kick-off → 2 games, A02 two admins → venue lost (both fail). On the fixed code all three pass.

## Migration 019 verification

Done on 2026-12-06 against a throw-away copy of `badat_football` (`pg_dump -Fc`, read-only on production; restored into a temporary database, which was dropped afterwards together with the dump). Production itself was not touched.

- **Starting point:** production is at 018 (`penalty_winner_id`, `paid_days` present); none of 019's columns exist. 14 rounds, 525 registrations, 190 games, 315 goals.
- **Conflicts:** none possible by construction (new nullable/defaulted columns; the unique indexes cover only non-NULL keys, and every existing key is NULL). Checked anyway: no duplicate `(pitch, sort_order)`, no duplicate registrations, no negative credits.
- **Run:** whole migration in one transaction with `lock_timeout = 3s`: ≈4 ms total. Locks: ACCESS EXCLUSIVE on `game_results`, `goal_events`, `registrations` (plus SHARE for the index builds) for those milliseconds — no table rewrite (constant defaults are metadata-only on PG 16).
- **Idempotent:** re-running it is a no-op (all `IF NOT EXISTS`).
- **Rollback:** `019_integrity_guards.down.sql` removes exactly what 019 adds; verified down → up on the copy. Roll back the API first (the new API needs the columns).
- **Backup:** take `pg_dump -Fc` immediately before applying (documented in the migration header). Run with `psql -1 -v ON_ERROR_STOP=1`.
- **Found while checking (pre-existing, not caused by 019, left untouched):** one registration in a closed July 2026 round is `standby` while the player still holds a team seat. Also, the database server reports a *collation version mismatch* (created with glibc 2.41, running 2.31) on `badat_football`, `template1` and `postgres`; PostgreSQL recommends `REINDEX` + `ALTER DATABASE … REFRESH COLLATION VERSION`. That is an infrastructure task outside this plan — flagged, not acted on.

## Batch 2 — shared UI infrastructure

- **One back stack** (`client-next/src/lib/backstack.js`, new) owns `popstate`. All open sheets share one history entry; Back closes only the topmost and re-arms for the rest; a sheet closed by code removes the entry only when it was the last one, and that single `history.back()` is recognised and ignored (it used to close the parent or a sheet that had just opened — A1-01, A1-14, A1-12). History writes wait for it, so entries stay in order.
- **Sheet** (`ui/kit.jsx`) registers with the stack: `role="dialog"`, `aria-modal`, labelled by its title, takes focus, Tab is trapped, Escape closes the top sheet only, focus returns to the opener, `.app` and lower sheets are `inert`, body scroll lock is counted (N-J01).
- **Tabs** get history entries; Back walks previous tabs before leaving the app; automatic corrections (first launch, lost permission) replace instead of push (N-I04).
- **Auto-refresh** (`lib/store.jsx`): on focus, on becoming visible, on reconnect, and every 10 s (staff) / 30 s (players) while visible. Skipped while a write is in flight or a refresh runs; unchanged data isn't stored (no re-render). Sheets stay open, scroll and tab are untouched, forms keep typing (round editor seeds once per opening; subscription editor re-seeds only on real value changes). Live keeps its 8 s poll, now silent and also refreshing on focus/visible (N-B04). Polling was chosen over SSE/WebSockets: one small club, existing endpoints, no new infrastructure.
- **Errors** (`lib/api.js`): server messages are shown only if Hebrew; otherwise a Hebrew message per status (500 → "משהו השתבש בשרת…"); offline → "אין חיבור לאינטרנט…"; 20 s timeout → "ייתכן שהפעולה נשמרה. המסך יתעדכן…" and a refresh; 409/404 refresh the screen. A global offline bar shows while the device has no network (N-I02, N-I01).
- **Session expiry:** any signed-in request answered 401 returns to login with "פג תוקף ההתחברות — התחברו שוב" and the phone number filled in (N-I03). Invalid invite link → login with a clear reason (A1-11).
- **Failed operations keep input:** sheets close only on success (verified for the round editor with a 500 and offline, then a successful retry).

## Product decisions (approved 2026-12-06)

| # | Decision | Status |
|---|---|---|
| D1 | Assistant (`stats_admin`) runs the whole matchday lifecycle; money, credits, payments, subscriptions, round deletion, club settings and roles are full-admin only; server + UI. Final answers (2026-12-06): assistants **may create rounds** (default price/payment config only, no financial fields), **may change date/time/place incl. postponing**, **may approve/reject join requests**. | Approved — Batch 5 |
| D2 | Raising a score asks "who scored" with "Unknown"; lowering a score removes a goal record so goals and score always match; fast during live games. | Approved — Batch 6 |
| D3 | Publishing a month does not remove membership; a clear payment deadline; before publishing show affected players, the deadline, payment requests and notify them; paid / pending / overdue shown; existing rules applied after the deadline. Admin permissions fully independent of membership; admins are not exempt from paying. | Approved — Batch 4 |
| D4 | After postponing, admin may reset confirmations with a deadline; payments and credits kept; players confirm or decline; confirmed / pending / declined shown; no automatic release — bulk "release unconfirmed" + individual overrides; no default penalty for players who can't make the new date; paid players resolved through existing credit mechanisms, no automatic refunds; flag published lineups that need changes. | Approved — Batch 3 |
| D5 | Sequential pitch filling preferred; keep priority rules, balancing and manual overrides. Show current vs proposed examples for several player counts before changing the algorithm. | Approved — examples first |
| D6 | Moving a paid player to standby keeps the payment; standby and payment are independent; admin resolves payment/credit if they don't play. | Approved — implemented in Batch 1 |

## Batch 3 — matchday lifecycle

**Queue architecture.** `GET /api/admin` no longer rebalances — reads are read-only (verified: five admin refreshes leave every registration byte-identical, r03). The queue is re-derived only by business events: registration, cancellation, payment confirmation, admin queue moves (standby, replace, reorder, status), capacity changes, and membership changes (subscription publish / payment / un-payment, player membership edit → all open rounds). Each rebalance runs in **one database transaction holding the round's row lock** (`SELECT … FOR NO KEY UPDATE`), and every other seat/team decision (register, admin add, bench, team assign, swap, fill-from-standby, cancel, postpone, reconfirm, release, registration PATCH, standby, replace, reorder) takes the same lock first, so they apply one after another against committed state — the in-process queue from Batch 2 is gone. Lock order is always round → player. Priorities, eligibility, payment and "complete pitch" rules are unchanged.

**Standby promotion (N-C02).** Every standby → seat move found by the rebalance writes an in-app notice in the same transaction (exactly once per real promotion; the player whose own tap caused it is not notified). The text says whether payment is needed and how much; the inbox has a direct "לכרטיס ולתשלום" button. Push is attempted after commit when push keys are configured. In the queue, each waiting player shows *why*: "ממתין למגרש מלא: 3/4", "מקום 2 בתור · מגרש נוסף נפתח כשיצטרפו עוד 3", "הועבר להמתנה ע״י מנהל", "ההרכבים נבנו — נכנס רק אם תכניסו אותו".

**Cancellations.** Before confirming, the player sees what cancelling means for them, from the existing rules only (N-C03, N-D03): seat goes to the next in line / team stays short until the admin brings someone in / leaving the waiting list; subscription unchanged / paid money or credit is not returned automatically — the admin decides. Repeated cancels are no-ops. Seated players can't cancel themselves once a game has been recorded (409 "המשחקים כבר התחילו… דברו עם המנהל"); the admin override is unchanged (N-E03). The admin's cancellation cards show what was paid: מנוי / שילם ₪ / שילם בזיכוי / לא שילם (N-C01); a decline caused by a postponement is labelled as such. Duplicate credit grants were already blocked; now also safe when two admins approve at the same moment (round lock).

**Published lineups and replacement (N-D04).** A late cancellation on a published team writes one in-app notice to all staff (admins + assistants) naming the team. The round screen shows a "קבוצות חסרות" card **at the top** (it used to sit in the second column, below the stage on a phone) with "השלמה מהמתנה" per team → the standby list in queue order with payment state → one tap puts that player into that team only (`POST /api/admin/teams/:id/fill`): no other team changes, nothing is rebuilt; refused if the team is already full or the player is no longer waiting (two admins filling at once: one wins, the other gets 409). The incoming player gets a notice naming their team (and the payment step if needed).

**Postponement and reconfirmation (D4, N-D01, N-D02).** `POST /api/admin/matches/:id/postpone` (new date / time / place, optional reconfirmation + deadline, optional push for full admins). Keeps the previous date/time/place for display; every registered player gets an in-app notice "היה … עכשיו …" — always. With reconfirmation, everyone registered becomes `pending`; players answer on the ticket ("מגיע" / "לא יכול במועד החדש"); admins see confirmed / pending / declined, can mark someone as confirmed, release one, or release all who haven't confirmed (each released player is told once). Past the deadline nothing happens by itself — the card turns red: "המועד לאישור עבר — N לא אישרו. אף אחד לא שוחרר אוטומטית." Payments, credits and team places are never touched by the postponement; a decline/release is a cancellation with its payment intact on the row, labelled "not the player's doing", and lands in the admin's review — no automatic refund. With people registered, the round's edit sheet sends date/time/place changes to this flow; a plain date edit through the API (e.g. the classic app) still records "היה …" and notifies players in-app.

**Also in this batch:** first registrants see "נרשמת! המגרש נפתח כשיהיו 15 נרשמים — כרגע 3/15" instead of "ברשימת ההמתנה" (A1-13); the ticket says "שולם בזיכוי" (N-C04); a new round can open registration from the creation sheet (both switches off by default) (N-A01); the round header wraps on 320 px phones (a sideways overflow introduced by the new "דחייה" button, caught by r02).

**Migration 020** (`db/migrations/020_matchday_lifecycle.sql`, rollback `.down.sql`; applied to the test database only): `registrations.paid_with_credit` (backfilled from `credit_used` audit entries), `registrations.reconfirm_state`, `matches.previous_match_date / previous_starts_at / previous_location / rescheduled_at / reconfirm_deadline`, `notification_log.kind / match_id`. Metadata-only column adds plus one small UPDATE. Not yet verified on a production copy — will be done the same way as 019 before any deploy.

**Business behaviour changes (all within approved decisions):** promotions, late cancellations on published teams, fills and postponements now create in-app notices (and push for promotions/fills/late cancellations when push keys are configured — **this means real players will start receiving these pushes after deploy**); self-cancel blocked after games start; postponement no longer possible as a silent date edit from the /next/ edit sheet when people are registered.

**Test adaptations (workflow changed by an approved decision — assertions unchanged):** audit `a02` (two admins): admin A now changes the place through "דחייה" instead of the edit sheet; `a04` (postponement): the measured postpone uses the new flow, the reconfirmation detector also recognises the new wording, and the cancelling member first answers the reconfirmation; baseline `03`: the first registrant now expects "המגרש נפתח כשיהיו 15 נרשמים" and records A1-13 only if the waiting-list wording returns. Product label fix made for testability and clarity: the create sheet's switches read "לפתוח את ההרשמה כבר עכשיו? · מנויים / שחקנים חד־פעמיים" (they had contained the round card's switch label as a substring).

**Results (2026-12-06):** baseline 97/99 (2 = Live overflow at 320/375 px, A1-03, Batch 6); audit 2 66/78 incl. r01 10/10, r02 8/8, r03 11/11; business-state checks 196/207. The 12 audit failures are all later batches: N-A02 (invite link, B5), N-F01/F02/F03 (B6), N-G01/G02/G03 (B4), N-H02 (B5), contrast + tablet/desktop layout (B7 / deferred), WebKit (blocked on this host).

**New regression tests:** `e2e/audit2/r03-matchday-lifecycle.spec.js` (11 scenarios: last-seat race, promotion + single notice, read-only refresh + manual standby, paid/unpaid/credit/subscriber cancellations + concurrent credit approval, late cancel + concurrent fill + retry, cancel after games start + admin override, postpone before lineups with reconfirm/confirm/decline/release one/release all by two admins/past deadline/money untouched/stale postpone, postpone after lineups + decline, and three UI flows), each ending with data invariants (nobody out of the round on a team, no duplicates, no oversized team, seats ≤ capacity). r02's push-offer test now follows the edit → postpone hand-over (same A1-12 pattern), and its error test edits the banner (date/place moved to the postpone flow).

## D5 — pitch allocation: current vs proposed (for approval; nothing changed)

Team sizes per pitch after "איזון אוטומטי" (pitch 1 is the senior pitch). Simulated with the exact sizing logic of `autoBalance` in `server/index.js`; ratings don't change the counts.

| Pitches × (teams × size) | Seated players | Today (pitch 1 · pitch 2 · …) | Sequential (proposed) |
|---|---|---|---|
| 1 × (3×5) | 13 | 5·4·4 | 5·4·4 |
| 2 × (3×5) | 30 | 5·5·5 \| 5·5·5 | 5·5·5 \| 5·5·5 |
| 2 × (3×5) | 25 | 5·4·4 \| 4·4·4 | 5·5·5 \| 4·3·3 |
| 2 × (3×5) | 20 | 4·3·3 \| 4·3·3 | 5·5·5 \| 2·2·1 |
| 2 × (3×5) | 17 | 3·3·3 \| 3·3·2 | 5·5·5 \| 1·1·0 |
| 2 × (3×5) | 20, 4 seniors | 4·3·3 \| 4·3·3 | 5·5·5 \| 2·2·1 |
| 3 × (3×5) | 38 | 5·4·4 \| 5·4·4 \| 4·4·4 | 5·5·5 \| 5·5·5 \| 3·3·2 |
| 2 × (2×6) | 18 | 5·4 \| 5·4 | 6·6 \| 3·3 |
| 2 × (3×4) | 14 | 3·2·2 \| 3·2·2 | 4·4·4 \| 1·1·0 |

**When this happens at all:** pitches open automatically only in complete groups, and before lineups seats are only handed out in complete groups, so normally the seated count is an exact multiple and both methods give full pitches (row 2). The difference appears only when an admin added a pitch by hand, when people cancelled after teams were built and the admin re-balances, or when team size / teams per pitch were changed.

**Proposed rule:** fill pitch 1 completely (seniors first, then the highest-rated others — as today when there are enough players), then pitch 2, and so on; inside each pitch, the existing balancing (fewest players first, then lowest total rating) is unchanged. Manual moves, standby holds and priority rules are untouched.

**The open question is the leftover partial pitch** (rows 4, 5, 9 show 2·2·1 or 1·1·0, which can't be played). Options:
- **(a)** spread the leftover over the last pitch's teams (as in the table) — everyone is on a team, but the last pitch is unplayable until the admin acts;
- **(b)** leave the leftover on the bench (unassigned) with a clear "N שחקנים בלי קבוצה" prompt — the admin decides (add them to full teams as subs, or open a smaller game);
- **(c)** keep today's spread only when the leftover is less than half a pitch, else sequential.

**Recommendation:** sequential + (b). It never creates an unplayable pitch silently and keeps the admin in control. Waiting for your approval before changing `autoBalance`.

## Maintenance items (production, not part of any batch; nothing changed)

- **M1 · Stale team seat (data).** In production one registration in a closed July 2026 round (status `stats_published`) is `standby` while the player still holds a team place. Probably from before the cancel/standby paths released team seats. Harmless for current rounds; affects only that round's historic lineup display. Fix = a one-row correction after you decide which is right (was the player on the team or not?).
- **M2 · Collation version mismatch (infrastructure).** The PostgreSQL server reports databases created with glibc collation 2.41 running on 2.31 (`badat_football`, `postgres`, `template1`). Text indexes may order differently than when built. Recommended by PostgreSQL: `REINDEX DATABASE` + `ALTER DATABASE … REFRESH COLLATION VERSION`, in a maintenance window, after a backup. Also blocks `createdb` from `template1` (copies must use `template0`).

## Outstanding decisions (need your approval)

1. **D5** — sequential filling and what to do with a leftover partial pitch (above).
2. **Cancelling when registration is closed.** Today the player's "ביטול השתתפות" button only shows while registration is open; once the admin closes registration a registered player can't cancel in the app (the server would allow it). Should registered players always be able to cancel (until games start)? Not changed.
3. **Reviews with nothing to decide.** Every cancellation waits for "זיכוי / בלי זיכוי", including unpaid one-timers and standby players who never paid. Should those close automatically ("אין תשלום — נסגר")? Not changed (eligibility rule).
4. **Being moved back to standby** (capacity reduced before lineups) creates no notice today. Should it? Not changed.

## D1 — permission matrix (approved 2026-12-06, to implement in Batch 5)

Today every `/api/admin/*` endpoint accepts `admin` and `stats_admin` alike, except notifications (full admin). Proposed (A = assistant allowed, F = full admin only):

| Area | Endpoint(s) | Today | Proposed |
|---|---|---|---|
| Read admin data | `GET /api/admin` | A | A (financial fields stay visible read-only) |
| Create round | `POST /matches` | A | A — with the club's default price and payment configuration; price/payment fields refused for assistants |
| Round stage, registration switches, roster visibility | `PATCH /matches/:id` (`status`, `*_can_register`, `roster_published`) | A | A |
| Round date / time / place (postponement) | `PATCH /matches/:id` (`match_date`, `starts_at`, `location`), `POST /matches/:id/postpone`, reconfirm release | A | A (push option stays full-admin, as all push) |
| Round price, payment link, team size, banner | `PATCH /matches/:id` (`one_time_price`, `payment_link`, `players_per_team`, `teams_per_pitch`, `banner`) | A | F for price/link; A for team size/banner |
| Delete round | `DELETE /matches/:id` | A | F |
| Attendance / queue | `POST /matches/:id/registrations`, `/bench`, `/registrations/:id/standby`, `/replace-with-standby`, `/reorder`, `PATCH /registrations/:id` (`status`) | A | A |
| Payments | `PATCH /registrations/:id` (`payment_confirmed`), `POST /registrations/:id/payment-link` | A | F |
| Cancellation review & credits | `PATCH /registrations/:id` (`cancellation_review`, `credited`) | A | F |
| Pitches | `POST /matches/:id/pitches`, `PATCH /pitches/:id` | A | A |
| Delete pitch (removes its teams and results) | `DELETE /pitches/:id` | A | F |
| Teams | `PATCH /teams/:id`, `POST /teams/:id/players`, `/swap-players`, `/autobalance` | A | A |
| Results | `POST /pitches/:id/games`, `PATCH/DELETE /games/:id`, goals, `/standouts` | A | A |
| Player ratings, notes | `PATCH /players/:id` (`attack`, `defense`, `fitness`), notes GET/POST | A | A |
| Approve / reject join requests | `PATCH /players/:id` (`status` pending → active/blocked) | A | A |
| Player identity, role, other status changes, membership, credits | `PATCH /players/:id` (`full_name`, `phone`, `role`, `status` otherwise, `is_monthly_member`, `credits`) | A (role change already blocked for self) | F |
| Delete player | `DELETE /players/:id` | A | F |
| Registration answers (personal data) | `GET /players/:id/registration-answers` | A | F |
| Club settings, payment links | `PATCH /settings/:key` | A | F |
| Subscriptions (all) | `/subscriptions…` | A | F |
| Registration questionnaire | `/registration-questions…` | A | F |
| Notifications | `/notifications…` | F | F |

Enforcement: one server helper checks the role per endpoint **and per field** (e.g. a `PATCH /registrations/:id` carrying `payment_confirmed` from an assistant → 403 "פעולה זו שמורה למנהל ראשי"); the UI hides the same controls for assistants. New Batch 3 endpoints follow the same split: fill-from-standby, postpone and reconfirmation release are matchday (A).
