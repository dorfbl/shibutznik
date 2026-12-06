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
| N-G04 | high | One credit pays for two rounds when registrations race | Bug | RC1 | 1 | **Fixed** (r01) |
| N-E01 | high | Two phones starting the same game create two games | Bug | RC1 | 1 | **Fixed** (r01) |
| N-E02 | high | Goal on a stale screen goes into the previous game | Bug | RC1 | 1 | **Fixed** (r01) |
| N-B03 | high | Two admins: second save silently undoes the first | Bug | RC1 | 1 | **Fixed** (r01) |
| A1-02 | high | "Move to standby" undone on next load (members / paid) | Bug | RC2 | 1 | **Fixed** (r01) |
| A1-15 | high | Same as A1-02 (UX finding) | Bug | RC2 | 1 | **Fixed** (dup of A1-02) |
| A1-01 | high | Closing a sheet also closes the next/parent sheet | Bug | RC3 | 2 | Pending |
| A1-14 | high | Confirm inside a sheet also closes the parent sheet | Bug | RC3 | 2 | Pending (dup of A1-01) |
| A1-12 | high | Rain push-offer closes by itself | Bug | RC3/RC8 | 2 | Pending |
| N-I04 | medium | Android back leaves the app instead of previous tab | Bug | RC3 | 2 | Pending |
| N-J01 | medium | Sheets aren't real dialogs (focus, Escape, trap) | Bug | RC3 | 2 | Pending |
| N-B04 | medium | Admin screens never refresh on their own | UX | RC4 | 2 | Pending |
| N-I02 | low | Server errors reach the player in raw English | UX | RC5 | 2 | Pending |
| N-I03 | low | Expired session drops to login without saying why | UX | RC5 | 2 | Pending |
| A1-11 | medium | Invalid invite code has no clear message | UX | RC5 | 2 | Pending |
| N-C02 | high | Standby player who gets a seat is never told | UX | RC6 | 3 | Pending |
| N-D01 | high | Postponed round changes date silently | UX | RC6/RC8 | 3 | Pending |
| N-D02 | medium | No way to ask players to re-confirm after a date change | Rule | RC8 | 3 | Requires Approval (D4) |
| N-D03 | medium | Cancel copy promises auto-replacement after lineups | Bug (copy) | RC7 | 3 | Pending |
| N-D04 | high | Team short after lineups raises no alert | UX | RC7 | 3 | Pending |
| N-E03 | medium | Players can cancel a match they're already playing | Bug | RC7 | 3 | Pending (approved in plan §2) |
| A1-13 | medium | First registrants are told they're on the waiting list | Bug (copy) | RC9 | 3 | Pending |
| N-A01 | medium | New round opens with registration closed, nothing says so | UX | RC9 | 3 | Pending |
| N-C01 | medium | Cancellation alert doesn't say whether the player paid | UX | RC10 | 4 | Pending |
| N-C03 | medium | Paying player isn't told what happens to the money on cancel | UX (copy) | RC10 | 4 | Pending |
| N-C04 | low | Spending a credit is invisible to the player | UX | RC10 | 4 | Pending |
| N-G01 | medium | After joining the subscription there's no way to pay | UX | RC10 | 4 | Pending |
| N-G03 | high | New month silently downgrades unpaid members (incl. admins) | Rule + UX | RC11 | 4 | Requires Approval (D3) |
| N-G02 | medium | Un-marking a paid subscription is one unconfirmed tap | UX | RC12 | 4 | Pending |
| N-H02 | high | Assistants have full admin power except push | Rule | RC13 | 5 | Requires Approval (D1) |
| N-F01 | medium | Un-publishing a finished round is one unconfirmed tap | UX | RC12 | 6 | Pending |
| A1-16 | medium | Deleting a goal has no confirmation or undo | UX | RC12 | 6 | Pending (Undo, per plan §6) |
| A1-17 | low | "Delete game" uses native confirm() | UX | RC12 | 6 | Pending |
| A1-21 | low | Deleting a scheduled notification has no confirmation | UX | RC12 | 5 | Pending |
| A1-05 | medium | Stage's main action is below the fold on a phone | UX | RC16 | 5 | Pending |
| N-A02 | low | Invite link buried in Club → Settings | UX | RC16 | 5 | Pending |
| A1-04 | medium | Re-balancing spreads players thinly over every open pitch | Rule | — | — | Requires Approval (D5) |
| N-F02 | medium | Editing a score by hand leaves scorers out of sync | Rule | RC14 | 6 | Requires Approval (D2) |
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
- **Live games (N-E01).** Kick-off locks the pitch. The /next/ client sends `afterGameId` (the game it is showing); if another phone already started a newer game it gets 409 and refreshes. Any client repeating the same pairing within 60 s of a game with no goals gets that game back instead of a duplicate (covers the classic client and retries). `game_results.created_at` added.
- **Stale goals (N-E02).** The /next/ client sends `expectLatest`; the server refuses (409, Hebrew message) a goal for a game that is no longer the pitch's latest, checked again under the pitch lock. The classic client, which can deliberately back-fill earlier games, is unaffected because it doesn't send the flag.
- **Two admins (N-B03).** The round edit sheet sends only the fields the admin changed, plus `expect` = the value each field had when the sheet opened. The server compares under a row lock and returns 409 with the current values if someone else changed one of those fields; different fields from two admins both save. Stage changes and registration switches send `expect` too. On any 409 the client reloads. The edit form no longer resets if data refreshes while it is open.
- **Standby hold (A1-02/A1-15).** New `registrations.held_on_standby`. "Move to standby" and the outgoing side of "replace with standby" set it; the automatic queue never seats a held registration. It is cleared by any explicit admin move (add, bench, reorder, status change, replace) or by the player re-registering after leaving. The freed seat goes to the next in line immediately.

