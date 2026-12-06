# SQUADIO — Complete Functional Specification

> What the app **does** and **must do** — every feature, rule, state machine and calculation — so it can be rebuilt exactly. Visual design, screens, layout and colours are intentionally out of scope (except where a colour *is* data, e.g. team shirt colours).
>
> Source of truth: the current implementation (`server/index.js`, `client/src/main.jsx`, `db/schema.sql`, migrations 001–018) as of 2026‑12‑04. The suite `tests/scenarios.mjs` (135 checks) exercises most of what is described here.

---

## Contents

1. [Product summary](#1-product-summary)
2. [Roles & permissions](#2-roles--permissions)
3. [Glossary](#3-glossary)
4. [Data model](#4-data-model)
5. [Authentication, sessions & multi‑club accounts](#5-authentication-sessions--multiclub-accounts)
6. [Platform administration (clubs)](#6-platform-administration-clubs)
7. [Joining a club (invite → signup → approval)](#7-joining-a-club)
8. [Player management (admin)](#8-player-management-admin)
9. [Fixtures (rounds) & their lifecycle](#9-fixtures--lifecycle)
10. [Registration & the seat queue](#10-registration--the-seat-queue)
11. [One‑time payments](#11-onetime-payments)
12. [Cancellations & credits](#12-cancellations--credits)
13. [Admin queue tools (standby, replace, reorder, add)](#13-admin-queue-tools)
14. [Pitches & teams](#14-pitches--teams)
15. [Live results (recorded during the game)](#15-live-results)
16. [Admin results, standings, standouts](#16-admin-results-standings-standouts)
17. [Visibility rules — what a player sees, when](#17-visibility-rules)
18. [Player statistics & history](#18-player-statistics--history)
19. [Monthly subscriptions](#19-monthly-subscriptions)
20. [Notifications (push + in‑app)](#20-notifications)
21. [The bell: action items](#21-the-bell-action-items)
22. [Admin control dashboard](#22-admin-control-dashboard)
23. [Club settings](#23-club-settings)
24. [Client‑side behaviours](#24-clientside-behaviours)
25. [Audit log](#25-audit-log)
26. [API reference](#26-api-reference)
27. [Validation rules & error cases](#27-validation-rules--error-cases)
28. [Rebuild notes, defaults & known quirks](#28-rebuild-notes-defaults--known-quirks)

---

## 1. Product summary

SQUADIO runs a recurring amateur football session (typically weekly, Sundays) for one or more **clubs** (organizations). Per club it handles:

- **Membership**: invite‑only signup with optional questionnaire, admin approval, player ratings.
- **Fixtures (rounds)**: open registration per audience, a fair first‑come seat queue with standby, automatic pitch opening as full groups fill.
- **Payments**: monthly subscribers vs. one‑time players; external payment links; manual confirmation; credits.
- **Teams**: auto‑balanced teams per pitch by rating, manual drag/tap adjustments, swaps and substitutions on game day.
- **Live results**: players on a pitch record games and goals (scorer/assist/own goal/penalty shoot‑out) during the session; admins correct and publish.
- **Stats**: standings per pitch, top scorers/assisters, standouts, personal history.
- **Monthly subscriptions**: a month of match days at a per‑day price, signups, payment, rain‑out credits.
- **Notifications**: web‑push + in‑app inbox, templates, audiences, scheduled & recurring sends.

The UI is Hebrew, right‑to‑left, mobile‑first (installable PWA). Phone numbers are Israeli mobiles. Currency is ₪ (integers).

---

## 2. Roles & permissions

Roles are **per club** (a person can be admin in one club and a player in another).

| Role | Who | Can |
|---|---|---|
| **Visitor** | Not signed in | Open an invite link, look up a club by join code, sign up, log in. |
| **Player** (`player`) | Approved member | Register/decline/cancel for a fixture, view own status & payment card, view roster/teams/stats when published, record live results **only for the pitch they play on**, sign up to/cancel a monthly subscription, edit own name & photo, manage push opt‑in, clear own notifications, view other players' stats (if enabled). |
| **Stats admin** (`stats_admin`) | Helper | Everything under `/api/admin` (players, fixtures, registration, teams, results, subscriptions, settings, questionnaire) **except**: send/schedule notifications, send payment links, change payment‑link settings, delete players. Can record live results on any pitch. |
| **Admin** (`admin`) | Club manager | Everything a stats admin can, plus notifications, payment links, payment‑link settings, permanent player deletion. |
| **Platform admin** | Product operator (listed by phone in `platform_admins`) | Create clubs, list clubs, assign club admins. Independent of any club role. |

Permission enforcement is **server‑side**; the UI only hides what the server would refuse anyway.

Account `status` per club: `pending` (awaiting approval — cannot log in), `active`, `inactive`, `blocked` (cannot log in / act).

---

## 3. Glossary

| Term | Meaning |
|---|---|
| **Club / organization** | Tenant. Everything (players, fixtures, settings…) belongs to exactly one club. |
| **Join code** | 6‑char code (alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, case‑insensitive) — the only way to reach a club. Clubs are never listed publicly. |
| **Fixture / round / match** | One session on a date & time, containing pitches. |
| **Pitch** | A physical field in a fixture; holds `teams_per_pitch` teams. Pitch #1 is the "senior pitch" by default. |
| **Team** | A colour‑named side on a pitch, holding up to `players_per_team` players. |
| **Game** | One match between two teams of the same pitch (a fixture has many short games per pitch). |
| **Capacity (per pitch)** | `teams_per_pitch × players_per_team` (default 3 × 5 = 15). |
| **Monthly member (subscriber)** | Player with `is_monthly_member = true` — pays monthly, never per fixture. |
| **One‑timer** | Non‑member — pays per fixture. |
| **Ready** | A registration that needs no further payment: member, or `payment_confirmed = true`. |
| **Seat holder** | Registration with status `attending` or `payment_pending`. |
| **Standby** | Waiting list (status `standby`). |
| **Credit** | One free match, stored as an integer on the player. |

---

## 4. Data model

All IDs are UUIDs. Every tenant table carries `org_id`. Dates are calendar dates (no TZ); times are local `HH:MM`.

### organizations
`id, name, slug (unique), join_code (unique, case‑insensitive), logo_url, timezone (default Asia/Jerusalem), is_active, created_at`

### players  *(one row per person per club; phone unique per club)*
`id, org_id, full_name, phone (E.164 for new rows; legacy rows may be local 05XXXXXXXX), password_hash, role, status, avatar_url, joined_at, is_monthly_member, is_senior_pitch, attack (1–20, default 10), defense (1–20), fitness (1–20), tags text[], admin_note, credits (≥0), created_at`

### player_organizations  *(membership; the role/status that apply in a club)*
`player_id, org_id, role, status, is_monthly_member, is_senior_pitch, joined_at` — PK (player_id, org_id). A person's "home" row is in `players`; extra clubs are extra membership rows. Every write that changes role/status/membership/senior keeps **both** tables in step.

### player_notes
Append‑only admin notes: `player_id, author_id, body, created_at`.

### registration_questions / registration_answers
Questions: `label, type ∈ {scale, dropdown, radio, multiselect, text}, options[], scale_min, scale_max, scale_min_label, scale_max_label, required, active, sort_order`.
Answers: `player_id, question_id, value (text) | value_list (text[])`, unique per (player, question).

### matches (fixtures)
`title, match_date, starts_at, location, status ∈ {draft, teams_draft, teams_published, finished, stats_published}, members_can_register, one_timers_can_register, roster_published, approved_pitch_count (≥0), teams_per_pitch (>1, default 3), players_per_team (>0, default 5), one_time_price (default 39), payment_link, banner, created_at`

### registrations
`match_id, player_id, status ∈ {attending, not_attending, standby, payment_pending, cancelled}, requested_at (queue position), cancellation_reason, cancellation_review, payment_confirmed, payment_link_sent_at` — unique (org, match, player). **`requested_at` is the queue order**; admin tools rewrite it to move people.

### pitches
`match_id, pitch_number, label, is_senior` — unique (org, match, pitch_number).

### teams
`pitch_id, color_name, color_hex, summary, sort_order` — unique (pitch, sort_order). Colour must come from the fixed palette (§14.2).

### team_players
`team_id, player_id`.

### game_results
`pitch_id, team_a_id, team_b_id, team_a_goals, team_b_goals, ended_by ∈ {time, two_goals}, sort_order, penalty_winner_id (nullable)`

### goal_events
`game_id, scorer_id (NULL only for own goals), assist_id, team_id (team CREDITED with the goal), own_goal`

### match_standouts
Exactly 5 per fixture: `match_id, player_id, reason, sort_order 1–5`.

### monthly_subscriptions
`year, month, price_per_match, match_dates (JSON array of 'YYYY-MM-DD'), status ∈ {draft, open}, published_at` — unique (org, year, month).

### subscription_signups
`subscription_id, player_id, paid, paid_at, requested_at, payment_link_sent_at, paid_days, credits_used, rain_credits` — unique (subscription, player).

### settings
Key/value JSON per club (§23).

### push_subscriptions
`player_id, endpoint (unique), p256dh, auth, user_agent`.

### notification_log / notification_recipients / scheduled_notifications
Sent notifications (title, body, audience, counts), who received each, and pending/recurring schedules (§20).

### platform_admins
`phone` — whoever logs in with this phone is a platform admin.

### audit_log
`org_id, actor_id, action, entity_type, entity_id, before_value, after_value, created_at` (§25).

Cascades: deleting a club removes everything in it; deleting a fixture removes its registrations, pitches, teams, games, goals, standouts; deleting a pitch removes its teams/games/goals; deleting a player removes their registrations, team spots, notes, answers, signups, push devices and goals they scored (assists keep the goal, assister set to NULL).

---

## 5. Authentication, sessions & multi‑club accounts

### 5.1 Phone numbers
- Only valid **Israeli mobile** numbers are accepted (validated against the real numbering plan, not just digit count): local `05XXXXXXXX` or `+9725XXXXXXXX`; spaces, hyphens, parentheses stripped. Landlines, invalid or non‑IL numbers are rejected.
- Stored normalized to E.164 (`+9725…`). Lookups try every plausible stored form (raw, cleaned, E.164, local `0…`) so legacy rows still match.
- Login UI enforces exactly 10 digits before enabling submit.

### 5.2 Passwords
bcrypt hashes. Legacy hash formats are verified and **upgraded to bcrypt on successful login**. If signup omits a password, the default is `123456`. Platform‑created admins also get `123456`.

### 5.3 Login (`POST /api/login {phone, password, orgSlug?}`)
1. Find all players with that phone across active clubs.
2. Keep only rows whose `status = active` **and** whose password verifies.
3. If `orgSlug` given → must match one of them, else 401 ("account doesn't exist in the chosen club" if the password matched elsewhere, otherwise generic "wrong phone/password or not approved yet"). Never silently falls back to another club.
4. No `orgSlug`: 0 matches → 401; >1 → **409** `{needsOrg: true, organizations:[…]}` (client shows a club picker and retries with the chosen slug); exactly 1 → success.
5. Success returns `{user, token}` and logs `login` to the audit log.

### 5.4 Session token
`base64url(JSON{sub: userId, exp}) + "." + HMAC‑SHA256(secret)`. TTL **60 days**. Sent as `Authorization: Bearer <token>`. Stateless; logout is client‑side (drop token). Rotating the secret logs everyone out. The server refuses to start without a ≥32‑char secret.

On every authenticated request the server loads the user (must be `status = active`), their club memberships (active, active clubs), and `is_platform_admin`.

### 5.5 Active club
Header `x-org-id` selects the active club **only if** the user is an active member there; otherwise their home club, otherwise their first membership. Role, monthly membership and senior flag are taken from the **active club's** membership row.

### 5.6 Multi‑club accounts (client)
- After login, if the account belongs to >1 club and the user hasn't chosen yet this login → mandatory "which club?" step (with role chips). Back = log out.
- Switching club later is always available from the profile menu. Choosing is remembered (`orgChosen`) so the picker never interrupts again for that login.
- Switching while in admin mode stays in admin mode if the user is admin/stats_admin in the target club; otherwise lands on the player home.
- A 401 from bootstrap clears the stored session and reloads to the login screen.

---

## 6. Platform administration (clubs)

Guarded by `is_platform_admin`.

- **List clubs**: name, slug, join code, active flag, created date, player count, list of active admins (name, phone).
- **Create club** `{name, slug?, joinCode?}`: name required. Slug = slugified (lowercase ASCII, non‑alphanumerics → `-`); a Hebrew‑only name yields `club-<6 hex>`; uniqueness by appending `-2`, `-3`… Join code = given (upper‑cased) or random unique 6‑char code.
- **Assign club admin** `{phone, fullName?}`: looks for an existing player with that phone **in any club** (same person). If none, `fullName` is required and a new active admin player is created in that club (password `123456`, placeholder avatar). Then upserts membership `(player, club) → role admin, status active`.

---

## 7. Joining a club

### 7.1 Invite link
`https://<app>/?code=<JOINCODE>` (optionally `&org=<slug>`). Without a code there is **no** way to reach signup — the login page only logs in.

Client flow on a link with a code:
1. `POST /api/organizations/lookup {joinCode}` → `{organization {id,name,slug}, questionnaireEnabled, questions[]}` (questions only if enabled; only active ones, ordered). Wrong code → 404 → client strips the code and shows the plain login page.
2. Show signup form (club name shown; code carried silently).

### 7.2 Signup form — step 1 (basic)
Fields: full name (required), phone (required, valid IL mobile), password, profile photo (optional; see §24.5), "who referred you" (optional free text).
"Next" → `POST /api/players/check-phone {phone, joinCode}` → if `exists`, stop with "this phone is already registered — log in instead". (If the check itself fails, continue; the final submit enforces uniqueness.)

### 7.3 Step 2 — questionnaire (only if enabled AND ≥1 active question)
Question types: `scale` (min..max with optional end labels), `dropdown`, `radio`, `multiselect`, `text`. Required questions must be answered (multiselect: ≥1 option; others: non‑blank) before submit.

### 7.4 Submit — `POST /api/players`
Server re‑validates: name+phone present; valid IL mobile; join code resolves to an active club (and matches `orgSlug` if given); phone not already registered in that club (checked across both `players` and memberships, all stored phone forms) → 409; every **required active** question answered → 400 naming the question.
Creates: player (`status = pending`, `role = player`, `tags = ['חדש']` ("new"), `admin_note = "דרך <referral>"` if referral given, avatar = upload or placeholder), membership row (`pending`), answers (text → `value`, multiselect → `value_list`; empty answers skipped). Audit `player_signup`.
A pending player **cannot log in** until approved.

### 7.5 Approval
Admin sees pending join requests (name, phone, photo, referral note, date) on the control dashboard / players tab and in the bell. Approve = set status `active` (and typically ratings / membership flags). Reject = `blocked`/`inactive` or delete.

---

## 8. Player management (admin)

### 8.1 Player list
All club players with computed `overall = attack×0.5 + defense×0.4 + fitness×0.1` (1 decimal). Search by name/phone, filter by status, 10 per page.

### 8.2 Editable fields — `PATCH /api/admin/players/:id`
`full_name, phone (re‑validated only if changed), role, status, is_monthly_member, is_senior_pitch, attack, defense, fitness (1–20), admin_note, credits (floored at 0)`. Only provided fields change. Membership row is updated with exactly what this request changed (never overwrites unrelated values). Audit `admin_update_player` with before/after.

### 8.3 Player profile (admin)
Shows all fields, signup questionnaire answers (`GET …/registration-answers`), append‑only notes (`GET/POST …/notes`, body required), quick actions: register to current fixture, move to standby, remove from fixture, rating steppers, toggles.

### 8.4 Permanent deletion — `DELETE /api/admin/players/:id`
Full admin only; cannot delete yourself; refused (409) if the player also belongs to another club. Audit row written **before** delete (keeps name/phone). Their uploaded photo file is removed. Stored game scores/standings are unaffected; their goals disappear from goal lists; their assists remain without a name.

### 8.5 Player self‑service — `PATCH /api/players/me`
Only `full_name` and `avatar_url`. Audit `player_update_profile`.

---

## 9. Fixtures & lifecycle

### 9.1 Create — `POST /api/admin/matches`
`{title (default "מחזור חדש"), matchDate, startsAt (default 21:30), location, pitchCount (default 0), teamsPerPitch (3), playersPerTeam (5), oneTimePrice (39), paymentLink, banner}` → status `draft`, both registration switches **off**, roster not published. Creates `pitchCount` pitches with their teams (§14.1).

### 9.2 Edit — `PATCH /api/admin/matches/:id`
Any of: title, date, time, location, status, `members_can_register`, `one_timers_can_register`, `roster_published`, `approved_pitch_count`, `teams_per_pitch`, `players_per_team`, `one_time_price`, `payment_link`, `banner`.
- Changing pitch count or teams per pitch → pitches/teams are created or trimmed to match.
- Changing teams per pitch or players per team → queue is re‑evaluated (§10.3).
- **Date/time change (e.g. rain)**: registrations and teams are kept as they are. After saving, the admin is offered a push to everyone registered: *"<title> נדחה — moved to DD/MM/YYYY at HH:MM; your registration stays valid; cancel in the app if you can't make it."*

### 9.3 Status (progress) — independent from registration openness
```
draft ──► teams_draft ──► teams_published ──► finished ──► stats_published
  ▲__________________________________________________________|   (admin may set any status directly)
```
| Status | Meaning | Player effect |
|---|---|---|
| `draft` | Registration phase | Teams hidden. Seats confirmed only in whole‑pitch batches (§10.3). |
| `teams_draft` | Teams being built | Teams hidden. Seat holders keep seats; no auto‑promotion. |
| `teams_published` | Lineups public | Teams visible. **Live result recording open** for players on a pitch. |
| `finished` | Played | Teams visible. Live recording **locked** (read‑only). No register/cancel. Results still hidden. |
| `stats_published` | Results public | Results, standings, goals, standouts visible to all. |

Each status change in the UI asks for confirmation with an explanation. Moving to `teams_published` then offers the "lineups published" push to the fixture's registrants. Auto‑balance moves `draft → teams_draft` automatically (never reopens a later status).

### 9.4 Registration switches
Two independent booleans: **members** and **one‑timers**. Any combination is valid (members‑only, one‑timers‑only, both, neither). Opening one offers the matching push ("registration open for members" → audience members; "…for one‑time entry" → audience one‑timers). Closing never removes existing registrations.

### 9.5 Roster publishing
`roster_published` toggles whether players see the "who's coming" list before teams exist (§17). Offers a push template "registration list published".

### 9.6 Delete — `DELETE /api/admin/matches/:id`
Cascades everything below; audit records counts of what was destroyed (registrations, pitches, teams, games, standouts). UI warns with those counts.

### 9.7 Which fixture is "active"
`getActiveMatch`: the club's fixtures ordered by *(not stats_published first)*, then newest date, then newest time → first one. I.e. the newest unfinished fixture, else the newest overall. Admins can select any fixture explicitly.

---

## 10. Registration & the seat queue

### 10.1 Player actions — `POST /api/matches/:id/register {attending}`
- Always for the signed‑in player (never a body‑supplied id); match and player must be in the same club.
- Refused if fixture status is `finished`/`stats_published`.
- `attending: true` requires the player's audience switch to be on (member → members switch; non‑member → one‑timers switch). Errors: "open to members only" / "open to one‑timers only" (403) or "registration closed" (400).
- `attending: true` → upsert registration as `standby` with `requested_at = now` (**back of the queue**), `payment_confirmed = false` unless a credit is spent (§12.3), `payment_link_sent_at` cleared.
- `attending: false` → `not_attending` (no gate check).
- Then the queue is re‑evaluated (§10.3).

UI: "I'm coming" / "Not coming" shown while registration is open for the player and they have no live registration; once signed up (attending/payment_pending/standby) only "Cancel participation" (with optional reason) is offered.

### 10.2 Player status path (as the player sees it)
Steps: **Registered → Payment** (one‑timers only) **→ Approved**.
| Registration | Shown as | Caption |
|---|---|---|
| none | not registered | "You haven't registered yet." |
| `standby`, unpaid one‑timer | step 1 "waiting" | "On the waiting list; when a seat frees up you'll be asked to pay." |
| `standby`, paid/member | step 2 (or 1) "paid · waiting" | "On the waiting list; you'll be approved automatically when a seat frees up." |
| `payment_pending` | step "awaiting payment" | "You have a seat. Complete payment to confirm it." |
| `attending` | all done | "Registered and approved. See you on the pitch." |
| `not_attending` | dead end | "You marked you're not coming." |
| `cancelled` | dead end | "Cancellation sent, awaiting handling" or "Cancellation handled · <review>." |

### 10.3 Queue algorithm (`rebalanceRegistrationQueue`) — runs after every registration change
Inputs: all registrations of the fixture with status not in (`cancelled`, `not_attending`), ordered by `requested_at`, then id.
1. `capacity = teams_per_pitch × players_per_team`.
2. **Auto‑open pitches**: `needed = floor(count / capacity)`. If `needed > approved_pitch_count`, raise it and create the pitches/teams. Pitches **never close automatically**.
3. `totalCapacity = approved_pitch_count × capacity`.
4. **Seats available (`slots`)**:
   - status `draft` (teams not built): `floor(count / capacity) × capacity` — seats are only confirmed in **complete pitch‑sized batches**; a partial group books nothing (everyone stays standby until the group completes).
   - any later status (teams exist): `min(totalCapacity, current seat holders)` — the seat count never grows by itself; a cancellation leaves a hole for the admin to fill.
5. **Keep existing seat holders** (attending/payment_pending). If there are more holders than `slots` (capacity reduced), keep ready ones first, then by `requested_at`.
6. **Fill free seats** (`slots − kept`) from everyone else: ready players first (by `requested_at`), then unpaid players (by `requested_at`).
7. Assign status: seated & ready → `attending`; seated & not ready → `payment_pending`; everyone else → `standby`. Members are always stored `payment_confirmed = true`.

Properties guaranteed (tested):
- Seats held never exceed capacity.
- Someone already told "you have a seat" (maybe sent a payment link) is never bumped by a later registrant.
- Membership gives no priority in placement; it only skips the payment step. Among those waiting, a ready (paid/credit/member) player gets a freed seat before an unpaid one.
- Re‑registering after cancelling puts you at the back.
- After teams exist, cancellations do not auto‑promote standby.

Example (capacity 15): 14 register → all standby, no pitch. 15th registers → pitch 1 opens; members → attending, one‑timers → payment_pending. 16th/17th → standby. A seat holder cancels (draft) → first standby fills the seat (payment_pending if unpaid).

The queue is also re‑evaluated whenever an admin loads the admin dashboard for a fixture.

### 10.4 Admin view of the queue
Seat holders sorted attending → payment_pending → standby, then by time; chunked into blocks of `capacity` ("ready pitch" when a block is full and confirmed; "filling n/capacity"; standby always in its own trailing block). Counters: confirmed, awaiting payment, standby. A block shows how many still need to pay. "Next in line" = earliest standby by `requested_at`.

---

## 11. One‑time payments

Payment happens **outside** the app (an external link). The app tracks *requested* and *confirmed*.

### 11.1 Payment links (club setting `payment_link`)
Object `{url, days1, days2, days3, days4, days5}`: `url` = one‑time fixture link; `daysN` = monthly subscription link for N billable days. Each must be empty or `https://…` (≤300 chars). Full admins only. Never sent to players in settings.

### 11.2 Requesting payment — `POST /api/admin/registrations/:id/payment-link {notify?}`
Full admin only. Refused if: player is a member; already confirmed; registration cancelled/not attending; fixture finished; no `url` link configured ("set it in Settings").
Two steps so a push is never a side effect:
1. Without `notify`: stamps `payment_link_sent_at` → the player's home screen now shows a **payment card** with the link. Returns the notification it *would* send.
2. The UI then asks "send a push too?" → same call with `notify: true` sends push *"Payment link — the payment link for the upcoming round is waiting on your home screen."* (audit `admin_send_payment_link`).

### 11.3 Payment card (player home)
Shown only while: link was sent **and** not confirmed **and** fixture not over **and** registration not cancelled/not_attending. Can show the fixture link and/or the subscription link (§19.6). Disappears once confirmed.

### 11.4 Confirming — `PATCH /api/admin/registrations/:id {payment_confirmed: true[, status: attending]}`
Then queue re‑evaluation turns a seated unpaid player into `attending`. Admin also has a cross‑fixture "payments awaiting confirmation" list (all `payment_pending` registrations, with fixture, price and link) and a WhatsApp deep‑link helper to message a player.

---

## 12. Cancellations & credits

### 12.1 Player cancels — `POST /api/matches/:id/cancel {reason?}`
Refused once fixture is finished/stats_published. Sets `cancelled`, stores reason (default "no reason given"), removes the player from any team (audit `player_left_team`), re‑evaluates queue.

### 12.2 Admin review
Unreviewed cancellations (cancelled, `cancellation_review IS NULL`) appear on the dashboard and bell, across all fixtures. Admin chooses:
- **Approve with credit** → `cancellation_review = "approved credit"`, `credited: true` → player `credits + 1`. Granted **only the first time** that cancellation is reviewed — retries never double‑credit (audit `credit_granted`).
- **Handled without credit** → review text only.

### 12.3 Spending credits on fixtures
When a **one‑timer with credits > 0** registers as attending (self or admin‑added as attending): registration is created `payment_confirmed = true`, `credits − 1` (audit `credit_used`). Members never spend credits on fixtures.

### 12.4 Credits on subscriptions
See §19.4/§19.5: credits reduce the monthly amount due and are **consumed** when the month is marked paid; rain‑outs grant credits.

---

## 13. Admin queue tools

| Action | Endpoint | Behaviour |
|---|---|---|
| **Add player to fixture** | `POST /api/admin/matches/:id/registrations {playerId, status: attending\|standby}` | Bypasses the registration switches; reactivates a cancelled row (clears reason/review, `requested_at = now`). One‑timer added as attending with a credit → spends it. Members marked paid. Then queue re‑evaluation (so an "attending" add can land on standby if seats are full). |
| **Change registration** | `PATCH /api/admin/registrations/:id {status?, payment_confirmed?, cancellation_reason?, cancellation_review?, credited?}` | Dropping to cancelled/not_attending frees their team seat. Then queue re‑evaluation. |
| **Remove from fixture** | same, `status: cancelled` + reason | Confirmation prompt. |
| **Move to standby** | `POST /api/admin/registrations/:id/standby` | From any status except standby. Sets `standby`, `requested_at = now` (back of the line, baked into order so later re‑evaluations don't undo it), clears cancellation fields, `payment_confirmed` reset to "is member". Frees team seat if they had one. |
| **Replace with standby** (game day) | `POST …/registrations/replace-with-standby {approvedRegistrationId, standbyRegistrationId, outgoingOutcome: standby\|removed}` | Approved player must hold a seat; other must be standby. Incoming takes the **exact queue spot** (outgoing's `requested_at`) and is `attending` if ready, else `payment_pending`. Outgoing → `cancelled` ("replaced by a standby player") or `standby` taking the incoming's old spot (payment reset to "is member"). Outgoing leaves their team and the **incoming is placed on that same team**. No queue re‑evaluation. |
| **Reorder** | `PATCH …/registrations/reorder {registrationId, toIndex}` | Rewrites `requested_at` for the whole active queue (1 s apart) in the new order, then re‑evaluates. Desktop drag or mobile tap‑to‑pick/tap‑to‑place. |
| **Promote next standby** | `PATCH /api/admin/registrations/:id {status: attending}` on the next‑in‑line | Only the next in line is offered (anyone else would be re‑sorted back). |

---

## 14. Pitches & teams

### 14.1 Pitches
- Created by fixture setup, by auto‑open (§10.3) or manually (`POST /api/admin/matches/:id/pitches {label?, isSenior?}` → next number, default label "מגרש N").
- Default labels: pitch 1 = "senior pitch" (`is_senior = true`), others "pitch N".
- Rename / toggle senior: `PATCH /api/admin/pitches/:id`.
- Close: `DELETE /api/admin/pitches/:id` → removes its teams, games and goals; its players fall back to the unassigned pool. `approved_pitch_count` is **not** lowered (otherwise it would be recreated immediately).

### 14.2 Teams
Each pitch gets `teams_per_pitch` teams, colours assigned in order from the fixed palette (cycling):
White `#f8fafc`, Black `#111827`, Green `#22c55e`, Blue `#3b82f6`, Yellow `#facc15`, Orange `#f97316`, Purple `#8b5cf6`, Red `#ef4444`, Grey `#94a3b8`, Pink `#ec4899`.
`PATCH /api/admin/teams/:id {color_name, color_hex, summary}` — colour must be an exact palette pair.

### 14.3 Auto‑balance — `POST /api/admin/matches/:id/autobalance`
Refused if no teams ("open pitches first") or no seat holders. Algorithm:
1. Players = all **seat holders** (attending + payment_pending), ordered by senior flag desc, `overall` desc, name. `overall = attack×0.5 + defense×0.4 + fitness×0.1`.
2. Split teams into senior‑pitch teams and regular teams; players into seniors and regulars.
3. Senior seats = senior teams × players_per_team. Seniors fill senior pitch first; leftover seniors go to regular pitches.
4. Top‑up of the senior pitch from regulars: if there are enough players to fill **every** team, fill all remaining senior seats; otherwise only its proportional share `round(players × seniorTeams / allTeams) − seniorsAlreadyThere` (so a small turnout doesn't fill the senior pitch and leave others empty).
5. Clear all current assignments, then **snake‑draft**: for each player (in order) choose among teams with room the one with fewest players, tie → lowest total rating; add the player. Players that don't fit stay unassigned. Senior‑pitch overflow spills into regular pitches first.
6. Status `draft → teams_draft`.

### 14.4 Manual moves
- **Assign to team** `POST /api/admin/teams/:id/players {playerId}`: if the player isn't `attending`, registers them as attending in the same step (admin's explicit confirmation; unpaid stays unpaid). Removes them from any other team in the fixture, then adds.
- **Remove from team** same endpoint `{action: "remove"}` → back to pool (registration unchanged).
- **Swap** `POST /api/admin/matches/:id/swap-players {playerAId, playerBId}` (one request, never overfills):
  - Both on teams (or one on a team and the other a seat holder in the pool): they trade places.
  - One on a team, the other **without a seat** (standby / not registered / out): a **substitution** — incoming takes the outgoing's seat and queue spot (`attending` if ready, else `payment_pending`), outgoing drops to `standby` in the incoming's old spot (or back of line).
- **Add to bench** `POST /api/admin/matches/:id/bench {playerId}`: registers as attending, unassigned, **without** queue re‑evaluation (so it can't be bumped back to standby).
- UI: desktop drag‑and‑drop; mobile tap a player then tap a team/pool/another player. A searchable "in/out" swap panel lists pool players, other active players, and assigned players (with their team/pitch).
- Team strength shown in UI = average of player strengths using the **configurable rank weights** (§23).
- Understaffed teams (fewer than players_per_team once lineups exist) are listed on the dashboard and raise a toast/bell item.

### 14.5 Player view of teams
When teams are visible: own pitch first (others folded), formation per team, own assignment card ("Today I play: <pitch> · <colour>" with 4 teammates). Tapping a player opens their stats (if enabled).

---

## 15. Live results

Recorded **by players during the session** on their own pitch (or by admins/stats admins on any pitch).

### 15.1 Access
`pitchForResultEntry`: pitch must belong to the user's club; fixture status must be `teams_published` or `finished`; admins/stats admins always; players only if they are on a team of **that pitch**. Otherwise 403. When status is `finished`, everything is **read‑only** (403 on writes): "game ended, recording closed". The "record results" tab is always present and explains why it's empty (lineups not published yet / you're not on a team / game over).

### 15.2 Operations
| Action | Endpoint | Rules |
|---|---|---|
| View pitch | `GET /api/pitches/:pid/games` | Teams with players, games, goals of this pitch — regardless of publish state. |
| New game | `POST /api/pitches/:pid/games {teamAId, teamBId}` | Two different teams of this pitch. Score starts 0‑0. |
| Delete game | `DELETE /api/pitches/:pid/games/:gid` | Removes its goals. |
| Add goal | `POST …/games/:gid/goals {scorerId, assistId?}` | Scorer must be on one of the two teams → that team is credited. Assist ≠ scorer. |
| Own goal | `POST …/goals {ownGoal: true, teamId}` | `teamId` = the side that **benefits**; must be one of the two teams; no scorer/assist recorded. |
| Delete goal | `DELETE …/goals/:goalId` | |
| Penalty shoot‑out | `PATCH /api/pitches/:pid/games/:gid {penaltyWinnerId \| null}` | Only while level; winner must be one of the two teams. |

**The live score is never typed**: after every goal add/remove, `team_a_goals`/`team_b_goals` = count of goal events credited to each team. A goal that makes the score no longer level **clears** any penalty winner.

UI: newest game first and auto‑expanded; "new game" picks two teams; a goal form per game (scorer from either team, optional assist from the scorer's team, own‑goal toggle); when level a "tied — decided on penalties?" picker (No / Team A / Team B); a penalties badge on settled games. Includes the match timer (§24.6).

---

## 16. Admin results, standings, standouts

### 16.1 Admin game entry — `POST /api/admin/pitches/:pid/games`
`{teamAId, teamBId, teamAGoals, teamBGoals, endedBy: time|two_goals, penaltyWinnerId?, events:[{teamId, scorerId?, assistId?, ownGoal?}]}`. Score is **typed** (events need not add up). UI auto‑creates one event row per goal on the scoreline for picking names. Penalty winner only when level and one of the two teams (else 400). Audit `stats_add_game`.

### 16.2 Edit / delete
`PATCH /api/admin/games/:id {teamAId?, teamBId?, teamAGoals?, teamBGoals?, endedBy?, penaltyWinnerId?}` — teams must differ and belong to the game's pitch; penalty winner is kept only if the resulting score is level and the winner is one of the (possibly new) teams, otherwise cleared. `DELETE /api/admin/games/:id`. Goals: `POST /api/admin/games/:id/goals {teamId, scorerId|ownGoal, assistId?}` (no roster check; assist ≠ scorer), `DELETE /api/admin/games/:id/goals/:goalId`. Admin edits work in any status.

### 16.3 Standings (per pitch)
For each game:
- Goals for/against added to both teams.
- Win → winner **3 pts**, +1 win, +1 head‑to‑head (winner over loser).
- Draw with penalty winner → shoot‑out winner **2 pts**, loser **1 pt**, winner +1 penalty win and +1 head‑to‑head; still a draw in W‑D‑L.
- Plain draw → **1 pt** each.

Ranking: points ↓, wins ↓, goals for ↓, then head‑to‑head (more wins over the other first).
Derived for display: matches played, draws (= level games), losses (= played − wins − draws), goal difference, win %, goals for/against per game. Result lists mark the winner (including shoot‑out winner) and append "(penalties)".

### 16.4 Standouts — `POST /api/admin/matches/:id/standouts {standouts:[{playerId, reason?}×5]}`
Exactly **5 distinct** players, ordered 1–5, replaces previous set.

### 16.5 Publishing
Set status `stats_published` (confirm). From then on players see games, goals, standings, standouts.

---

## 17. Visibility rules

Enforced **in the API payload**, not just hidden in the UI.

| Data | Admin / stats admin | Player |
|---|---|---|
| Other players' registrations (phone, payment, membership, cancellation reason) | Always | **Never** — a player's bundle contains only **their own** registration |
| Roster ("who's coming") | Always (with status & membership) | Only if `roster_published`; fields: name, photo, requested time, `playing` (= not standby). Shown seat holders alphabetically, standby in queue order |
| Teams & lineups | Always | Status ∈ teams_published, finished, stats_published |
| Games, goals, standings, standouts | Always | Only `stats_published` (the live pitch screen shows its own pitch's games to its players while teams_published/finished) |
| Player ratings (attack/defense/fitness/overall) | Always | Never |
| Credits | Own only | Own only |
| Payment link URLs | Settings | Only their own open payment request |
| Other players' stats modal | — | Only if setting `player_stats_visible` ≠ false |

`GET /api/matches/:id/bundle` lets a player open **any** fixture of any club they belong to (history), with the same rules.

---

## 18. Player statistics & history

`GET /api/players/:id/stats` (signed in; target must be in the caller's active club or share it):
- Totals: **goals** (non‑own‑goal events as scorer), **assists**, **appearances** (number of fixtures where they were on a team).
- History per fixture: fixture id/title/date, pitch, team colour, goals & assists in that fixture. Newest first.

Player UI: profile card with totals and "joined on"; "my history" card with a fixture picker (goals/assists per fixture) and drill‑down into any fixture's full published stats; "recent match" card. Stats tab: per‑pitch table + results list + scorers/assisters leaderboard (goals desc, assists desc, name) + standouts; opens on the viewer's own pitch.

---

## 19. Monthly subscriptions

### 19.1 Concept
A month = list of match dates × `price_per_match`. **Total = days × price** (never stored). Paying for the month makes the player a monthly member (free registration on member‑open fixtures, no per‑fixture payment).

### 19.2 Admin lifecycle
| Action | Endpoint | Rules |
|---|---|---|
| Create month | `POST /api/admin/subscriptions {year, month, pricePerMatch=39}` | One per club per month (409). Dates default to **every Sunday** of that month. Status `draft`. |
| Edit price / days | `PATCH /api/admin/subscriptions/:id {pricePerMatch?, matchDates?}` | Calendar grid toggles days. Changing days triggers rain‑credit settlement (§19.5). |
| Delete | `DELETE …/:id` | Drafts only. |
| Publish | `POST …/:id/publish` | Draft → `open` (visible, accepts signups). **Side effect**: finds the latest earlier open month; every current monthly member **without a paid signup** for that previous month loses membership (audit `subscription_reset_non_payers`). Returns `resetCount`. |
| Unpublish | `POST …/:id/unpublish` | Open → draft; signups/payments kept; the earlier reset is not reversed. |
| Mark paid / unpaid | `PATCH …/:subId/signups/:signupId {paid}` | See §19.4. |
| Payment link | `POST …/:subId/signups/:signupId/payment-link {notify?}` | Full admin; refused if paid; billable days = days − credits; 0 → "nothing to pay"; > 5 → "links exist for up to 5 days"; requires the matching `daysN` link. Same two‑step stamp‑then‑offer‑push as §11.2. |
| Remove signup | `DELETE …/:subId/signups/:signupId` | |

The player home shows only the **latest open** month (newest year/month).

### 19.3 Player actions
- **Sign up** `POST /api/subscriptions/:id/signup` — month must be open; idempotent.
- **Cancel signup** `POST /api/subscriptions/:id/cancel-signup` — refused once paid ("contact the admin").
- Card shows month, the dates, price per day, total, own signup state.

### 19.4 Amount due, paying and credits
- `amount_due = max(total − credits × price_per_match, 0)` for an unpaid signup.
- **Mark paid**: `used = min(player credits, number of days)` credits are **consumed**; records `paid_days = days at payment`, `credits_used = used`, `rain_credits = 0`; sets membership on (both tables). Shown as "paid · (paid_days − credits_used) × price ₪".
- **Mark unpaid**: refunds `credits_used`, takes back `rain_credits` (never below 0), clears the payment fields, membership off.

### 19.5 Rain‑outs (changing days of a paid month)
After any `matchDates` change, for every **paid** signup:
- `owed = max(0, paid_days − current number of days)`; `delta = owed − rain_credits`.
- `delta > 0` (days removed) → grant `delta` credits.
- `delta < 0` (replacement day added) → take back `min(−delta, player's current credits)` (only unspent credits; never negative).
- `rain_credits += delta`; audit `rain_credit_granted` / `rain_credit_revoked`.
Recomputed from totals each time, so re‑saving the same dates never double‑credits. Unpaid signups simply see a lower/higher total. Admin sees "rain credit: N" on the signup row; toggling a day on a month with payments reloads and toasts what happened.

### 19.6 Subscription payment card
Shown to a player whose signup has `payment_link_sent_at` and is unpaid. The URL is the `daysN` link where N = billable days (days − credits).

---

## 20. Notifications

### 20.1 Channels
- **Web push** (VAPID). Each device subscription stored per player (endpoint unique; re‑subscribe upserts). Dead endpoints (404/410) are deleted on send.
- **In‑app inbox**: every sent notification is also recorded per recipient; the player's bell shows the latest 20; a player can delete their own copy (`DELETE /api/notifications/:id`) without affecting others or the admin history.

### 20.2 Audiences
| Type | Recipients |
|---|---|
| `all` | All active players |
| `members` | Active monthly members |
| `one_timers` | Active non‑members |
| `match` | Registrations of a fixture with status attending / payment_pending / standby |
| `custom` | Explicit list of active player ids |
| `player` | One player (custom with one id) |

### 20.3 Sending (full admin)
- **Preview** `POST /api/admin/notifications/preview` → count + 6 sample recipients.
- **Send now** `POST /api/admin/notifications/send {audienceType, audienceParams, audienceLabel, title, body}` — title & body required; 0 recipients → 400. Returns recipient/sent/failed counts; logged to history (last 20 shown to admins).
- **Templates**: registration opened for members; registration opened for one‑timers; lineups published (match); registration list published (match); payment reminder (one‑timers); free text (all).
- **Contextual offers**: after opening a registration switch, publishing lineups, sending a payment link, or moving a fixture's date, the admin is asked "send a push?" with the prefilled text and audience.

### 20.4 Scheduled & recurring
`POST /api/admin/notifications/schedule {title, body, audienceType, audienceParams, audienceLabel, sendAt, repeatEveryHours?}`; `PATCH …/schedule/:id {active?, sendAt?, repeatEveryHours?}` (pause/resume/reschedule); `DELETE …/schedule/:id`.
A once‑a‑minute in‑process job sends every active schedule with `next_send_at ≤ now`, resolving the audience at send time. One‑off → deactivated after sending. Recurring → `next_send_at += repeat_every_hours` (from the scheduled time, not "now", so cadence doesn't drift). One failing schedule doesn't block others.

### 20.5 Player opt‑in
A home‑screen prompt asks to enable push (tries the OS prompt immediately; falls back to a button for browsers needing a gesture, e.g. iOS). "Not now" is remembered. Denied permission is final. The profile has an on/off toggle (`POST /api/push/subscribe {subscription}` / `POST /api/push/unsubscribe`); turning it off re‑enables the prompt later. Service worker shows the push (default title = app name) and opens the app on tap.

---

## 21. The bell: action items

Besides notifications, the bell lists **live to‑do items** (derived from state, so they vanish once handled), each jumping to where it's handled:

Player:
- Registration for the upcoming fixture is open and you haven't responded → fixture card.
- A monthly subscription month is open and you haven't signed up → subscription card.
- You have a payment waiting → payment card.

Admin (additionally):
- N join requests awaiting approval → players tab.
- N payments awaiting confirmation → registration tab.
- N cancellations awaiting handling → registration tab.
- N teams short of players → team builder.

Unread badge = notifications newer than the last time the bell was opened + to‑do items not yet seen. To‑do items can be dismissed; an item whose underlying ids change (new fixture, new request) reappears. Seen/dismissed/last‑opened are stored on the device.

---

## 22. Admin control dashboard

`GET /api/admin[?matchId][&subscriptionId]` returns everything the admin area needs: club (incl. join code), pending join requests, pending cancellations (all fixtures), pending payments (all fixtures), understaffed teams of the selected fixture, selected fixture bundle (full detail), all fixtures with pitch/team/registration counts, counts (pending players, payments, cancellations), all players with overall, last 30 audit rows, settings, questionnaire questions, last 12 subscription months + the selected one with signups, last 20 sent notifications, scheduled notifications.

Dashboard features:
- KPIs for the selected fixture (registered, confirmed, awaiting payment, standby, pending join requests…).
- **Next step** suggestion by status: draft → "N registered so far; when registration closes, build teams" (→ registration); teams_draft with no pitch → "open a pitch and build teams from N registrants"; teams_draft with pitches → "publish lineups when ready"; teams_published → "after the game, enter results"; finished → "results waiting to be published"; stats_published → "round complete — open the next one".
- Fixture status sheet (§9.3) and registration switches card (§9.4).
- Alert lists with inline actions: join requests (approve/reject), payments (confirm), cancellations (credit / no credit).
- Invite link card (copy/share `?code=` link).
- Toast whenever the number of understaffed teams increases.

Admin area tabs — *Fixture management*: fixtures, control, registration, pitches & teams, results. *Club management*: players, monthly subscription, notifications, settings, log.

---

## 23. Club settings

`PATCH /api/admin/settings/:key {value}` (upsert JSON).
| Key | Value | Effect |
|---|---|---|
| `payment_link` | `{url, days1..days5}` | §11.1 / §19.6. Full admin only; https only. Stripped from player payloads. |
| `player_stats_visible` | boolean (missing = true) | Whether players can open other players' stats. |
| `registration_questionnaire_enabled` | boolean (missing = false) | Whether signup has the questionnaire step. |
| `rank_weights` | `{attack, defense, stamina}` summing to 100 (default 50/40/10) | Player/team strength shown in the admin UI. Sliders are linked: moving one redistributes the difference across the other two **proportionally**, the last absorbing rounding so the sum stays exactly 100. |

Questionnaire management: add (`label`, `type`, options for dropdown/radio/multiselect, scale min/max (default 1–5) + end labels, required), edit, activate/deactivate, delete, move up/down (swap sort order).

---

## 24. Client‑side behaviours

1. **Landing view**: a fresh app session (tab/PWA fully closed) or > **1 hour** without interaction → admins land on the admin *control* tab, everyone else on the player home. Otherwise the last view is restored. Returning to a backgrounded app after the idle threshold applies the same rule. Interaction = pointer/key/touch.
2. **Views**: player home, lineups/match, record results, statistics, admin (admin/stats_admin), platform (platform admin). Invalid restored views fall back to home.
3. **Theme**: light/dark, applied before first paint, remembered per device (default = system preference).
4. **Back button / overlays**: opening a modal pushes a history entry so the phone's back button closes the modal instead of leaving the app.
5. **Avatar upload**: pick image → crop/zoom modal (circle, output 512×512) → `POST /api/uploads/avatar` (multipart `avatar`; jpg/png/webp/gif ≤ 5 MB) → returns a URL. Without a photo a generated placeholder avatar is used.
6. **Match timer** (on the results screen): countdown, default **7 minutes**, configurable; start/pause/reset; derived from a wall‑clock deadline and persisted on the device so it survives tab switches, backgrounding and app restarts; referee **whistle** at 1 minute left, **horn** at 0 (sounds unlocked by the first tap, can be muted).
7. **Confirm dialogs**: destructive/impactful actions ask first; some offer "don't ask again" (remembered per device). Cancel participation asks for an optional reason.
8. **Toasts** for every success/failure; network failure → "server unavailable, action not performed".
9. **Document title** = club name when signed in, app name otherwise.
10. **WhatsApp helper**: admin can open a WhatsApp chat to a player with a prefilled message (e.g. subscription amount due).

---

## 25. Audit log

Every state‑changing action writes `{org, actor, action, entity_type, entity_id, before, after, time}`. Admins see the latest 30 (paged 12 per page in UI). Actions:

`login, player_signup, player_update_profile, player_attending, player_not_attending, player_left_team, player_subscribe, player_cancel_subscription_signup, player_add_game, credit_granted, credit_used, rain_credit_granted, rain_credit_revoked, set_penalty_winner, stats_add_game, admin_create_match, admin_update_match, admin_delete_match, admin_add_registration, admin_update_registration, admin_move_to_standby, admin_replace_registration, admin_reorder_registration, admin_assign_player, admin_swap_players, admin_update_game, admin_add_goal, admin_remove_goal, admin_update_player, admin_delete_player, admin_add_player_note, admin_add_registration_question, admin_update_registration_question, admin_delete_registration_question, admin_create_subscription, admin_update_subscription, admin_delete_subscription, admin_publish_subscription, admin_unpublish_subscription, subscription_reset_non_payers, admin_mark_signup_paid, admin_mark_signup_unpaid, admin_delete_subscription_signup, admin_send_payment_link, admin_send_notification, admin_schedule_notification, admin_cancel_scheduled_notification, scheduled_send_notification, platform_create_org, platform_assign_admin`

---

## 26. API reference

Auth: 🌐 public · 👤 signed in · 🛠 admin or stats admin · 👑 full admin · 🏢 platform admin.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/health` | 🌐 | Liveness + DB time |
| POST | `/api/organizations/lookup` | 🌐 | Join code → club + questionnaire |
| POST | `/api/players/check-phone` | 🌐 | Is phone already in club |
| POST | `/api/players` | 🌐 | Sign up (pending) |
| POST | `/api/uploads/avatar` | 🌐 | Upload photo |
| POST | `/api/login` | 🌐 | Log in |
| GET | `/api/bootstrap` | 👤 | User, club, memberships, players, settings (no payment link), active fixture bundle, latest open subscription + my signup, my last 20 notifications, my open payment |
| GET | `/api/matches/:id/bundle` | 👤 | Any fixture of my clubs (player view) |
| POST | `/api/matches/:id/register` | 👤 | Coming / not coming |
| POST | `/api/matches/:id/cancel` | 👤 | Cancel participation |
| GET/POST/DELETE | `/api/pitches/:pid/games[/:gid[/goals[/:goalId]]]` | 👤 on pitch / 🛠 | Live results |
| PATCH | `/api/pitches/:pid/games/:gid` | 👤 on pitch / 🛠 | Penalty winner |
| GET | `/api/players/:id/stats` | 👤 | Totals + history |
| PATCH | `/api/players/me` | 👤 | Name / photo |
| POST | `/api/subscriptions/:id/signup` · `/cancel-signup` | 👤 | Monthly signup |
| DELETE | `/api/notifications/:id` | 👤 | Remove from my inbox |
| POST | `/api/push/subscribe` · `/api/push/unsubscribe` | 👤 | Push opt‑in |
| GET | `/api/admin` | 🛠 | Admin dashboard payload |
| PATCH | `/api/admin/settings/:key` | 🛠 (payment_link 👑) | Settings |
| GET/POST/PATCH/DELETE | `/api/admin/registration-questions[/:id]`, POST `/:id/move` | 🛠 | Questionnaire |
| GET | `/api/admin/players/:id/registration-answers` | 🛠 | Signup answers |
| PATCH / DELETE | `/api/admin/players/:id` | 🛠 / 👑 | Edit / delete player |
| GET/POST | `/api/admin/players/:id/notes` | 🛠 | Notes |
| POST / PATCH / DELETE | `/api/admin/matches[/:id]` | 🛠 | Fixtures |
| POST | `/api/admin/matches/:id/registrations` | 🛠 | Add player |
| POST | `/api/admin/matches/:id/bench` | 🛠 | Add to bench |
| POST | `/api/admin/matches/:id/registrations/replace-with-standby` | 🛠 | Game‑day replacement |
| PATCH | `/api/admin/matches/:id/registrations/reorder` | 🛠 | Reorder queue |
| PATCH | `/api/admin/registrations/:id` | 🛠 | Status/payment/review/credit |
| POST | `/api/admin/registrations/:id/standby` | 🛠 | Move to standby |
| POST | `/api/admin/registrations/:id/payment-link` | 👑 | Request fixture payment |
| POST | `/api/admin/matches/:id/pitches` | 🛠 | Add pitch |
| PATCH / DELETE | `/api/admin/pitches/:id` | 🛠 | Rename/senior · close |
| PATCH | `/api/admin/teams/:id` | 🛠 | Colour/summary |
| POST | `/api/admin/teams/:id/players` | 🛠 | Assign/remove |
| POST | `/api/admin/matches/:id/swap-players` | 🛠 | Swap / substitute |
| POST | `/api/admin/matches/:id/autobalance` | 🛠 | Build teams |
| POST | `/api/admin/pitches/:id/games` | 🛠 | Add game with score |
| PATCH / DELETE | `/api/admin/games/:id` | 🛠 | Edit/delete game |
| POST / DELETE | `/api/admin/games/:id/goals[/:goalId]` | 🛠 | Goals |
| POST | `/api/admin/matches/:id/standouts` | 🛠 | 5 standouts |
| POST / PATCH / DELETE | `/api/admin/subscriptions[/:id]` | 🛠 | Months |
| POST | `/api/admin/subscriptions/:id/publish` · `/unpublish` | 🛠 | Publish |
| PATCH / DELETE | `/api/admin/subscriptions/:subId/signups/:signupId` | 🛠 | Paid / remove |
| POST | `/api/admin/subscriptions/:subId/signups/:signupId/payment-link` | 👑 | Request month payment |
| POST | `/api/admin/notifications/preview` · `/send` | 👑 | Push |
| POST / PATCH / DELETE | `/api/admin/notifications/schedule[/:id]` | 👑 | Schedules |
| GET / POST | `/api/platform/organizations` | 🏢 | Clubs |
| POST | `/api/platform/organizations/:id/admins` | 🏢 | Assign admin |

Every admin route scopes by the caller's **active club**; ids from another club return 404 (never act cross‑club). Errors are JSON `{error: "<Hebrew message>"}` with 400/401/403/404/409; unhandled → 500.

---

## 27. Validation rules & error cases

- Phone: valid IL mobile only (signup, check‑phone, admin phone change). Duplicate in club → 409.
- Signup: name+phone required; join code required & valid; required questions answered.
- Login: pending/blocked/wrong password → 401; ambiguous club → 409 with choices.
- Register: fixture over → 400; audience closed → 403/400 with which audience is open.
- Cancel: fixture over → 400; no registration → 404.
- Payment link: member / already paid / not registered / fixture over / link not configured → 400; non‑full‑admin → 403.
- Payment link settings: non‑https → 400.
- Replace with standby: same id twice / missing outcome → 400; first not a seat holder / second not standby → 400.
- Swap: same player twice → 400.
- Auto‑balance: no teams / no seat holders → 400.
- Games: same team twice / team not on this pitch → 400.
- Goals: no scorer (non‑own‑goal) → 400; assist = scorer → 400; scorer not in either team (live) → 400; own goal team not in game → 400.
- Penalties: winner on a non‑draw or not one of the two teams → 400.
- Live writes when finished → 403; not on that pitch → 403.
- Standouts: not exactly 5 distinct → 400.
- Subscriptions: duplicate month → 409; delete non‑draft → 400; publish non‑draft / unpublish non‑open → 400; signup to non‑open → 400; self‑cancel when paid → 400; payment link when paid / 0 billable days / > 5 days / link missing → 400.
- Team colour not in palette → 400.
- Delete player: self → 400; in another club → 409; stats admin → 403.
- Notifications: missing title/body → 400; no recipients → 400; bad date → 400.

---

## 28. Rebuild notes, defaults & known quirks

Defaults: 3 teams/pitch, 5 players/team, kick‑off 21:30, one‑time price 39 ₪, monthly price 39 ₪/day, ratings 10/20, timer 7 min, session TTL 60 days, idle threshold 1 h, avatar ≤ 5 MB, password default `123456`, monthly days = Sundays.

Decisions worth keeping (they are deliberate):
- Clubs are never enumerable; the join code is the only entry point.
- Seats confirm in whole‑pitch batches before teams; after teams exist the seat count is frozen and holes are filled by the admin.
- Pitches open automatically, never close automatically.
- Queue order is data (`requested_at`); every admin move rewrites it so later re‑evaluations reach the same answer.
- Payment links are a two‑step (stamp, then optional push) — a push is never a side effect.
- Results are hidden from players until explicitly published; the API withholds them.
- Live scores are derived from goal events; admin scores are typed.

Known quirks in the current implementation (decide whether to replicate):
- Auto‑balance uses fixed weights 50/40/10 (`overall`), while the admin UI's strength numbers use the configurable `rank_weights`.
- Moving a player to standby, or replace‑with‑standby with outcome "standby", resets a paid one‑timer's `payment_confirmed` to false (the payment record is lost; admins typically grant a credit instead).
- `public_show_roster / public_show_standby / public_show_teams` columns exist on fixtures but are unused.
- The in‑app inbox is per player across clubs (recipient rows aren't club‑filtered on read).
- Platform admins are identified by phone in a table seeded at install.
