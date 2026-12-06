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
| A1-01 | high | Closing a sheet also closes the next/parent sheet | Bug | RC3 | 2 | **Fixed** (B2, r02 + baseline) |
| A1-14 | high | Confirm inside a sheet also closes the parent sheet | Bug | RC3 | 2 | **Fixed** (B2, dup of A1-01) |
| A1-12 | high | Rain push-offer closes by itself | Bug | RC3/RC8 | 2 | **Fixed** (B2, r02) |
| N-I04 | medium | Android back leaves the app instead of previous tab | Bug | RC3 | 2 | **Fixed** (B2, r02 + a09) |
| N-J01 | medium | Sheets aren't real dialogs (focus, Escape, trap) | Bug | RC3 | 2 | **Fixed** (B2, r02 + a10) |
| N-B04 | medium | Admin screens never refresh on their own | UX | RC4 | 2 | **Fixed** (B2, r02 + a02) |
| N-I02 | low | Server errors reach the player in raw English | UX | RC5 | 2 | **Fixed** (B2, r02 + a09) |
| N-I03 | low | Expired session drops to login without saying why | UX | RC5 | 2 | **Fixed** (B2, r02 + a09) |
| A1-11 | medium | Invalid invite code has no clear message | UX | RC5 | 2 | **Fixed** (B2, baseline 01) |
| N-C02 | high | Standby player who gets a seat is never told | UX | RC6 | 3 | Pending |
| N-D01 | high | Postponed round changes date silently | UX | RC6/RC8 | 3 | Pending |
| N-D02 | medium | No way to ask players to re-confirm after a date change | Rule | RC8 | 3 | Approved (D4) — Batch 3 |
| N-D03 | medium | Cancel copy promises auto-replacement after lineups | Bug (copy) | RC7 | 3 | Pending |
| N-D04 | high | Team short after lineups raises no alert | UX | RC7 | 3 | Pending |
| N-E03 | medium | Players can cancel a match they're already playing | Bug | RC7 | 3 | Pending (approved in plan §2) |
| A1-13 | medium | First registrants are told they're on the waiting list | Bug (copy) | RC9 | 3 | Pending |
| N-A01 | medium | New round opens with registration closed, nothing says so | UX | RC9 | 3 | Pending |
| N-C01 | medium | Cancellation alert doesn't say whether the player paid | UX | RC10 | 4 | Pending |
| N-C03 | medium | Paying player isn't told what happens to the money on cancel | UX (copy) | RC10 | 4 | Pending |
| N-C04 | low | Spending a credit is invisible to the player | UX | RC10 | 4 | Pending |
| N-G01 | medium | After joining the subscription there's no way to pay | UX | RC10 | 4 | Pending |
| N-G03 | high | New month silently downgrades unpaid members (incl. admins) | Rule + UX | RC11 | 4 | Approved (D3) — Batch 4 |
| N-G02 | medium | Un-marking a paid subscription is one unconfirmed tap | UX | RC12 | 4 | Pending |
| N-H02 | high | Assistants have full admin power except push | Rule | RC13 | 5 | Approved (D1) — matrix below awaits sign-off |
| N-F01 | medium | Un-publishing a finished round is one unconfirmed tap | UX | RC12 | 6 | Pending |
| A1-16 | medium | Deleting a goal has no confirmation or undo | UX | RC12 | 6 | Pending (Undo, per plan §6) |
| A1-17 | low | "Delete game" uses native confirm() | UX | RC12 | 6 | Pending |
| A1-21 | low | Deleting a scheduled notification has no confirmation | UX | RC12 | 5 | Pending |
| A1-05 | medium | Stage's main action is below the fold on a phone | UX | RC16 | 5 | Pending |
| N-A02 | low | Invite link buried in Club → Settings | UX | RC16 | 5 | Pending |
| A1-04 | medium | Re-balancing spreads players thinly over every open pitch | Rule | — | — | Approved (D5) — examples first |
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
| D1 | Assistant (`stats_admin`) keeps matchday operations; money, credits, payments, subscriptions, round deletion, club settings and roles are full-admin only; enforced on server and hidden in UI. | Approved in principle — matrix below needs sign-off before implementation |
| D2 | Raising a score asks "who scored" with "Unknown"; lowering a score removes a goal record so goals and score always match; fast during live games. | Approved — Batch 6 |
| D3 | Publishing a month does not remove membership; a clear payment deadline; before publishing show affected players, the deadline, payment requests and notify them; paid / pending / overdue shown; existing rules applied after the deadline. Admin permissions fully independent of membership; admins are not exempt from paying. | Approved — Batch 4 |
| D4 | After postponing, admin may reset confirmations with a deadline; payments and credits kept; players confirm or decline; confirmed / pending / declined shown; no automatic release — bulk "release unconfirmed" + individual overrides; no default penalty for players who can't make the new date; paid players resolved through existing credit mechanisms, no automatic refunds; flag published lineups that need changes. | Approved — Batch 3 |
| D5 | Sequential pitch filling preferred; keep priority rules, balancing and manual overrides. Show current vs proposed examples for several player counts before changing the algorithm. | Approved — examples first |
| D6 | Moving a paid player to standby keeps the payment; standby and payment are independent; admin resolves payment/credit if they don't play. | Approved — implemented in Batch 1 |

## D1 — permission matrix (proposal for sign-off)

Today every `/api/admin/*` endpoint accepts `admin` and `stats_admin` alike, except notifications (full admin). Proposed (A = assistant allowed, F = full admin only):

| Area | Endpoint(s) | Today | Proposed |
|---|---|---|---|
| Read admin data | `GET /api/admin` | A | A (financial fields stay visible read-only) |
| Create round | `POST /matches` | A | **Question** — proposed F (sets price) |
| Round stage, registration switches, roster visibility | `PATCH /matches/:id` (`status`, `*_can_register`, `roster_published`) | A | A |
| Round date / time / place (postponement) | `PATCH /matches/:id` (`match_date`, `starts_at`, `location`) | A | **Question** — proposed A for date/time/place, since postponing is matchday work |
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
| Player identity, role, status (approve/block join), membership, credits | `PATCH /players/:id` (`full_name`, `phone`, `role`, `status`, `is_monthly_member`, `credits`) | A (role change already blocked for self) | F (**question:** approving join requests — A or F?) |
| Delete player | `DELETE /players/:id` | A | F |
| Registration answers (personal data) | `GET /players/:id/registration-answers` | A | F |
| Club settings, payment links | `PATCH /settings/:key` | A | F |
| Subscriptions (all) | `/subscriptions…` | A | F |
| Registration questionnaire | `/registration-questions…` | A | F |
| Notifications | `/notifications…` | F | F |

Enforcement: one server helper checks the role per endpoint **and per field** (e.g. a `PATCH /registrations/:id` carrying `payment_confirmed` from an assistant → 403 "פעולה זו שמורה למנהל ראשי"); the UI hides the same controls for assistants. Three questions are marked above.