Not in this batch (by design): score-vs-scorers consistency (N-F02) needs decision D2; live auto-sync is Batch 2/6.

## Open product decisions (בעברית)

### D1 · הרשאות "עוזר" (N-H02)
**היום:** עוזר (`stats_admin`) עובר את אותה בדיקת הרשאה כמו מנהל בכל נתיבי `/api/admin`. הדבר היחיד שחסום לו הוא שליחה ותזמון של התראות. בפועל הוא יכול למחוק מחזור, לתת זיכויים, לסמן תשלומים, לשנות מחירים והגדרות מועדון ולערוך שחקנים.
**הצעה:** עוזר שומר על כל מה שקשור ליום המשחק: לייב, תוצאות, הרכבים, תור ההמתנה וסימון הגעה. מנהל מלא בלבד: מחיקות (מחזור, שחקן, משחק שפורסם), כסף (זיכויים, ביטול סימון תשלום, מחירים, קישורי תשלום), מנויים, הגדרות מועדון ותפקידים. האכיפה בשרת, ובממשק הכפתורים מוסתרים.
**חלופות:** (א) להשאיר כמו היום ולשנות רק את השם ל"מנהל משנה". (ב) רשימת הרשאות לכל עוזר (גמיש יותר, מורכב יותר).
**המלצה:** ההצעה. מטריצה מלאה תוצג לפני מימוש.

### D2 · שינוי תוצאה ידני מול רשימת הכובשים (N-F02)
**היום:** מנהל יכול להעלות תוצאה ידנית (2:1 ← 3:1) בלי לציין כובש. הטבלה מתעדכנת, טבלת הכובשים לא.
**הצעה:** כשמעלים תוצאה, לשאול "מי הבקיע?" עם אפשרות "לא ידוע". נרשם אירוע שער בלי כובש, וכך התוצאה תמיד שווה למספר אירועי השער.
**חלופות:** (א) לחסום שינוי ידני ולאפשר רק הוספת שער. (ב) להשאיר, ולהציג אזהרה "התוצאה לא תואמת לכובשים".
**המלצה:** ההצעה (שער "לא ידוע").

### D3 · מעבר חודש מנוי (N-G03)
**היום:** פרסום חודש חדש מסיר סטטוס מנוי מכל מי שלא שילם, כולל מנהלים, בלי להראות למי זה יקרה ובלי להודיע להם.
**הצעה:** לפני הפרסום יוצגו רשימת מי ירד ממנוי ומה ישתנה. מנהלים לא יורדו אוטומטית (הרשאות המנהל בכל מקרה לא תלויות במנוי). כל מי שהסטטוס שלו השתנה יקבל הודעה באפליקציה.
**שאלה פתוחה:** האם בכלל להוריד מנוי ממי שלא שילם בזמן הפרסום, או רק בתאריך יעד (למשל המשחק הראשון בחודש)?
**המלצה:** רשימה + הודעה + אי־הורדת מנהלים עכשיו. את מועד ההורדה תחליט אתה.

### D4 · אישור הגעה מחדש אחרי דחייה (N-D02)
**הצעה:** בדחיית מחזור המנהל בוחר "לבקש אישור מחדש". כל הרשומים עוברים למצב "ממתין לאישור" עם מועד אחרון. התשלומים והזיכויים נשמרים.
**שאלות:** (1) מי שלא אישר עד המועד: המקום משתחרר אוטומטית לבא בתור, או שהמנהל מחליט? (2) שחקן ששילם ולא יכול להגיע במועד החדש: מקבל זיכוי אוטומטית, או שהמנהל מחליט כמו בביטול רגיל?
**המלצה:** (1) המנהל מחליט, עם כפתור "שחרר את כל מי שלא אישר". (2) כמו ביטול רגיל, ההחלטה אצל המנהל.

### D5 · חלוקה מחדש בין מגרשים (A1-04)
**היום:** "איזון אוטומטי" מפזר את השחקנים על כל המגרשים הפתוחים, גם כשמגרש לא מלא, כך שנוצרות קבוצות דלילות.
**הצעה:** למלא מגרש אחרי מגרש, ולהשאיר מגרש חלקי רק אחרון.
**המלצה:** לא לשנות בלי אישורך. זה אלגוריתם השיבוץ.

### D6 · תשלום של שחקן שהועבר להמתנה (שינוי שבוצע ב־Batch 1, לאישורך)
**היה:** העברה להמתנה איפסה את "שולם" אצל חד־פעמי. זה היה עקיפה טכנית כדי שהתור לא יחזיר אותו אוטומטית, ובפועל המידע שהוא שילם נמחק.
**עכשיו:** סימון "שולם" נשמר. השחקן לא יחזור אוטומטית למגרש, כי הוא "מוחזק בהמתנה". אם יוחזר למגרש, הוא נחשב כמי שכבר שילם.
**אם תעדיף את ההתנהגות הקודמת:** שינוי של שורה אחת.
