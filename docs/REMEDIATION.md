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
| N-C01 | medium | Cancellation alert doesn't say whether the player paid | UX | RC10 | 4 | **Verified** (B3: r03 + audit 2; B4: unconfirmed-but-requested shown as "בדקו אם שילם", r04) |
| N-C03 | medium | Paying player isn't told what happens to the money on cancel | UX (copy) | RC10 | 4 | **Verified** (B3: r03 + audit 2) |
| N-C04 | low | Spending a credit is invisible to the player | UX | RC10 | 4 | **Verified** (B3: r03 + audit 2) |
| N-G01 | medium | After joining the subscription there's no way to pay | UX | RC10 | 4 | **Verified** (B4: r04 + a07) |
| N-G03 | high | New month silently downgrades unpaid members (incl. admins) | Rule + UX | RC11 | 4 | **Verified** (B4, D3: r04 + a07) |
| N-G02 | medium | Un-marking a paid subscription is one unconfirmed tap | UX | RC12 | 4 | **Verified** (B4: r04 + a07) |
| N-H02 | high | Assistants have full admin power except push | Rule | RC13 | 5 | **Verified** (B5: D1 matrix server + UI; r05 + a08) |
| N-F01 | medium | Un-publishing a finished round is one unconfirmed tap | UX | RC12 | 6 | **Verified** (B6: informed swipe-confirm, server-enforced; r06 + a06) |
| A1-16 | medium | Deleting a goal has no confirmation or undo | UX | RC12 | 6 | **Verified** (B6: immediate removal + undo; r06 + baseline 06) |
| A1-17 | low | "Delete game" uses native confirm() | UX | RC12 | 6 | **Verified** (B6: in-app confirmation; r06 + baseline 06) |
| A1-21 | low | Deleting a scheduled notification has no confirmation | UX | RC12 | 5 | **Verified** (B5 follow-up: confirm with keep / pause instead / delete; r05b + baseline 09) |
| A1-05 | medium | Stage's main action is below the fold on a phone | UX | RC16 | 5 | **Verified** (B5 follow-up: registration controls in the header; swipe on the first screen at 320–390 px; r05b + u06) |
| N-A02 | low | Invite link buried in Club → Settings | UX | RC16 | 5 | **Verified** (B5: players panel + add-player search; r05 + a01) |
| A1-04 | medium | Re-balancing spreads players thinly over every open pitch | Rule | — | 3f | **Verified** (D5 approved 2026-12-07: r03b) |
| N-F02 | medium | Editing a score by hand leaves scorers out of sync | Rule | RC14 | 6 | **Verified** (B6, D2: score = goal records, unknown scorer; r06 + a06) |
| N-F03 | medium | Last week's table disappears when the next round opens | UX | RC14 | 6 | **Verified** (B6: last published table, labelled; r06 + a06) |
| A1-03 | high | Live screen scrolls sideways below 390px | Bug | RC15 | 6 | **Verified** (B6: 320–430 px, night + day; r06 + u06 + baseline 10) |
| A1-06 | low | Whistle and horn load from the classic app's files | Bug | RC15 | 6 | **Verified** (B6: own files under /next/sounds; r06b) |
| A1-07 | medium | Day theme: lime accent text fails contrast | Bug (a11y) | RC15 | 7 | **Verified** (B7: day tokens ≥ 4.5:1; axe 0 on all screens; a11 day-sheet check passes; r07b) |
| A1-08 | low | Subscription "paid" switch has no name | Bug (a11y) | RC15 | 7 | **Verified** (B7: "שולם · <name>"; r07b) |
| A1-09 | low | Small tap targets in admin settings and filters | UX | RC15 | 7 | **Verified** (B7: 44 px hit areas; r07b) |
| A1-18 | low | Match-clock −/+ buttons have no accessible name | Bug (a11y) | RC15 | 7 | **Verified** (B6 clock + B7 every stepper labelled; r07b) |
| A1-19 | low | Team pickers in the results form are colour-only | Bug (a11y) | RC15 | 7 | **Verified** (B7: names on shirts; r07b) |
| A1-20 | low | Month-grid day buttons are bare numbers | Bug (a11y) | RC15 | 7 | **Verified** (B7: date + state; r07b) |
| A1-22 | low | Activity log shows raw internal action keys | UX | RC15 | 5 | **Verified** (B5: r05) |
| A1-23 | low | Logins drown out admin actions in the activity log | UX | RC15 | 5 | **Verified** (B5: r05) |
| A1-24 | low | Background animations ignore "reduce motion" | Bug (a11y) | RC15 | 7 | **Verified** (B7: reduced motion stops decoration; r07b + baseline 10) |
| A1-10 | low | Players download the whole admin app | Opt | — | 7 | **Verified** (B7: lazy admin chunk, measured; r07b) |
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

## Product decisions (approved 2026-12-07)

