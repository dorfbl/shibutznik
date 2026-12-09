# SQUADIO — manual checklist on real devices

## Your phone — the short release check (≈ 15 minutes, iPhone first)

Run on the **new version** before inviting players (a staging copy, or production right after the deploy using your own admin account and a test round you then delete). No real payments; pushes only to yourself.

| # | Do this | Pass if | ✓ |
|---|---|---|---|
| A | Safari → `https://shib.kefar-sava.co.il/next/` → sign in | home screen, Hebrew, right to left | |
| B | **Immediately after sign-in** (don't wait), drag the ticket's swipe button to register — with your finger, one smooth drag | "נרשמת!" and the ticket changes; reload → still registered. Repeat 3 times (cancel in between). **This is the unconfirmed WebKit item (B8-12)** — note any swipe that snaps back | |
| C | Same swipe after waiting 5 seconds on the home screen | registers | |
| D | Open the profile sheet → close with ✕; open → swipe it down | closes each time, page behind usable | |
| E | Profile → change photo → pick a photo | new photo shows; reload → still there | |
| F | Sign out → sign in with a wrong password twice, then the right one | the two wrong ones say "טלפון או סיסמה לא נכונים…", the right one signs in (no lock-out) | |
| G | Admin → LIVE of the test round: start a game, add a goal with one hand, remove it, "ביטול" | score and undo correct | |
| H | Home-screen app (Share → Add to Home Screen) → open it → Profile → enable notifications | "התראות פעילות" | |
| I | Admin (another device or laptop) → התראות → custom audience = **only you** → send | arrives once, Hebrew | |
| J | Tap that notification (app closed, then again with the app open on another tab) | opens **the new app** (`/next/`), inbox open; app open → it comes to the front on the right screen | |
| K | Delete the test round | gone; nobody else notified (only you were registered) | |

Release condition: **B, D and G must pass on an iPhone.** If B fails, record: iOS version, Safari or home-screen app, how long after sign-in, and whether a second drag works.

None of these has been performed yet. Automated runs used Chromium and Firefox; WebKit ran in an isolated container (see `FINAL_ACCEPTANCE.md`). Mark each line with date, device and result. Use a **test club or a staging copy**, never real payments, and send pushes only to the tester's own device.

Devices: iPhone (iOS 17 or later) in Safari, the same iPhone with the app added to the home screen, an Android phone in Chrome, and the same Android phone with the app installed.

## 1. Every device (≈ 15 min each)
| # | Check | Expected | iPhone Safari | iPhone PWA | Android Chrome | Android PWA |
|---|---|---|---|---|---|---|
| 1 | Open `/next/`, sign in | home screen, Hebrew, right-to-left | | | | |
| 2 | **Swipe to register** on the ticket (finger) | "נרשמת!", the ticket updates | | | | |
| 3 | Open the profile sheet, close it with ✕, with a swipe down, with Back (Android) | closes; Back closes only the sheet | | | | |
| 4 | Pinch to zoom | zooms | | | | |
| 5 | Rotate / small screen (iPhone SE size if available) | no sideways scroll | | | | |
| 6 | Airplane mode, then a tap | "אין חיבור לאינטרנט…", nothing lost; reconnects by itself | | | | |
| 7 | Leave the app for 10 minutes, come back | data refreshes, still signed in | | | | |
| 8 | Admin: LIVE — start a game, add a goal with one hand, remove it, "ביטול" | score and undo correct | | | | |
| 9 | Admin: payments sheet, a swipe confirmation | swipe works with a finger | | | | |
| 10 | After an update is deployed: reopen the installed app | the new version loads (or "רעננו" then loads) | | | | |

## 2. Push notifications (PWA on both phones; iPhone requires the home-screen app, iOS 16.4+)
| # | Check | Expected | iPhone PWA | Android PWA |
|---|---|---|---|---|
| 11 | Profile → enable notifications | permission prompt; "התראות פעילות" | | |
| 12 | Deny permission, then re-enable from system settings | the app explains the state, no error | | |
| 13 | Admin sends a test notification to **custom = only the tester** | arrives once, Hebrew, right-to-left | | |
| 14 | Tap the notification (app closed; app open) | opens the new app `/next/` — admin messages open the inbox, round/payment notices open home, lineup changes open הרכב, late cancellations open ניהול for staff (B8-11 fixed). A push sent before the update opens `/next/` home. | | |
| 15 | Archived tester (staging): send to "everyone" | nothing arrives | | |

## 3. Screen readers
| # | Check | Expected | iPhone VoiceOver | Android TalkBack |
|---|---|---|---|---|
| 16 | Navigate the home screen | every button has a Hebrew name; the order makes sense | | |
| 17 | Activate a swipe confirmation (double tap) | it commits (keyboard/assistive path) | | |
| 18 | Open and close a sheet | focus moves into the sheet and back to the opener | | |
| 19 | A failed action (airplane mode) | the error is read out | | |
| 20 | LIVE: steppers and goal buttons | "הוספה · …", team names read | | |

Release condition: lines 2, 3 and 8 (= short check B, D, G) must pass on an iPhone (the automated WebKit run could not confirm the swipe right after sign-in).