| # | Decision | Status |
|---|---|---|
| D5 | Sequential pitch filling by default; registration priority and eligibility unchanged; existing balancing inside each pitch; leftovers are **not** spread over incomplete teams — they wait on a clearly labelled bench with the reason; the admin assigns them by hand or opens an incomplete pitch; manual overrides kept; published teams never redistributed silently; bench ≠ standby (registration, attendance and payment states unchanged). | Implemented — Batch 3 follow-up |
| D7 | Registered players may cancel after registration closes, until games start. Closing registration only stops new sign-ups. Deadlines/penalties, the review workflow, standby promotion and the short-team workflow unchanged. After games start only an admin removes a seated player. | Implemented — Batch 3 follow-up |
| D8 | Cancellation reviews with genuinely nothing to decide close automatically, with the reason in the activity log. Never auto-closed when a credit/refund, penalty, justified/unjustified, eligibility or any other admin decision may be needed. | Implemented — Batch 3 follow-up |
| D9 | A confirmed player who loses their seat because capacity went down gets an in-app notice (push when available), saying they're on standby; payment and credit kept; ticket updated; no duplicates from refreshes, retries or repeated queue runs. | Implemented — Batch 3 follow-up |
| D3a | The payment deadline checks **payment for the new month**: publishing sets a deadline (default: two days before the month's first game, 12:00, editable); until then nobody's membership changes; at the deadline members who haven't paid this month (or a later published one) become one-time players; a late payment restores membership at once (as before). | Implemented — Batch 4 |
| D10 | Deleting a round (full admin only): summary first (affected players, cash payments, credits used); every credit used for the round is restored automatically, exactly once, in the same transaction as the deletion; cash is never refunded automatically — each payment becomes an open item for the admin; audit of the deletion, credits and open payments; affected players notified; explicit confirmation required; rounds with recorded results can't be deleted this way. | Implemented — Batch 4 |
| D11 | Senior players don't displace earlier registrants; seats follow registration order, seniority only decides the pitch; conflicts are shown to the admin, not resolved automatically. | Implemented — Batch 4 follow-up |
| D12 | Cancellation after a payment request stays for the admin as "ממתין לאישור תשלום" (the app knows only that payment isn't confirmed). | Implemented — Batch 4 follow-up |
| D13 | Open months without a deadline: warn + direct action, affected members shown first, no automatic deadline, no retroactive downgrade, no immediate transition. | Implemented — Batch 4 follow-up |
| D14 | Queue notices before lineups: accurate status and full history; no immediate push for temporary flips; consolidated; meaningful changes still told; after publication immediate. | Implemented — Batch 4 follow-up |
| D15 | Classic app: financial flows that need the new app explain it and link to /next/; safeguards unchanged. | Implemented — Batch 4 follow-up |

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

## Batch 3 follow-up (approved decisions of 2026-12-07)

- **D5 sequential filling (A1-04).** `autoBalance` rewritten: players are taken in registration order; the first pitch always gets everyone up to its size; each further pitch is used only if it can be filled completely; inside the placed group, senior pitches take seniors first, then by rating; inside each pitch the existing balancing is unchanged. Leftovers stay seated (status and payment untouched) on the team builder's bench, which now says why: "N רשומים עם מקום ובלי קבוצה — לא מספיק למגרש מלא נוסף (x/y)". The admin places them by hand, onto a pitch with free places ("שיבוץ במגרש N"), or opens an incomplete pitch ("מגרש חסר"; `POST /api/admin/matches/:id/place-bench` with `pitchId` or `newPitch`). Rebuilding runs under the round lock and is refused on published lineups without explicit consent (`confirmPublished`, swipe "החליקו לשינוי ההרכבים"). Putting a not-yet-seated player on a team now keeps their payment state honest (unpaid one-timer → "payment pending", not "attending"). Verified against every example in the D5 table that fits the test club (r03b).
- **D7 cancel after registration closes.** The ticket's cancel button no longer depends on registration being open (server already allowed it). Consequences shown as before; the 409 after games start is unchanged.
- **D8 automatic review closing.** A cancellation is closed on the spot ("נסגר אוטומטית — לא שולם ולא התבקש תשלום", activity log entry `cancellation_auto_resolved` with the reason) only when: not a member, nothing paid, no credit used, and no payment was ever requested (the seat never reached "payment pending"). Everything else stays for the admin.
- **D9 bumped back to standby.** Any seat → standby move made by the queue writes one in-app notice (push when keys are set) in the same transaction: "חזרת לרשימת ההמתנה" (capacity went down) or "חזרת להמתנה — המגרש כבר לא מלא" (before lineups, the pitch stopped being complete), saying whether the payment or credit is kept. The player's team place is released at the same moment (a standby player never holds a team place — the same inconsistency as M1). Changing the round's pitch count now re-derives the queue too (it didn't — seats could stay above capacity).
- **Reconfirmation deadline** can be moved (or set) from the reconfirmation card without touching answers (`POST /api/admin/matches/:id/reconfirm/deadline`); players who haven't answered are told once.

## Batch 4 — payments, credits, subscriptions

**Payment requests (N-G01).** A seat that needs paying opens a payment request immediately (`payment_link_sent_at` stamped by the queue); signing up for a subscription month *is* its payment request. The home screen's payment card lists each open request separately — "תשלום על המחזור" (round, date, amount) and "תשלום המנוי" (month, games, amount after credits, deadline) — each with its own link from the club's settings (or "המנהל ישלח פרטי תשלום" if none is set). The subscription card also has its own pay button. Requests disappear once paid, cancelled, or the round is over.

**Admin money view.** New "תשלומים" in the round's tools: לא שילמו (with "שולם" / link), ממתינים לאישור ביטול (with credit decision), שילמו, שילמו בזיכוי, מכוסים במנוי — each row also shows the registration status, which money never changes. The subscription line shows paid / pending / overdue. Open items from deleted rounds appear in the alerts. Assistants see all of it read-only (D1).

**Approval and reversal.** Approving twice (double tap, two admins) changes and logs nothing the second time (`payment_confirmed` audit once). Reversing needs `reverse: true` (428 otherwise), is refused for members, keeps the seat and the team (back to "payment pending" with a new request), returns a credit if the seat was paid with one (once), and is logged (`payment_reversed`, `credit_restored`). The admin's confirm explains exactly this. Subscription un-marking (N-G02) has the same explicit confirmation; before the deadline membership goes back to what it was before the payment was marked, after the change-over only another paid month keeps it.

**Credits.** All balance changes are inside transactions with the player row locked; the database `CHECK (credits >= 0)` already existed (verified in production). Manual edits send the balance the screen showed (`expectCredits`) — a race or a retry gets 409 instead of a second grant or an overwritten spend; `creditsDelta` is available for relative changes; going below zero → 400. Subscription payments lock the signup and the player (two admins → credits spent once). Every grant, use, restoration and manual change is in the activity log with its reason, and the player sheet shows "למה יש לו N זיכויים?" (`GET /api/admin/players/:id/credit-history`). Postponed rounds keep credits on the registration (r03b); deleted rounds restore them (below).

**Round deletion (D10).** `GET /api/admin/matches/:id/delete-preview` → the admin sees affected players, credits to restore, cash payments; `DELETE` requires `confirm: true` (428 otherwise), full admin only, and runs in one transaction under the round lock: credits restored (unless already given back in a review), cash payments → `financial_items` (resolved once: "זיכוי" or "טופל בחוץ"), notices to every registered player (credit back / payment recorded / round cancelled), one audit entry with everything. A finished round with games or a round with published results → 409.

**Subscription change-over (D3, D3a, N-G03).** Publishing requires a future deadline and shows a summary first: price, games, current members, who must pay by when (admins included, by name), and what happens. Publishing changes nobody's membership; members who haven't paid are told once ("המנוי ל־M/Y פתוח לתשלום … עד …"). The change-over runs by itself at the deadline (checked at start-up and every minute), claims the month with `UPDATE … WHERE transition_at IS NULL`, so it runs exactly once across restarts and processes (verified with a second and a third API process on the same database), lapses only members without a paid month ≥ this one, never touches roles, notifies each lapsed member once, stores who lapsed, and re-derives open rounds. A late payment restores membership immediately. The admin's screen says which month is active, whether the next is published, its deadline, paid / pending / overdue (also "members who didn't sign up"), who lapsed, and the next step.

**Notifications.** System notices can carry a `dedupe_key` with a unique index: payment pushes (one per request per day), month opened, month lapsed, round deleted can't be created twice by retries or two admins. Payment reminders use new audiences "לא שילמו על המחזור" / "לא שילמו מנוי", resolved at send time — a scheduled or repeating reminder never reaches someone who paid, left, or whose round is over. Scheduled sends are claimed before sending, so two processes can't send one twice. Push still goes only to opted-in devices and only when push keys are configured; in-app copies are always written.

**Migration 021** (`db/migrations/021_payments_subscriptions.sql`, rollback `.down.sql`): `monthly_subscriptions.payment_deadline / transition_at / transition_summary`, `subscription_signups.member_before_paid`, `notification_log.subscription_id / dedupe_key` (+ partial unique index), new table `financial_items`. No data changed.

**Financial behaviour changes (all within approved decisions):** publishing a month no longer removes anyone (D3); unpaid members lapse at the deadline instead (D3a); deleting a round returns used credits automatically and records cash for the admin (D10); reversing a credit-paid round payment returns the credit; un-marking a subscription payment before the deadline keeps the membership the player already had; payment links appear without the admin's "send" step; the payment-reminder template targets only players who owe. Money actions (approve/reverse payments, credits, cancellation credit decisions, subscriptions, round deletion, open items) are full-admin only.

**Classic app:** its subscription publish (no deadline), payment un-marking (no `reverse`) and round deletion (no `confirm`) are refused with a Hebrew message — these flows need the summaries and confirmations that only /next/ shows. Known limitation.

**Results (2026-12-07):** audit 2 **87/97** (78 earlier tests + r03b 8 + r04 11) incl. r01 10/10, r02 8/8, r03 11/11, r03b 8/8, r04 11/11; business-state checks **398/407**; baseline **97/99** (2 = Live overflow at 320/375 px, A1-03, Batch 6). The 10 audit failures are all later batches: N-A02 invite link (B5), N-F01/F02/F03 (a06 ×2, B6), N-H02 role changes by assistants (a08 ×2, B5), contrast + tablet/desktop layout (a11 ×4, B7 / deferred), WebKit (blocked on this host). The follow-up commit was also verified on its own (r03b 8/8 against that commit's code). One baseline flake seen once (05 "close extra pitch" swipe), passed on re-run.

**Test adaptations (approved behaviour changes — assertions about the old behaviour replaced, nothing weakened):** a07 rollover: "February publish resets non-payers (>0)" → "publishing resets nobody (0)" (D3; the deadline change-over is asserted in r04); a07 N-G01 looks for the payment link element (`a[href^=https]`) instead of a URL in the card's visible text (a button's address is never in its text); a07 N-G02's "put it back" dismisses the new confirmation instead of re-tapping under it; round deletions in clean-up code (r01–r03, a07, a08, a09) send the now-required `confirm: true`; baseline 05 bench locator "ספסל · בלי קבוצה" (renamed so it isn't confused with standby, D5). Test world: the audit club has payment links on a reserved test domain (`pay.example.test`, a07 N-G01's stated premise), and the audit API ticks the deadline check every second (`SUBSCRIPTION_DEADLINE_TICK_MS`, production default 60 s).

**New regression tests:** `r03b-matchday-followup.spec.js` (postponed twice + deadline change + paid/credit declines; capacity cut with paid/credit players; pitch dissolve/refill notice sequence; cancel after close up to games started; automatic review closing vs money cases; all D5 examples; seniors + incomplete pitch + published guard; bench UI). `r04-payments-subscriptions.spec.js` (round payment request/push dedupe/double approval/reminder audience/assistant 403; reversal incl. credit restore and published teams; manual credits race/retry/negative/DB CHECK/history; credit lifecycle incl. concurrent use and concurrent grant; round deletion summary/428/403/concurrent delete/credits once/open item resolved once/notices; deletion blocked with results; D3 publish preview, no membership change, notices once, signup = request with correct link, concurrent subscription approval, un-mark before deadline, change-over once, admins demoted from membership only, late payment; two and three API processes; player payment card; admin payments sheet with a dropped response; subscription screen preview). Persisted state read from the test database after every significant operation.

## Batch 4 follow-up (decisions of 2026-12-07, second round)

- **Senior players vs registration order.** Unchanged rules: eligibility and seats follow registration priority; seniority only chooses the pitch; balancing unchanged; manual overrides kept. When a senior waits on the bench while non-seniors play on the senior pitch, the team builder says so by name ("שחקן מגרש בכיר על הספסל, כי נרשם מאוחר יותר … אפשר להחליף ידנית"). Nothing is changed automatically.
- **Cancellation after a payment request** stays for the admin and is labelled **"ממתין לאישור תשלום"** (the app only knows the payment wasn't confirmed — never "לא שילם").
- **Open months without a deadline** (2 in production): the month shows a warning "לחודש הזה אין מועד לתשלום" with "קביעת מועד לתשלום" → a sheet listing who still has to pay, then the deadline (future only, so no immediate change-over). Setting it tells those members once; no membership changes until the deadline. Nothing is set automatically.
- **Queue notices before lineups** (migration 022): the player's status is always current on the ticket, and every automatic seat change is kept in the history (`queue_status_changed`, from → to). The in-app notice is written at once, but its push waits `QUEUE_PUSH_DELAY_MS` (10 min; 4 s in the audit tests). If the seat flips back within that window the pending notice is withdrawn and nothing new is written — no "lost it / got it back" pair. A change that lasts is told once and pushed once (claimed with `pushed_at`). After lineups are published, seat changes are told and pushed immediately. The player whose own tap filled the pitch (seat shown on screen, no notice) is still told if they lose it.
- **Historical credit payments.** Before 020 there was no per-registration record of credit payments; credit use was only written to the activity log (`credit_used` with the round id). Production has 3 such entries: 2 for the round "מחזור 3" (23.9.2026), which was deleted on 23.10.2026 together with those 2 registrations — those 2 credits were lost with the deletion (before D10); 1 for "מחזור 2" (4.10.2026), whose registration row for that player no longer exists. Credit *grants* were logged only from 15.9.2026, while credited reviews go back to 10.9.2026. So: there is not enough reliable data to mark older seats as "paid with credit", and nothing was inferred. Limitation: deleting or reviewing rounds from before 020 can't restore credits automatically. The 2 credits lost in October can be checked by the admin (the activity log names the players) — decision below.
- **Classic app:** month publishing, payment reversal and round deletion now answer 428 with an explanation ("…נעשית באפליקציה החדשה — היא מראה קודם מה יקרה…") and `nextUrl: "/next/"`; the classic app shows it in a dialog with "פתיחת האפליקציה החדשה". The safeguards are unchanged.

**Migration 022** (`022_notification_push_delay.sql`, rollback `.down.sql`): `notification_log.push_after`, `pushed_at` + a partial index (empty on existing data). Applied to the test database only.

**Tests:** r03b updated to the approved consolidation (the "promotion, demotion, promotion, demotion" sequence it asserted before is now intentionally consolidated) plus "after publication → immediate"; new `r04b-financial-followup.spec.js` (month without deadline, classic `/next/` link, wording, senior conflict). a03's N-C01 check also accepts "ממתין לאישור תשלום" (the approved wording). All remediation specs r01–r04b: 53/53.

## Batch 5 — proactive admin experience and permissions (D1)

**Round screen, new order** (`screens/admin/Admin.jsx`): fixture strip → **"דורש טיפול עכשיו"** (only what blocks the round now: short published teams, players with a seat but no team after publication, an expired reconfirmation deadline) → the **stage card** with **"הצעד הבא"** and only the blockers not already listed above, each with its action → **"דורש טיפול"** (routine decisions: payments to approve, cancellation reviews, join requests, money from deleted rounds, pending reconfirmations, players an admin parked on standby, a subscription month without deadline) → tools. Every item says what, how many, its state, and has the action that resolves it; resolved items disappear on the next refresh; nothing empty is shown. Small groups (≤ 3 reviews / join requests, ≤ 2 payments) are shown in place with their one-tap buttons (as before); bigger groups collapse into one line that opens the full list (payments sheet, review sheet, players tab). An empty extra pitch no longer shows as "three short teams". Assistants see money items as "ממתין למנהל הראשי", without buttons.

**Stage guidance:** "הצעד הבא" per stage (draft: registration closed? how many more for a full pitch; teams: teams not full / ready to publish; published: short teams first, games recorded; finished: games and standouts missing). Guidance only — every action stays available in any order. **Registration chip** in the stage header from the teams stage on ("ההרשמה פתוחה / סגורה" → the two switches): closing registration no longer means going back a stage (which then needed a rebuild to go forward again). Completed stages are one compact line each.

**Players and invitations (N-A02):** an invite card on top of the players panel (link, copy, share / WhatsApp), also offered in the queue's "add player" search when a name isn't found; filter chips show counts (pending in red); join requests are approved or rejected right in the list.

**Activity log (A1-22, A1-23):** `GET /api/admin/activity` — Hebrew wording for every action (no raw keys), who did it and to whom/which round, amount or seat change; filters (הכל / כספים / מחזורים / שחקנים / מחיקות וביטולים), logins hidden unless asked, queue auto-changes only under "מחזורים", money and destructive actions marked, 50 per page with "עוד". Actions that were logged without the acting admin (round edits, registration edits, team assignments, swaps, games) now record who did it.

**Payment reminder in one place:** the payments sheet has "תזכורת לכל מי שלא שילם" (full admin) listing exactly who gets it — only players who still owe on this round.

**Permissions (D1, N-H02):** see the matrix below — implemented on the server and reflected in the UI (assistants: no price field, no pitch closing, no role/status/answers in the player sheet, club area shows the activity log only).

**Smaller fixes:** deleting a scheduled notification asks first, offering to keep (pause) it instead (A1-21).

### UX validation (before = commit fce62fe, after = this batch)

Measured with `e2e/audit2/u05-admin-ux.spec.js` on a 360×780 phone through one realistic round (6 one-timers, a cancellation, payments open, a bench player, a late cancellation after publishing, a postponement with reconfirmation). Pixel = distance from the top of the round screen; the first screen ends at 780. Screenshots: `docs/ux/batch5/{before,after}/`.

| Stage | Page height | Main stage action | Payments to approve | Cancellation to review | Short team | Bench / no team | Reconfirmation |
|---|---|---|---|---|---|---|---|
| Registration | 2428 → 2415 | 985 → 1036 | 1381 → 1536 | 1831 → 1448 | — | — | — |
| Building teams | 2341 → 2034 | 864 → **644** | 1144 → 1155 | 1744 → 1068 | 303 (empty-pitch noise) → none | not on screen → 952 | — |
| Lineups published | 3372 → 2593 | 1784 → **1065** | 2016 → 1557 | 2616 → 1469 | 374 → **291** | not on screen → **433** | 582 (full list) → 1325 (summary) |
| Finished | 2305 → 2078 | 766 → **755** | 950 → 1042 | 1550 → 954 | — | — | — |

Frequent workflows (taps from the round screen; scrolling noted):

| Workflow | Before | After |
|---|---|---|
| Approve one payment | 1 tap, after scrolling 1.1–2 k px to the bottom cards | 1 tap in place (≤ 2 open) or 2 taps ("לאישור" → "שולם"), section right after the stage card |
| Decide a cancellation (credit / no credit) | 1 tap at 1.5–2.6 k px | 1 tap at ~1–1.5 k px, money state "ממתין לאישור תשלום" when unknown |
| Fill a short published team | 2 taps (card at top, but listed empty-pitch teams too) | 2 taps, only real short teams, first item on screen |
| Place bench players | open tools → team builder (scroll + 1) | "לשיבוץ" on the bench item (1), or "שיבוץ במגרש N" / "מגרש חסר" in the builder |
| Close registration after teams are built | back to "registration" stage (1) + 2 switches, then no way forward without rebuilding teams | registration chip (1) + 2 switches; stage and teams untouched |
| Payment reminder | Club → התראות → template → send (4), reached every one-timer | Tools → תשלומים → "תזכורת…" → send (3), only who owes, names shown |
| Share the invite link | ניהול → מועדון → הגדרות → copy (4, measured by a01) | ניהול → שחקנים → copy (3, measured by a01); also from "add player" |
| Approve a join request | bottom card (1) or Players → open → approve (3) | routine item (1) or Players row (2, pending filter is the default) |
| Reconfirmations after a postponement | full list on top (0 taps, ~600 px of rows) | summary with counts (1 tap to the list) |
| Read what happened | raw keys, 30 rows incl. logins | Hebrew, who/what/whom, filters, paging |

**Where the change adds work or moved things down:** reconfirmation follow-up is one more tap (the list moved into a sheet to keep the screen short); with more than two open payments, approving one is one more tap; routine decisions now sit after the stage card (≈ 1–1.5 k px) — urgent problems stay on the first screen and the main stage action moved up, which was the trade-off. During registration the main action (the "build teams" swipe) is still below the first screen (1036 px), because the registration switches and counts come first; A1-05 is therefore "improved", not fixed. Kept as they were (already efficient): standby promotion, swaps in the builder, team publishing, live recording, granting credits from the player sheet.

### Swipe flake investigation ("close extra pitch")

Seen once in 4 full baseline runs. Hypotheses tested directly (temporary experiment, not committed): (1) **timing** — the helper measured the knob 300 ms after the confirm opened while the sheet's spring might still be moving: the knob actually settles after ≈ 220 ms, and 10/10 swipes with the old fixed wait and 10/10 with a stability check succeeded **even with the CPU throttled 6×**; (2) a **background refresh during the drag**: 5/5 succeeded with a refresh forced mid-drag; (3) a toast over the knob: toasts are at the top, the knob at the bottom. Conclusion: **not reproduced (0/30)**; no evidence of an app interaction problem, and the exact cause is not known. The helpers now wait for the knob to stop moving (`settled`: same box on consecutive frames) instead of a fixed 300 / 250 ms — a condition, not a longer delay — which removes the one timing assumption. If it recurs, the trace of that run is needed.

**Results (2026-12-07):** audit 2 **106/113** (incl. r01–r04b 53/53, r05 9/9, u05 2/2); business-state checks **477/484**; baseline **97/99** (2 = Live overflow at 320/375 px, A1-03, Batch 6). The 7 audit failures are all later batches: a06 ×2 (N-F01/F02/F03, Batch 6), a11 ×4 (contrast + tablet/desktop layout, Batch 7 / deferred N-K01), WebKit (blocked on this host). N-A02 and N-H02 now pass in the original audit (a01, a08).

**Bug introduced and fixed in this batch:** recording the acting admin on team assignments and swaps used a wrong SQL parameter number (500 on swap / assign); caught by baseline 05, fixed before commit.

**Test adaptations (layout or approved behaviour changed — nothing weakened):** a01 N-A02 follows the shortest route the app now offers (players panel) and waits for the admin screen before choosing; a08 accepts that assistants have no notifications tab at all (stronger than the old "admins only" message); baseline 08 filter chip shows a count ("ממתינים · 2"); baseline 09 notification delete confirms the new A1-21 dialog and raises its finding only if no confirmation appears; swipe helpers wait for the knob to stop moving instead of a fixed 250/300 ms. Labels kept for continuity: the log title "פעילות אחרונה", the toast "הקישור הועתק", the reconfirmation wording "אישורי הגעה למועד החדש".

**New tests:** `r05-admin-experience.spec.js` (D1 matrix: allowed matchday actions and 19 refused endpoints/fields with nothing saved, join approval, last-admin guard, assistant screens; action centre priorities, in-place resolution, short teams without empty-pitch noise, payment and cancellation shortcuts; next step + registration chip; bench, reconfirmation and reminder shortcuts; invite link and Hebrew activity log; auto-refresh with an open sheet and an unsaved form; swipe knob timing). `u05-admin-ux.spec.js` (before/after measurement).

**Known limitations:** registration-stage main action still below the first screen (outstanding decision 4); the classic app shows assistants generic 403 messages for the new full-admin fields; push cannot be verified end-to-end here (no push keys in tests) — delayed pushes are verified through `pushed_at`. No new migration in Batch 5 (022 belongs to the Batch 4 follow-up).

## Batch 6 — LIVE match operation and results

**Approved behaviour implemented (D2 and the Batch 6 brief of 2026-12-07):**
- **Score = goal records (D2, N-F02).** A score changes only by adding or removing a goal record, on the live screen and in the admin results alike. Raising a score asks who scored: a player of the team (then the assist, or "בלי בישול"), **"לא ידוע מי הבקיע"** (counts for the score and the standings, never for any player — no invented statistics), or an own goal of the other team. Lowering a score removes a chosen goal; when the side has only one candidate it is removed directly. Correcting the scorer of a recorded goal ("לחיצה על שער") moves it between players without touching the score. A typed-in game gets one record per goal (a row left without a scorer = "unknown"). The classic app's free score field is refused (428 + link to /next/); its goal add/remove still works and keeps the score in step.
- **Old games without records** (typed as a score only, before D2): shown as "N שערים בלי רישום"; "מי הבקיע?" names one of them (score unchanged — backfill), and lowering removes one of them first (nobody loses a goal). Nothing is converted automatically.
- **Penalty shootouts** stay a game attribute (the shoot-out winner of a level game) — never goal records, never in scorer statistics (said on screen). A goal that breaks the tie clears the winner; undoing that goal's removal brings the winner back.
- **Goal removal with undo (A1-16).** The trash icon removes the goal at once (score updates immediately, no dialog during play) and an undo bar ("השער נמחק · ביטול") stays for 8 s. Undo restores the same record — id, scorer, assist, team, time — the score it lowered and the shoot-out winner it cleared; exactly once (two undo taps / two phones → restored once; an undo of an older removal after the goal was removed again → refused); other admins' changes made meanwhile are kept. Repeated removal (retry, second phone) is a no-op that says so. No network answer → the undo stays offered ("הביטול לא נשמר") and a retry is harmless. Server keeps the removal for 15 min.
- **Ending games / stale screens.** "סיום משחק" ends the game (idempotent); from then on a goal from any phone still showing it is refused with "המשחק הזה כבר הסתיים — השער לא נשמר" (409) instead of being recorded late; "חזרה למשחק" reopens the newest game if it was ended by mistake. Starting the next game ends the previous one. A goal into an older game from a stale phone is refused as before (Batch 1), and the screen moves to the new game.
- **Active / completed / historical games.** The live card shows the pitch and game number with "בלייב" or "המשחק הסתיים"; previous games are listed as such ("תיקון דרך ״תוצאות״"). The admin editor says which game is edited and what it affects ("משחק N שהסתיים … מעדכן את הטבלה, הכובשים וכרטיסי השחקנים — התוצאות כבר פורסמו, כולם יראו את התיקון מיד" / "זה המשחק שמשוחק עכשיו בלייב"). Editing an older game never changes the live game; a game typed in during play is inserted **before** the game in progress, so phones keep recording into the right game. Team/ending/shoot-out edits carry what the editor saw and are refused (409) if another admin changed them; changing the teams of a game that has goals is refused (the goals would point at the wrong teams). Every change is in the activity log (with "published" when it corrected published results); deleting a game keeps a snapshot of it and its goals in the log.
- **Publishing and reopening (N-F01).** Publishing stays a swipe; a second publish (two admins / a retry) is refused by the stage guard and logged once. Un-publishing needs an informed swipe-confirm: "לפתוח מחדש תוצאות שפורסמו?" — players lose this round's table until republished, games/goals/standouts are kept, small corrections don't need it ("תיקון תוצאות" fixes published results in place). The server enforces it (428 without `confirmReopenResults`; the classic app is sent to /next/). Results state is shown in the stage and in the results sheet: **טיוטה / פורסמו (date) / ממתינות לפרסום מחדש**; the results-sheet table is labelled "זמנית — לא פורסמה" vs "רשמית". Going back from "finished" to the live stage also asks.
- **Last published table (N-F03).** The player's Table tab shows the latest *published* round while the next one is prepared or played, labelled "רשמי · פורסם · <round> · <date>", with a line about the current round (being played / results not yet published / not played yet). Standings are computed exactly as before (no new rules).
- **LIVE layout (A1-03).** No sideways scrolling at 320–430 px: the clock is one compact row (time + start/stop) with tools below (reset, minutes, mute); scoreboard columns can shrink and long team names wrap; goal buttons, actions and penalty chips wrap instead of overflowing. The score and both goal buttons are on the first screen (above the navigation bar) at every width, in night and day themes. Goal buttons ≥ 44 px; clock steppers 44 px with names ("דקה פחות/יותר" — also covers part of A1-18).
- **Sounds (A1-06):** whistle and horn are the new app's own files (`client-next/public/sounds/`), loaded from the app's base path.
- **Delete game (A1-17):** in-app confirmation (goals count, "השארה"), not the browser's `confirm()`.
- **Assistants:** start/end games, score, remove/undo, correct results and publish (D1: results = A); reopening published results is also A (operational), always behind the confirmation.

### LIVE measurements (before = commit 955d4f7's predecessor code, i.e. Batch 5; after = this batch)

`e2e/audit2/u06-live-ux.spec.js`, admin on the LIVE tab, two active pitches, a long team name ("סגול לילך מנצנץ") and a long player name, a game at 1:1 with an assist. Screenshots `docs/ux/batch6/{before,after}/live-*.jpg`. The first screen ends at the navigation bar (window − 86 px: 482 at 320×568, 581 at 375×667).

| Phone (theme) | Page width before → after | Score top | Goal buttons top | Buttons < 40 px |
|---|---|---|---|---|
| 320×568 (night / day) | **385 → 320** | 471 → 274 | 579 (hidden under the bar) → **357** | 10 → 0 |
| 360×780 | **385 → 360** | 471 → 274 | 579 → 357 | 10 → 0 |
| 375×667 | **385 → 375** | 471 → 280 | 579 (hidden) → **362** | 10 → 0 |
| 390×844 (night / day) | 390 → 390 | 471 → 280 | 579 → 362 | 10 → 0 |
| 430×932 | 430 → 430 | 471 → 280 | 559 → 362 | 10 → 0 |

Before, the clock took ~390 px (92 px digits, controls on a 385 px row), so on 320×568 and 375×667 phones the goal buttons were below the navigation bar and the page scrolled sideways below 390 px. After: the clock is two short rows (time + start/stop; reset · minutes · mute), and with several pitches the pitch switcher sits inside the game card under the scoring controls (the card's title names the active pitch) — first tried above the card, which left the goal buttons half under the bar at 320×568, so it was moved. No sideways scrolling at any width; score, team names and both goal buttons fully above the bar at every width (r06 asserts it, night and day, with one pitch and with two).

**LIVE workflow (taps from the LIVE tab):**

| Workflow | Before | After |
|---|---|---|
| Select a pitch | 1 (switcher at the top, overflowed < 390 px) | 1 (in the game card under the goal buttons; fits at 320) |
| Start a game (choose 2 teams) | 4 | 4 ("משחק הבא" after an ended game is the main button) |
| Goal with scorer (± assist) | 3 | 3 |
| Goal, scorer unknown | not possible (had to name someone) | **2** ("לא ידוע מי הבקיע") |
| Own goal | 2 | 2 |
| Penalty-shootout winner | 1 | 1 (says penalties aren't goals) |
| Correct a wrong goal | 1 tap, irreversible, then re-enter (3) | 1 tap, **undo 1 tap** for 8 s, no dialog |
| End a game | — (only implicitly by starting the next) | 1 ("סיום משחק"; reopen 1) |
| Next game | 4 | 4 (ends the previous one) |
| Delete a game | browser `confirm()` (2) | in-app confirmation with goal count (2) |
| Edit a finished game's score (+1) | Results → edit → "+" → save (4), scorers left out of step | Results → edit → "+" → scorer (4–5), saved at once, score = records |
| Lower a finished game's score | edit → "−" → save (3), a scorer kept a goal that no longer counts | edit → "−" (→ choose the goal if several) (2–3), undo available |
| Publish results | swipe | swipe (a second publish is refused) |
| Reopen published results | 1 tap, no confirmation | 1 tap + informed swipe-confirm (or "תיקון תוצאות" without reopening) |

One-handed use: all live actions are in the lower half of the card at ≥ 44 px; the only confirmations during play are deleting a whole game; mistakes are undone, not prevented.

**Migration 023** (`db/migrations/023_live_results.sql`, applied to the test database only): `goal_events.unknown_scorer` (+ CHECK now `own_goal OR unknown_scorer OR scorer_id IS NOT NULL`), `goal_events.created_at` (goal order), `game_results.ended_at`, `matches.results_published_at` (back-filled for published rounds from the audit log). Rollback refuses while unknown-scorer goals exist.

### Migration 023 — verification on a copy of production (2026-12-07)

Same procedure as 019–022 (read-only `pg_dump -Fc`, temporary database from `template0`, 019 → 022 first, copy and dump deleted afterwards; production untouched).
- **Existing data:** 315 goal records (25 own goals, 0 without a scorer), 190 games, 12 published rounds. **Every production game's score already equals its goal records** (0 mismatches) — no "goals without a record" exist today. The CHECK swap validates against all rows (none violate it).
- **Publish dates:** 2 published rounds get their real publish time from the activity log; 10 demo rounds were published without a logged status change and keep **no date** (no invented timestamp — first version used `now()`, changed after this check). Reopening such a round later still marks it "awaiting republication".
- **Time:** ≈ 6 ms in total (column adds 0.2–1.1 ms each, the publish-date update 3 ms). `goal_events.created_at` uses a constant default (no rewrite in PostgreSQL ≥ 11).
- **Repeat run:** no-op. **Rollback:** removes the 4 columns and restores the old CHECK; a **second rollback is a no-op** (first version failed here — the guard query referenced the dropped column; fixed with dynamic SQL); **re-apply** restores them. With an unknown-scorer goal present the rollback **refuses** and changes nothing.
- **Locks:** with another session holding a lock on `goal_events`, 023 waited 3.0 s, failed with "lock timeout" and left nothing behind; applied after release. Apply in a quiet minute (no live game), `lock_timeout` set, after `pg_dump -Fc`.
- **Order for deploy:** 019 → 020 → 021 → 022 → 023, then the API (the new API needs 023's columns).

### Batch 6 tests and results

**New tests:** `r06-live-results.spec.js` (14): LIVE layout at 320/360/375/390/430 px night + 320/390 day with long names (no sideways scroll, nothing clipped, score + goal buttons above the bar, targets ≥ 44 px) and with two active pitches; start / end / reopen / same teams again / stale phone (ended and older game; UI moves to the new game); live goals with scorer + assist, unknown scorer, own goal and the resulting player statistics; removal + undo (score, scorer, assist, penalty winner restored; two undos at once → once; outdated undo refused; another admin's goal kept); undo with no network answer (offered again, retry restores once); concurrency (two admins kick off → one game; two goals at once; retried goal and kick-off recorded once; end vs goal; correction vs goal; activity log); admin corrections (+ with scorer / unknown / own goal, scorer correction moves statistics, − with undo, classic score field refused, team change with goals refused, stale edit refused, old game without records: backfill and lowering); historical edits vs the live game, typed games before the live game, published corrections visible to players at once and logged; publish once, reopen refused without confirmation, informed UI confirmation, keep, confirmed reopen keeps games/goals, "awaiting republication", republish logged; last published table during the next round (bootstrap + Table tab); assistants (start, score, remove/undo, end, correct, publish, log); deleting a game (in-app confirm, cancel keeps, snapshot in the log); refresh and network drop. `r06b-sounds.spec.js` (A1-06). `u06-live-ux.spec.js` (before/after measurement). Every significant operation is checked in the test database.

**Test adaptations (approved behaviour or layout changed — nothing weakened):** a05 / baseline 06 unchanged after restoring the original "משחק חדש" label for the in-game button (I had renamed it; restored rather than adapting the tests). a06: "+" now asks who scored → the audit picks "לא ידוע"; the reopen confirmation is completed with its swipe (its N-F01 detector — a confirmation mentioning "לפתוח/לחזור/בטוח" — is unchanged and now passes). Baseline 06: goal deletion raises its finding only if no undo is offered; game deletion accepts the in-app confirmation (finding only for a native dialog) and still checks nothing was deleted; the clock is found by its accessible name ("שעון משחק", role timer) since the compact clock has no title row. Baseline 07: a typed game is found by id (it goes before a game still being played, by design); "+" in the editor asks who scored (saved at once, no "שמירה").

**Bugs found by the new tests and fixed before commit:** undo was always refused (the "removed again later?" check compared a JavaScript timestamp without microseconds, so a removal looked later than itself — now compared in the database); at 320 px the live page scrolled sideways (a goal row with a long name set the list's minimum width) and the clock took three rows; with two pitches the goal buttons were half under the navigation bar at 320×568 (switcher moved into the card); migration 023's rollback failed on a second run; the publish-date back-fill invented dates.

**Results (2026-12-07, final runs on the committed code):** audit 2 **130/135** — r01–r05b 67/67, **r06 14/14, r06b 1/1**, u05/u06 4/4, and the original audit now passes N-F01/F02/F03 (a06) and the stale-screen check (a05); business-state checks **621/627**; baseline **97/99 → 99/99** (the two Live-overflow failures at 320/375 px, A1-03, are gone). The 5 audit failures are all Batch 7 / deferred or environmental: a11 ×4 (tablet/desktop layout N-K01 — deferred; day-theme sheet contrast A1-07 — Batch 7), WebKit (blocked on this host). The 6 failing state checks are the same a11 items. The Batch 5 follow-up commit was verified on its own in a separate worktree (a01 + r05 + r05b 17/17; baseline 01/02/08/09 37/37).

**Known limitations:** push cannot be verified end-to-end here (no push keys in tests); the classic app shows "כובש לא ידוע" for unknown goals but has no unknown option and can't type a new score (sent to /next/); goal removal can be undone for 15 minutes on the server (the bar shows 8 s); a game's teams can't be changed while it has goals (remove the goals first); WebKit can't run on this host (x-browser); deleting a player still deletes their goal records through the database's existing `ON DELETE CASCADE` (pre-existing; out of scope — the score of such games would then exceed their records and show "בלי רישום").

## Batch 5 follow-up (decisions of 2026-12-07, third round)

**Decisions (approved):**
- **D16 · Senior classification is the full admin's.** Assistants may still place players on pitches and teams and override the round's assignment, but can't change a player's permanent "שחקן מגרש בכיר" flag. Server: the player PATCH refuses a *changed* `is_senior_pitch` from an assistant (403, nothing saved; an unchanged value resent by the classic app is accepted). UI: assistants see the classification as text ("הסיווג נקבע ע״י המנהל הראשי").
- **D17 · Activity log for assistants = matchday history only, filtered on the server.** Assistants get registrations, attendance, standby/queue changes, team building and assignments, postponements and reconfirmation, games, goals, results publishing. Not sent to assistants: payments and amounts, credits and balances, refunds/financial items, subscriptions, players/roles, settings, notifications, round deletion, logins. `?group=money|players|destructive` → 403 for assistants; amounts/deltas are stripped from every row they get. UI: filters "הכל / מחזורים" and one line explaining the scope.
- **D18 · Registration controls in the round header (A1-05).** The registration chip ("ההרשמה פתוחה / סגורה") is in the header at every stage until the games are over, including registration; it opens the three switches (members, one-timers, roster visibility) with the same safeguards as before (each switch guarded with `expect`, push offer per audience). While registration is closed the stage shows one line "סגורה להרשמה · פתיחה" — first while nobody can play yet, right after the "build teams" swipe once a full pitch is registered. "הצעד הבא" no longer repeats the stage during registration (blockers only).
- **Lost October credits:** see "Lost October credits" below — a correction is *proposed*, not applied.

**Action centre review:**
- Pending reconfirmations: the names of who hasn't answered are shown in place ("עוד לא אישרו: …") — following up no longer needs a tap to see who; the sheet is only for releasing / changing the deadline.
- Payments: up to 3 are shown in place as before; with more, the **two oldest stay one tap away** and "עוד N ממתינים לאישור" opens the rest (was: one line only, 2 taps for every payment).
- Assistants: items only a full admin can resolve (payments, cancellation reviews, money from deleted rounds) are listed last, dashed, with a lock and "ממתין למנהל הראשי", no buttons — visibly different from what the assistant can resolve.
- Unchanged by design: urgent blockers first, routine after the stage card, nothing repeated between sections, resolved items vanish on refresh.

**Scheduled notification deletion (A1-21):** the confirmation now offers the alternative directly — "השהיה במקום מחיקה" (pauses it), "השארה" (keeps it), "מחיקה" (deletes). Covered by `r05b` (all three paths, persisted state).

**Layout fixes found while measuring:** at 320 px the registration stage's column was wider than the card (a non-wrapping button set its minimum width), clipping the swipe and the buttons on the left — fixed (the column can't exceed the card; the button wraps). The round switcher tiles are more compact; the postpone button is icon-only below 340 px (accessible name kept).

**A1-05 measurements** (`e2e/audit2/u06-live-ux.spec.js`, a realistic round "מחזור 12", 6 registered; the first screen ends at the **top of the bottom navigation bar**, not the window edge; screenshots `docs/ux/batch6/{before,after}/reg-*.jpg`):

| Phone | First screen (px) | "Build teams" swipe, before (open / closed) | After (open / closed) |
|---|---|---|---|
| 320×568 | 482 | 1177–1245 / 1352–1420 | **408–476 / 408–476** |
| 360×780 | 694 | 1036–1104 / 1193–1261 | **408–476 / 408–476** |
| 375×667 | 581 | 1036–1104 / 1175–1243 | **408–476 / 408–476** |
| 390×844 | 758 | 998–1066 / 1137–1205 | **408–476 / 408–476** |

The registration status is visible on the first screen at every width. Opening registration: before 2 taps (the switches on screen), now 3 (chip or "פתיחה", then the switches) — the price of moving the switches off the first screen; closing registration later stays 2 taps from any stage. **A1-05 is resolved** for the registration stage at all four widths (the "before" column was measured to the window edge; with the navigation bar it is worse).

**Test adaptations (approved layout change — nothing weakened):** a01, a06 and baseline 02 open the registration switches through the chip / "פתיחה" button before using them (a01 counts that tap); r05's "closed registration" check looks at the stage (where it is now said once) instead of "הצעד הבא".

### Migration 022 — verification on a copy of production (2026-12-07)

Same procedure as 019–021: `pg_dump -Fc` (read-only transaction on production) restored into a temporary database from `template0`, 019 → 020 → 021 applied first (production is still at 018), then 022; the copy and the dump were deleted afterwards. Production was not touched.

- **Existing data:** 20 notification rows; two nullable columns added, no row changed (0 with `push_after` / `pushed_at`); no constraints, so no conflicting records are possible.
- **Time:** 0.7 + 0.2 ms (columns) + 1.7 ms (partial index) — metadata-only, no table rewrite.
- **Repeat run:** no-op (`IF NOT EXISTS` notices). **Rollback:** down script removes both columns and the index; a second rollback is a no-op; **re-apply** restores them.
- **Locks:** with another session holding a lock on `notification_log`, 022 waited 3.0 s, failed with "lock timeout" and left nothing behind; applied cleanly after release. Apply with `lock_timeout` in a quiet minute.
- **Backup:** `pg_dump -Fc` immediately before (as in the header). Note: `notification_log` is owned by role `postgres` — apply as that owner or a superuser.

### Lost October credits (investigation, read-only — nothing changed)

Round "מחזור 3" (`a07baea3…`, dated 23.9.2026) never got past "teams_draft" (0 pitches/teams/games) and was deleted on 23.10.2026 with 2 registrations, before deletion restored credits (D10). The activity log shows two credit uses for it:

| Player | Credit used | Consumed? | Compensated since? | Proposal |
|---|---|---|---|---|
| דור פייבל (admin) | 27.9.2026 05:30 | yes (balance 1 → 0) | **yes** — set back 0 → 1 by hand at 08:53 the same day | none |
| שי סימקוביץ (admin) | 4.10.2026 06:00 | yes (2 → 1) | no restore or grant linked to it; an unrelated grant 22.10 (another round); a manual change 2 → 1 on 4.12 with no recorded reason | **+1 credit — your approval needed** (the 4.12 manual change may have been a deliberate reconciliation) |

Prepared, **not applied**: `db/corrections/2026-12-credit-machzor3.sql` — one transaction, checks that the original `credit_used` record is still there and that the balance is still the reviewed value (1), adds the credit and writes an audit entry `credit_correction` with the reason and references; idempotent (a second run finds its own entry and changes nothing); aborts if the balance changed since review. Verified on a throwaway copy of production: applied once (1 → 2), second run "already applied", refused with a changed balance.

## Migrations 020 and 021 — verification on a copy of production

Done on 2026-12-07 exactly like 019: `pg_dump -Fc` (read-only on production) restored into a temporary database created from `template0`, which was dropped afterwards together with the dump. Production was not touched.

- **Starting point:** production is still at 018 (none of 019/020/021 exists). 14 rounds, 525 registrations, 5 subscription months (2 open), 4 signups, 20 notifications, 3 `credit_used` audit entries, 0 negative credits; `CHECK (credits >= 0)` present.
- **Order:** 019 → 020 → 021, each in one transaction with `lock_timeout = 3s`: 7.8 ms, 7.5 ms, 9.7 ms. Metadata-only column adds (no table rewrite), one new table and three indexes on small or empty data.
- **Data:** 020's credit backfill matches 0 rows — the 3 historic credit uses belong to registrations that are no longer marked paid (or to members), so nothing is labelled "paid with credit" retroactively; no `reconfirm_state` values; 021 changes no data. The 2 open months get no deadline → no automatic lapse until an admin sets one (outstanding decision 3).
- **Repeat runs:** both re-run as no-ops.
- **Rollback:** 021 down → up, and 021 down + 020 down → 020 up + 021 up, all verified; columns and the table appear/disappear exactly. Roll back the API first.
- **Locks:** with another session holding a lock on `monthly_subscriptions`, 021 waited 3.1 s, failed with "lock timeout" and left nothing behind (single transaction); it applied cleanly once the lock was released. Apply in a quiet minute with `lock_timeout` set.
- **Backup:** `pg_dump -Fc` immediately before, as documented in each migration header. M1 and M2 remain separate (not touched).

## D5 — pitch allocation: examples (approved 2026-12-07 with option (b) — implemented, see "Batch 3 follow-up")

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

## Batch 7 (part 1) — historical data integrity: removing a player (decision of 2026-12-08)

**Problem.** Deleting a player physically deleted the row, and the database cascaded into history: their goals (`goal_events.scorer_id` CASCADE — the stored score stayed, so the game showed "בלי רישום"), team places (appearances, lineups), registrations (attendance, payments), standouts and subscription signups; assists and financial items lost the player (SET NULL).

**Relationships inspected (every FK to `players`):**

| Data | Table · column | Before | After (migration 024 + app) |
|---|---|---|---|
| Goals / own goals | goal_events.scorer_id | CASCADE (deleted) | NO ACTION — kept; delete refused |
| Assists | goal_events.assist_id | SET NULL (name lost) | NO ACTION |
| Match results | game_results | not linked to players (scores stay) | unchanged |
| Team assignments, appearances, historical standings | team_players.player_id | CASCADE | NO ACTION |
| Attendance, payments per round | registrations.player_id | CASCADE | NO ACTION |
| Standouts | match_standouts.player_id | CASCADE | NO ACTION |
| Subscription history | subscription_signups.player_id | CASCADE | NO ACTION |
| Refunds owed | financial_items.player_id | SET NULL | NO ACTION (name is also stored on the row) |
| Credits | players.credits (+ audit history) | on the player row | kept with the archived row |
| Activity log | audit_log.actor_id | SET NULL | unchanged (archived players keep their row, so the log stays attributed; a deletion logs the name) |
| Push devices, inbox, notes, join answers, membership | various | CASCADE | unchanged — personal data with no historical meaning; only deleted for players with no history |

Player statistics (goals, assists, appearances, standings) are all computed from the tables above, so they are unchanged as long as those rows are.

**Smallest safe solution — no new subsystem.** The existing `inactive` status is the archive (now labelled "בארכיון"). It already removed a player from every selection list, refused sign-in, registration (player and admin) and "everyone/members" notifications. Added:
- `DELETE /api/admin/players/:id` refuses with 409 `has_history` when the player has any history; only a player with no record at all (e.g. a join request added by mistake) is deleted. The database refuses it as well (migration 024).
- Archiving (active → inactive or blocked) when something is still open returns 428 `confirm_archive` with the list unless `confirmArchive: true`. "Open" = registrations in rounds not yet played, unresolved refunds, subscription months that are open, credits, monthly membership. **Nothing is cancelled or settled automatically**; the registration keeps its seat until an admin cancels it on the round screen.
- New audits `admin_archive_player` (with what was open) and `admin_restore_player`; shown in the activity log (full admin).
- Pushes go only to active players (both push paths join `players.status = 'active'`).
- New team placements refuse non-active players (409 `player_not_active`).
- Full admin only (archive, restore, delete, and the summary endpoint `GET /api/admin/players/:id/removal`); assistants get 403 and no buttons.
- UI (player card): "מחיקה לצמיתות" is replaced by "הסרה מהמועדון". It fetches the summary and shows either a permanent-delete confirmation (no history) or "להעביר את X לארכיון?" with what is kept (games, goals, assists, registrations, subscription months), what is still open and stays open, and what changes for the player; swipe to confirm. Choosing "בארכיון"/"חסום" in the status control goes through the same confirmation. Archived players have "החזרה למועדון". The "כולם" filter no longer lists archived/blocked players; they are under "לא פעילים", and a search still finds them.

**Known limits.** An archived player who keeps a registration still holds that seat (an admin decision, shown in the confirmation). Archived players can't sign in (existing behaviour of `inactive`), so they don't see their own history until restored. Round notifications to a specific round's registrants are filtered by the push join above.

**Tests — `e2e/audit2/r07-player-history.spec.js` (3 tests, 20 state checks, all pass):** a player with goals, an assist, a published round, an upcoming registration, 2 credits, an unresolved refund and a subscription month. Assistants are refused (403 ×3). A delete is refused (409) and changes nothing. The summary lists the open items. Archiving without confirmation is refused (428). After archiving, a snapshot of game scores, goal records, standings, player stats, team places, registrations, credits, refunds and subscription signups is byte-identical to before. The upcoming registration isn't cancelled, and the player is still named in the historical round. Sign-in, admin registration and team placement are refused. A direct SQL `DELETE` fails with FK error 23503 and nothing changes. Restore works and is logged; history is still identical. A player with no history is deleted and logged. UI: the confirmation text names the kept history and the open registration, the swipe archives, restore works, and assistants see no buttons.

**Migration 024 (`db/migrations/024_keep_player_history.sql` + `.down.sql`, `db/schema.sql` mirrored).** Seven FKs re-added as `ON DELETE NO ACTION`, `NOT VALID` then `VALIDATE` (no long lock), `lock_timeout 5s`, idempotent. Applied to the test DB only.

**Verified on a temporary copy of production (2026-12-08).** Procedure: read-only `pg_dump -Fc`, restored into a temporary database from `template0`; production is at 018, so 019 → 023 were applied first, then 024.
- Results: 22 statements, **≈10 ms**. Applied twice: idempotent. Rollback ×2, then re-apply: clean.
- Data: row counts and a checksum of all goal records are unchanged (195 players, 315 goals, 450 team places, 525 registrations, 4 signups, 60 standouts).
- Lock test: with `team_players` locked by another session, the migration aborted cleanly after 5s and left nothing changed.
- After 024 a `DELETE` of a scorer fails with the FK error.
- On the copy: 88 players have history and 107 have none. The log shows 2 past player deletions, but 0 games have fewer goal records than their score, so no past deletion lost goal records.
- The copy and the dump were deleted. **Production was not touched.**

## Product decisions (approved 2026-12-08)

- **Historical credit correction (שי סימקוביץ): not executed.** The manual change on 4.12 (2 → 1, no reason recorded) makes it uncertain whether the lost credit was already reconciled. The script `db/corrections/2026-12-credit-machzor3.sql` is kept unchanged (idempotent, audited, verified on a copy). Evidence: credit used 4.10 on "מחזור 3" (audit d9add44d), round never played and deleted 23.10, no restore logged. It stays pending an explicit administrator decision. No production balance was changed and no player is compensated automatically.
- **Assistants may reopen and republish results.** Unchanged from Batch 6, with the existing safeguards: informed confirmation, server-side permission, activity log, concurrency protection, games and goal records kept.
- **Removing a player must never change history** → archive instead of delete (see "Batch 7 (part 1)").

## Batch 7 (part 2) — accessibility, consistency, performance, polish

### The eight remaining findings — individual evidence

| ID | Original problem / acceptance | What changed | Evidence (r07b unless noted) |
|---|---|---|---|
| A1-07 | Day theme: lime accent text fails AA (axe: 26 elements on 5 screens, led by the "SQUADIO" kicker). Fix: darker accent text in day mode. | Day tokens darkened, same hues: `--volt` #4f7a00 → #446a00, `--mute` #6d766e → #5c645d, `--flare` #d93a1c → #b8300f, `--gold` #a86b00 → #8a5700, `--ice` #0a7fa0 → #086a86. Each is ≥ 4.5:1 on every day background, including tinted chips. Kicker on lime slabs 70 % → 88 %. Night theme unchanged. | axe colour-contrast = 0 on home (incl. the kicker), table, admin round, queue sheet (the original a11 check, **now passes**), players, player card, and all four club tabs. Totals over 15 day screens: **97 → 0** failing nodes. |
| A1-08 | Subscription "paid" switch has no name (axe button-name, critical). | `Toggle` takes `ariaLabel`; each signup row's switch is "שולם · <name>". | Every signup row has exactly its player's name; axe button-name = 0. |
| A1-09 | Small tap targets: question manager 32 px, "חזרה לשלב הזה" 32 px, filter/template chips 38 px. Fix: 44 px hit area without changing the look. | `.btn.xs`, `button.chip` and `a.chip` get an invisible 44 px tall hit box. Neighbours sit side by side, so boxes never overlap another control. Segmented tabs, `.btn.sm`, steppers and month days are really 44 px. Range sliders 44 px. Deleting a registration question now asks first (keep / hide instead / delete). | Each listed control is ≥ 44 px, and a tap 20 px above its centre lands on it. Controls under 44 px (without a hit box) dropped from 300 to 60, and those 60 are the month-grid days (44 px tall, 41 px wide at 390). The question delete asks, and "השארה" keeps it (DB). |
| A1-10 | Players download the whole admin app (530 KB → now 630 KB, one bundle). Fix: lazy-load admin screens. | `AdminScreen` and `PlatformScreen` are `React.lazy` chunks. Staff prefetch them: at once on a device that was used by staff (a non-permission hint `sq:staff`), otherwise right after sign-in. | Players request **no** admin module; admins do. Production build and timings below. |
| A1-18 | Match-clock −/+ have no accessible name. Batch 6 named the clock; the results-form steppers remained. | `Stepper` takes `label` → "הוספה · התקפה", "הפחתה · זיכויים" and so on, with `role=group` and a polite live value; it is disabled at its min/max. All 9 call sites are labelled. The game editor's steppers say "הוספה · שער ל<team>". | No stepper button anywhere (clock, player card, results form, game editor) is a bare "הוספה"/"הפחתה"/"−"/"+". |
| A1-19 | Team pickers in the results form are colour-only. | Each shirt button shows its team name under it; the chosen one is outlined, bold and `aria-pressed`. | Every picker shows its team's name on both sides; 2 pressed. |
| A1-20 | Month-grid day buttons are bare numbers, with no state. | `aria-label` "יום ג׳ 1.10 · יום משחק / אין משחק" + `aria-pressed`. | All 31 days match the pattern; the weekday is correct (1.10.2030 = Tuesday). Toggling flips `aria-pressed` and the saved `match_dates`. |
| A1-24 | Background animations ignore "reduce motion" (2 elements: glows, pulse dots). | Under `prefers-reduced-motion` the glows, grain, pulse dots, swipe shimmer, breathing logo and stage bar stop (`animation: none`). `MotionConfig reducedMotion="user"` makes sheet slides, page changes and springs instant while keeping fades. Live is also stated in words. | 0 decorative elements animating in night and day (the original audit's own check); without the preference they still run. |

N-K01 (tablet/desktop) stays **deferred**: a11 at 1024/1280/1920 still fails by design.

### Accessibility review (axe-core + manual)

Measured with `e2e/audit2/u07-a11y.spec.js` (axe WCAG 2.1 A/AA) on 15 screens and sheets × 2 themes at 390 px, as player and full admin. Before = commit 1e24b86; after = this batch. Raw results: `docs/ux/batch7/before/metrics.json` and `…/after/metrics.json`.

| Rule | Before (nodes, 30 screen×theme) | After |
|---|---|---|
| color-contrast (day theme) | 97 | 0 |
| meta-viewport (zoom disabled: `maximum-scale=1, user-scalable=no`) | 30 | 0 — pinch zoom allowed again |
| label-content-name-mismatch (bell: name "התראות" vs visible count) | 22 | 0 — "התראות · 3 חדשות" |
| button-name (unnamed paid switches) | 4 | 0 |
| scrollable-region-focusable (standouts strip not reachable by keyboard; appeared once standouts existed) | 0 (not on screen) | 0 — focusable region with a name |
| color-contrast night: unread badge white on red 3.3:1 (seen only with unread items) | not on screen | 0 — badge red #c62a10, 5.6:1 |
| **Total** | **153** | **0** |
| Controls under 44 px without a 44 px hit area | 300 | 60 — all month-grid days, 44 px tall but 41 px wide at 390 (36 at 320); see limitations |
| Activity log at 390 px: sideways scroll | 251 px | 0 |

Manual and keyboard checks (r07b):
- A sheet takes focus when it opens, and the background is inert. Escape closes it and focus returns to the opener (Batch 2 stack kept).
- A visible 3 px focus ring for keyboard only, in both themes.
- Swipe confirmations: Enter or Space, and VoiceOver/TalkBack activation, commit; a finger tap still has to swipe. A disabled swipe can no longer be triggered from the keyboard (bug fixed).
- Error toasts are announced assertively; other toasts politely. Field hints are linked with `aria-describedby`. The undo bar is `role=status`.
- Colour is not the only signal: team pickers carry names; the live state and results state have words.

Remaining limitations:
- Screen-reader testing is automated: no human VoiceOver/TalkBack session on a device.
- At 320 px the month-grid days are 44 px tall but about 36 px wide. Seven columns can't be 44 px wide without sideways scroll; this is above the WCAG 2.2 minimum of 24 px.
- Inline-styled chips inside sheets were reviewed by axe only.

### Visual consistency, Hebrew and empty states

- One spacing rule for lists and stacks: `.stack` and `.list` columns are `minmax(0, 1fr)`, so long names truncate or wrap instead of widening the page. This fixed the activity-log overflow and a hidden overflow with more than 50 log rows at 320 px, found by the sweep.
- Terminology: "חד פעמית" → "חד־פעמית" everywhere. Archived players are "בארכיון" (status, filter, log). Assistant-restricted texts say "המנהל הראשי".
- Destructive actions reviewed: registration-question delete now confirms (keep / hide instead / delete). Player removal → archive with explanation. Round, goal and game deletion were already confirmed or undoable (Batches 4–6).
- Empty states:
  - An admin with no open round sees "פתחו מחזור חדש" with a button, instead of "כשהמנהל יפתח…".
  - The lineup tab says when lineups will appear.
  - Checked without action: no round (home/table/live), empty inbox ("שקט בינתיים"), action centre "הכל מטופל", no published results.
  - Errors, slow or failed requests, expired sessions and uncertain saves are covered by Batch 2 (r02/a09) and pass.

### Responsive layout

r07b sweep at 320×568, 360×780, 375×667, 390×844 and 430×932 (night; day also at 320 and 390). It covers:
- home, lineup, live and table;
- admin round and players;
- the player card (last control reachable above the bottom edge);
- club subscription (with month grid), notifications, settings and log (with > 50 rows).

It checks for no sideways scroll and no clipped buttons. **2 regressions caught and fixed during the batch:**
- the 44 px month days forced a 344 px grid at 320 px (now flexible width, 4 px gap);
- the log overflow above.

LIVE and registration layouts are still covered by r06/u06 (Batch 6).

### Performance (A1-10) — production builds, measured

`npx vite build` of commit 1e24b86 vs this batch. `e2e/perf/measure-load.mjs`: cold start of a signed-in user, cache off, slow 4G (1.6 Mbps, 150 ms RTT), CPU ×4, median of 7 runs. Raw: `docs/ux/batch7/perf.json`.

| | Before | After |
|---|---|---|
| Initial JS (raw / gzip) | 630 KB / 188 KB (one file) | 470 KB / 148 KB + admin chunk 160 KB / 42 KB (staff only) |
| Player: JS transferred | 184 KB | 145 KB (−21 %) |
| Player: app ready (dock visible) | 1 882 ms | 1 677 ms (−11 %) |
| Admin: JS transferred | 184 KB | 188 KB |
| Admin: admin screen visible | 2 376 ms | 2 243 ms (no regression: prefetched in parallel) |

**Reviewed, no change:**
- Polling is already disciplined: no requests while hidden or offline, none during writes; the live screen uses 8 s, background refresh uses its own interval. Synchronization was not reduced.
- The remaining large dependencies (react-dom 181 KB, motion 137 KB) are core to the UI. Replacing them would be a redesign.
- Sounds (252 KB) load only on the clock.
- Google Fonts stay as they are: one stylesheet, `display=swap`.

No speculative optimisations.

### Tests and results

New:
- `r07-player-history.spec.js`: 3 tests, 20 checks (part 1).
- `r07b-a11y-polish.spec.js`: 12 tests — one per finding, plus keyboard/screen reader, swipe and the responsive sweep.
- `u07-a11y.spec.js`: measurement.
- `e2e/perf/measure-load.mjs`.

**Adapted (behaviour or layout approved in this batch, assertions kept):**
- Baseline 08 deletes the rejected join request through "הסרה מהמועדון". It is still a permanent delete with a swipe, now with "אין לו היסטוריה במועדון" asserted.
- Baseline 05 taps the bench header text instead of a corner point that now lies inside the "מבחוץ" button's 44 px touch area.

**Results (2026-12-08; final full runs on the final code):**

| Suite | Passed | Failed | Classification |
|---|---|---|---|
| Baseline (original audit 1) | **99/99** | 0 | passed (also 99/99 in the previous full run) |
| Expanded audit + remediation Batches 1–7 (152 tests) | **147** | 5 | 3 × a11 at 1024/1280/1920 = **N-K01, deferred**. 1 × WebKit = **blocked by the environment** (not tested; WebKit can't run on this host). 1 × a01 = **intermittent, cause not established** (see below). |
| Business-state checks (persisted DB state) | **677/682** | 5 | all 5 = N-K01 (deferred) |
| r07 (player history) | 3/3, 20/20 checks | — | passed |
| r07b (Batch 7 findings, a11y, responsive) | 12/12, 37/37 checks | — | passed |
| u07 (measurement) | 2/2 | — | axe 0 violations after (153 before) |

The previous full audit run on the same code (except the badge colour and the standouts region) was **148/152**: N-K01 ×3 + WebKit only; a01 passed.

**a01 intermittent failure (investigated, not hidden).** In the last full run the first test of the suite (a01, first-time admin) failed once. Playwright reported "Element is not attached to the DOM" while scrolling to "לא עכשיו" on the push offer after opening registration. It passed in the previous full run, in 3 isolated runs, and in 1 isolated run with Vite's dependency cache cleared (to test a cold dev-server reload caused by the new lazy admin chunk — not reproduced). The trace was overwritten by the reruns. Classified as **intermittent, unresolved**. The assertion was not changed.

**Confirmation run on the committed code (9ac9881): audit 148/152** — only N-K01 ×3 (deferred) and WebKit (blocked by the environment). a01 passed. Business-state checks 679/684, all 5 failures N-K01. So a01 passed in 8 of 9 executions; the single failure stays recorded as intermittent.


## Batch 8 — independent final acceptance and release readiness (2026-12-08)

Full report: `docs/FINAL_ACCEPTANCE.md`; release plan: `docs/PRODUCTION_RELEASE_PLAN.md`; device checklist: `docs/MANUAL_DEVICE_CHECKLIST.md`. Recommendation: **CONDITIONAL GO**.

**Decision (approved 2026-12-08), D19 · subscription lapse:** a member who lapses at the payment deadline keeps seat and team in current rounds, becomes a one-time player and owes the one-time price for rounds that were covered only by the subscription (told once, with the payment request); completed/historical rounds, actual cash and used credits are never touched; coverage is never a payment and never becomes a refund; paying the subscription later restores coverage and removes the open request; paying both creates one admin review item (no automatic refund or credit). Transactional, idempotent, safe with concurrent approvals. Implemented with migration **025** (`registrations.paid_cash`, `financial_items.kind 'double_payment'`).

**Fixed in Batch 8 (commits `d055af2`, `931709b`):** B8-01 archived players reaching seats/teams through automatic paths; B8-02 payment approved during the deadline change-over overwritten; B8-03 blank app when a lazily loaded screen can't load; B8-04 silent no-op "promote" when full; B8-05 subscription coverage stored as payment (D19); B8-06 lapse handling would have hit a stale October round in production (found in the rehearsal); B8-07 rollback-window payments; B8-08 closing sheets still tappable (a01 mechanism). B8-09 (migrations without lock timeout) is handled in the release procedure. Open and documented: B8-10 (Back occasionally needs a second press), B8-11 (push tap opens the classic app), B8-12 (WebKit swipe after sign-in unconfirmed), B8-13/14 (unauthenticated avatar upload, no login rate limit — pre-existing).

**Correction to Batch 7:** the "no data lost by past player deletions" statement covered goal records only; one deleted player's standby registration (never seated, nothing paid) was removed by the old cascade. No results affected.

**Combined rehearsal 019→025** on a fresh copy of production: 34 ms of SQL, data identical, failure with `lock_timeout` leaves nothing behind and a re-run recovers, repeat run no-op, full rollback = exact 018 schema, new API 11/11 smoke checks, old API reads correctly on the migrated schema, deadline during downtime processed once at start-up. Copy and dump deleted.

**a01 (Batch 7 intermittent):** mechanism found and fixed (B8-08); the original "not attached" error was not reproduced in 48 targeted sequences at CPU ×1/×4/×6; a01 passed in every Batch 8 run.

**WebKit:** blocked on the host (system libraries, no sudo); run in the official Playwright container instead — passes except swipe-to-register straight after sign-in (unconfirmed → real-device check). Test adaptation: `x-browser` waits for the swipe knob to settle and for the closed sheet to be detached (conditions, as in the Batch 5 helpers) — assertions unchanged.

## Release preparation (after Batch 8 approval, 2026-12-08)

Not a new batch: the three items required before release, M1, documents. Details and results: `docs/FINAL_ACCEPTANCE.md` §14.

- **B8-13 avatar upload — fixed.** Upload requires a signed-in active player, or during signup the club's join code (`?code=`, the same proof signup itself needs); wrong codes count towards a per-address limit. The type comes from the file's own bytes (JPEG/PNG/GIF/WebP), ≤ 5 MB, one file; the stored name is always server-generated (`<uuid>.<type>`); files are served only under such names with `nosniff` and a sandbox CSP. A profile (signup or self-service) may point only at a photo uploaded here or the default avatar. Deleting a player keeps a photo file another profile still uses. Both clients send the session / join code. Existing production files checked read-only: 8 files, all real JPEG/PNG, 3 in use, 5 orphans from abandoned uploads, nothing executable or markup (one PNG carries a C2PA metadata chunk — benign); nothing deleted.
- **B8-14 sign-in rate limiting — fixed.** Failed sign-ins only, temporary (15 min) buckets: account+address 8, address 40, account across all addresses 30; a success clears the account+address bucket; Hebrew 429 with `Retry-After`; checked before the password hash (no work spent on blocked attempts). Also per address: wrong join codes (lookup, phone check, signup, upload) 20 / 15 min, phone checks 60 / 15 min, uploads 30 / hour. The client address is taken from `X-Forwarded-For` only when the request comes from the host nginx (loopback / Docker bridge — verified on this server); a direct caller's forwarded header is ignored. Applies to the classic and new apps (same endpoints).
- **B8-11 push deep links — fixed.** Every push carries `/next/?go=<screen>` by notice kind (home / הרכב / ניהול / inbox for admin messages). The service worker opens only same-origin `/next/` addresses (anything else, and pushes sent before this version, open `/next/`), reuses an open `/next/` window (navigate + focus) or opens one, and now activates immediately on update (`skipWaiting` + `clients.claim` — it caches nothing). The app reads `?go=` once, removes it from the address, and falls back to home when the screen doesn't apply.
- **M1 — approved in principle, prepared, not executed.** The correction script now also requires participation evidence (a goal or assist recorded for the player in that round) and records it in the activity entry. Re-verified on a fresh migrated copy of production: only that row's status changed; second run a no-op. Optional, separately identified step in the release plan (§3a).
- **Decisions recorded:** Shay's credit — not executed; M2 — separate maintenance; B8-10 Back — accepted limitation; N-K01 — deferred; no other product changes.
- **Results (code commit `91c0fa9`):** baseline 99/99; full audit 175/180 (N-K01 ×3 deferred, WebKit on the host blocked, old-UI compat skipped in the full run and run separately with the `c987f9b` build: b8-compat + b8-release-security 18/18); business-state checks 874/879 (all 5 N-K01). Recommendation: **CONDITIONAL GO** — the only open blocker is the iPhone check (`docs/MANUAL_DEVICE_CHECKLIST.md`, top section).

## Maintenance items (production, not part of any batch; nothing changed)

- **M1 · Stale team seat (data) — approved in principle 2026-12-08 (optional release step, not executed).** In production one registration in a closed July 2026 round (status `stats_published`) is `standby` while the player still holds a team place. Batch 8: registration `fae058d5…`, round 29.7.2026, team לבן (מגרש בכיר), one assist recorded in that round → the player played. Correction prepared and verified on a copy (set to attending, audited, idempotent): `db/corrections/2026-12-m1-standby-on-team.sql`. Not applied.
- **M2 · Collation version mismatch (infrastructure).** The PostgreSQL server reports databases created with glibc collation 2.41 running on 2.31 (`badat_football`, `postgres`, `template1`). Text indexes may order differently than when built. Recommended by PostgreSQL: `REINDEX DATABASE` + `ALTER DATABASE … REFRESH COLLATION VERSION`, in a maintenance window, after a backup. Also blocks `createdb` from `template1` (copies must use `template0`). Batch 8 read-only check: every key found through its own unique index, no duplicates — no functional impact found, not a release blocker.

## Outstanding decisions (need your approval)

1. **Credit correction for שי סימקוביץ — pending your explicit decision** (2026-12-08: do not execute now). Script ready and unchanged: `db/corrections/2026-12-credit-machzor3.sql`. Run it only if you confirm that the 4.12 manual change (2 → 1) was not a reconciliation of this credit.
2. **Release: migrations 019–025 + application** — rehearsed end to end on a copy of production (Batch 8), not applied. Needs your go-ahead and the maintenance window in `docs/PRODUCTION_RELEASE_PLAN.md`.
3. **M1 correction** — approved in principle; prepared and re-verified, **not applied**; choose when to run the optional step (release plan §3a).
4. ~~B8-11 / B8-13 / B8-14~~ — fixed before release (release preparation, above).

(Decided 2026-12-08: assistants may reopen/republish results with the existing safeguards; removing a player archives them. Decided 2026-12-07: senior classification full-admin only; assistants' activity log = matchday history; registration controls in the header.)

**Final regression (2026-12-08, clean run on the final code):** baseline **99/99**; audit + remediation + Batch 8 acceptance **160/164** (N-K01 ×3 deferred, WebKit on the host blocked — WebKit in the Playwright container: core journey passes except swipe right after sign-in, unconfirmed); business-state checks **861/866** (all 5 N-K01). Test adaptations in Batch 8 (assertions unchanged): a09's extra taps time-limited (they used to hit the closing sheet), x-browser waits for the knob to settle and the sheet to detach, b8-subscriptions removes its published rounds directly.

## Findings by status (52, after Batch 8 — re-verified in the final run)

| Status | Count | Findings |
|---|---|---|
| Verified (fixed + regression test) | 51 | Batches 1–7 (see table) |
| Deferred | 1 | N-K01 (tablet/desktop layout — no desktop redesign; a11 at ≥ 1024 px fails by design) |
| Pending | 0 | — |

## D1 — permission matrix (approved 2026-12-06; implemented in Batch 5)

Before Batch 4 every `/api/admin/*` endpoint accepted `admin` and `stats_admin` alike, except notifications. The "Proposed" column is now **implemented** (money parts in Batch 4, the rest in Batch 5), on the server per endpoint and per field (403 "… שמור/ה למנהל הראשי", nothing partially saved) and in the UI (assistants don't see the controls). A = assistant allowed, F = full admin only:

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
| Senior-pitch classification | `PATCH /players/:id` (`is_senior_pitch`) | A | **F** (decided 2026-12-07) |
| Activity log | `GET /activity` | A (everything) | **A: matchday history only (server-filtered, no amounts); F: everything** (decided 2026-12-07) |
| Live games and results corrections (Batch 6) | `/pitches/:id/games/:id/end|reopen`, goal remove/restore, `/admin/games/:id/goals…`, `/unrecorded/remove` | — | A |
| Un-publish results | `PATCH /matches/:id` (`status` from published) | A, one tap | A, with `confirmReopenResults` (informed confirmation) |
| Approve / reject join requests | `PATCH /players/:id` (`status` pending → active/blocked) | A | A |
| Player identity, role, other status changes, membership, credits | `PATCH /players/:id` (`full_name`, `phone`, `role`, `status` otherwise, `is_monthly_member`, `credits`) | A (role change already blocked for self) | F |
| Delete player | `DELETE /players/:id` | A | F |
| Registration answers (personal data) | `GET /players/:id/registration-answers` | A | F |
| Club settings, payment links | `PATCH /settings/:key` | A | F |
| Subscriptions (all) | `/subscriptions…` | A | F |
| Registration questionnaire | `/registration-questions…` | A | F |
| Notifications | `/notifications…` | F | F |

Enforcement (implemented): `requireFinancialAdmin` / `requireFullAdminOnly` per endpoint, `refuseFieldsForAssistant` per field on endpoints assistants may use (round create/edit: price and payment link; registration PATCH: payment, review, credit), and the player PATCH refuses identity/role/status changes from assistants only when the value really changes (the classic app resends unchanged fields) — join decisions (pending → active/blocked) stay allowed. Refusals are 403 with who can do it ("… שמור/ה למנהל הראשי"), never a partial save. Also: the club's **last full admin can't be demoted or blocked** (lock-out guard, not a new permission). Matchday endpoints added in Batches 3–5 are A: fill-from-standby, postpone, reconfirmation release and deadline, place-bench, autobalance; delete-preview, financial items and credit history are F (money).

Assistants creating a round get the club's current price (the latest round's; 39 if none) — the create form shows it read-only.

Decided 2026-12-07 (Batch 5 follow-up): the senior-pitch classification (`is_senior_pitch`) is **F** (assistants still place players per round — A); the activity log is **A for the matchday history only** (filtered on the server; money, credits, refunds, subscriptions, roles/players, settings, logins and amounts are F). Batch 6 endpoints: live game end/reopen, goal removal/undo, admin goal add/correct/remove/undo, unrecorded-goal removal, game edit/delete = **A** (results); publishing results = A; un-publishing = A behind an informed confirmation (server: `confirmReopenResults`).
