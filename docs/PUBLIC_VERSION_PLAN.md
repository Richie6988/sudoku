# Senseidoku: public Android version with ads

Name: **Senseidoku** (store title "Senseidoku: Sudoku Coach"). "Sudoku Sensei" and "Sensei Sudoku!" already exist on the App Store, and "Sudoku Dojo" on Android. No app found under "Senseidoku" (search of 30 Dec 2026).

Status: v1.0.0 debug APK built with test ads, 30 Dec 2026. Personal version (this repo, GitHub Pages, no ads) stays as it is.

## 1. Decisions

| Topic | Decision | Why |
|---|---|---|
| Packaging | **Capacitor 9** native shell around the existing web app, assets bundled offline | AdMob only runs natively. A TWA (Bubblewrap / PWABuilder) can only show web ads (AdSense), AdMob would be limited to native screens outside the web view. Capacitor keeps 100 % of the code and gives native plugins (ads, billing, notifications, camera, haptics). |
| Repo | New repo **`senseidoku`**, seeded from this branch, with this repo as `upstream` remote | GitHub does not let you fork your own repo into the same account. Engine, coach and OCR fixes flow `upstream → public` with a merge. |
| Business model | **Fair ads + one-time Pro purchase** | Ad pressure is the main complaint about the market leader (see §2). Rewarded ads first, interstitials capped and only after a win, never during play. |
| Positioning | **"The sudoku that teaches you"**: Sensei coach, hypothesis judge, academy, photo import | The best teaching app (Good Sudoku) is iOS only. On Android the teaching niche is held by older or paid apps. |
| Languages | English + French at launch, then ES, DE, PT, IT | The store is global; the UI is French only today. |
| Target | targetSdk 37 (Android 17, Capacitor 9 default), minSdk 26 | Play requires at least 36 since 31 Aug 2026. |

## 2. Benchmark

| App | Model | Known for | Weak spot reported | Lesson for us |
|---|---|---|---|---|
| Sudoku.com (Easybrain) | Free, ads, "Remove ads" IAP ($7.99 on the US App Store) | Mass market, 100M+ Android installs, hints, auto-check, daily challenges, separate Killer app | Reviews: too many ads, ads interrupting play, an ad appearing mid-move | Daily challenges and polish set the bar. Ad pressure is the opening. |
| Brainium Sudoku | Free, ads, one-time remove-ads | Hints that explain the logic, best-looking | Ads on Android | One-time purchase, visual polish |
| Good Sudoku (Zach Gage) | Premium | Teaching-first hints | **iOS only** | The teaching niche is open on Android |
| Enjoy Sudoku | Paid | Technique hints, stats | Paid upfront, niche | Depth of stats |
| Andoku Sudoku 3 | Free, minimal ads | Variants (X, Hyper) | Dated interface | Variants matter to enthusiasts |
| Open Sudoku | Open source, no ads | No ads, no IAP | Basic | Baseline for no-ads users |

### Where we already lead
- **Interactive coach** that guides step by step, tests an idea, and judges an ongoing hypothesis by contradiction, with a personality. No app above does the hypothesis judge.
- **Academy**: 13 techniques with interactive exercises, from singles to reasoning by contradiction.
- **Photo import** of a paper grid, read on the phone.
- **Formats**: 4×4 to 16×16 and irregular blocks (Puzzle).
- Several games in progress, grid codes, gamification (XP, levels, badges, streaks).

### Gaps to close
| Gap | Priority |
|---|---|
| English and other languages | P0 |
| First-run onboarding (30 s, Sensei introduces himself) | P0 |
| Durable storage (WebView localStorage can be wiped) and cloud backup | P0 |
| Native feel: splash, status bar, Android back button, native haptics, adaptive icon | P0 |
| Killer sudoku (Easybrain ships a separate app for it) and X-Sudoku | P1 |
| Daily challenge calendar with monthly trophy | P1 |
| Opt-in daily reminder notification | P1 |
| Google Play Games: achievements (our badges), daily leaderboard, cloud save | P1 |
| Themes (paper, sepia, high contrast, colour-blind safe), larger digits, left-handed keypad | P1 |
| "Fill all candidates" assist (with an XP cost) | P1 |
| Events and seasons, tablet and landscape layout, TalkBack accessibility, home-screen widget | P2 |
| Handwritten digits in photo import (on-device ML) | P2 |

## 3. Monetization: fair ads

Rules, enforced in code with remote-adjustable caps:
1. **Never an ad during a game.** No banner on the game screen.
2. **Interstitial only after a solved grid**, at most 1 per 2 wins and 1 per 4 minutes. None during the first 3 games or the first day. None after the daily challenge.
3. **Rewarded ads, always opt-in.** Choices offered: "Sensei reveals the move" beyond a free daily quota (teaching hints stay free and unlimited); double XP on a grid; extra photo imports beyond a free quota.
4. **Optional adaptive banner** on Home and Stats only. Off at launch, test it later.
5. **Pro, one-time purchase** (suggested €4.99): no ads, unlimited reveals, all themes. It sits between Brainium's one-time unlock and Sudoku.com's $7.99.

Revenue model, to fill in with real data after the closed test (no reliable public figure for our niche):
`monthly revenue ≈ DAU × 30 × (ad impressions per DAU × eCPM / 1000) + new installs × Pro conversion × price × 0.85`
(0.85 = after the Play fee on the first $1M per year.)

## 4. Technical architecture

```
senseidoku/
  www/                  web app (today's index.html, css, js, icons)
  android/              generated by Capacitor, committed
  capacitor.config.json appId "io.github.richie6988.senseidoku", webDir "www"
  package.json          scripts: build, sync, apk, aab
  js/platform.js        single bridge: ads, billing, storage, haptics, notifications, share
  .github/workflows/    CI: signed AAB on tag, debug APK on every push
  docs/privacy.html     privacy policy (GitHub Pages)
```

- `platform.js` detects Capacitor. On the web every call is a no-op, so the same code runs as the ad-free PWA.
- Plugins (Capacitor 9):

  | Need | Plugin |
  |---|---|
  | Ads, including GDPR consent (Google UMP) | `@capacitor-community/admob` 9.x |
  | Pro purchase | a Play Billing plugin (`cordova-plugin-purchase` or `@capgo/native-purchases`) |
  | Durable storage | `@capacitor/preferences` |
  | Camera, so photo import is reliable in the web view | `@capacitor/camera` |
  | Native shell and device features | `@capacitor/app`, `@capacitor/splash-screen`, `@capacitor/status-bar`, `@capacitor/haptics`, `@capacitor/local-notifications`, `@capacitor/share` |
- Service worker off in the native build (assets are local).
- Ads in development use Google's **test ad unit IDs only**. Never tap real ads on your own device: that is invalid traffic and can close the AdMob account.
- Signing: Play App Signing with an upload key. The keystore lives in GitHub secrets, never in the repo.

## 5. What only you can do

1. **Google Play developer account.** A one-time fee and identity verification. A personal account created after 13 Nov 2023 must run a **closed test with at least 12 testers opted in for 14 days in a row** before production. Start recruiting testers now: family, friends, sudoku communities.
2. **AdMob account**: add the app, create one interstitial and one rewarded unit, set up payments, and publish the GDPR message under Privacy & messaging.
3. **Store listing**: name (≤ 30 characters, check the trademark), short and long descriptions in EN and FR, 512 px icon, 1024×500 feature graphic, screenshots. I prepare all the content.
4. **Console forms**: Data safety (the ads SDK uses the advertising ID), content rating, target audience 13+ (keeps the app out of the Families policy), privacy policy URL.

## 6. Roadmap

| When | Who | What |
|---|---|---|
| Week 1 | Claude | Repo, EN/FR i18n, Capacitor shell, `platform.js`, test ads + consent, Pro purchase scaffold, durable storage, privacy policy, CI, installable debug APK |
| Week 1 | You | Play and AdMob accounts, recruit 12+ testers |
| Weeks 2–3 | Both | Closed test, 14 days. Meanwhile: onboarding, Killer sudoku, daily calendar, notifications, themes |
| Week 4 | Both | Production FR + EN, store optimisation |
| Then | Claude | Play Games, more languages, events, tablet layout, accessibility |

## 7. KPIs and guardrails

- Retention D1 / D7 / D30
- Sessions per day
- Ad impressions per DAU
- ARPDAU (average revenue per daily active user)
- Pro conversion
- Crash-free users > 99.5 %
- Rating ≥ 4.6

**Guardrail:** if the rating drops or ad-related reviews appear, lower the interstitial cap before anything else.

## 8. Risks

| Risk | Mitigation |
|---|---|
| Ads hurt the rating | Rewarded first, strict caps, Pro at a fair price |
| 12-tester rule delays launch | Start recruiting now, keep testers active with builds |
| Slow generation of large grids on low-end phones | Already in a Web Worker with a time budget; cap 16×16 difficulty |
| Lost progress when the web view is cleared | Preferences storage, JSON export, Play Games cloud save |
| AdMob policy strike | Test IDs in development, ads only at natural breaks |

## 9. Battle mode (v1.2): duels, ladder, badges

Our generator is deterministic: a code such as `9H-K3F9QZ` gives the same grid on every phone. So a battle never sends a grid, only a code. The server matches players, checks results and updates ratings.

### Modes
| Mode | How it works | Version |
|---|---|---|
| Asynchronous duel | Challenge a friend by link, or a random opponent of similar level. Each plays the same grid within 24 h. Best score wins: time + 30 s per mistake. | v1.2 |
| Weekly ladder | The same 5 grids for everyone each week, ranked by total score | v1.2 |
| Live duel | 3-2-1 start, opponent's progress bar (cells filled, mistakes), first correct grid wins. Sensei commentates ("your opponent just placed 3 digits in a row…"). | v1.3 |

In ranked games: no Sensei, no hypothesis judge, no auto-fill. Notes are allowed.

### Levels: martial-arts belts
- A Glicko-2 rating per format (9×9 classic at launch), shown as belts: white, yellow, orange, green, blue, brown, then black belt 1st to 9th dan, then **Sensei**.
- Monthly seasons with a partial reset.

### New badges
- First duel won
- 10 wins in a row
- Comeback: a win after 2 mistakes
- Perfect duel: no mistakes
- Each new belt
- Season podium
- Beating a higher dan

### Anti-cheat (the hard part)
- The ranked grid code is drawn by the server when the match starts, so it can't be prepared in advance.
- The phone sends its move log (cell, digit, time). A server function replays it with the same `engine.js`: correct grid, human pace (no burst of entries).
- Play Integrity API: genuine app and device for ranked mode.
- Detection of statistical outliers (sudden jumps, inhuman speed) and reporting.

### Tech
| Need | Choice |
|---|---|
| Identity | Google Play Games Services v2, automatic sign-in with no form. It also gives achievements (our badges) and the weekly leaderboard for free. |
| Server | Firebase: Auth (Play Games), Firestore (players, matches, ratings), Cloud Functions (matchmaking, verification, ratings), Realtime Database (live duel) |
| Cost | Blaze plan (pay as you go); the free quota covers the start |
| Privacy | Online mode opt-in; privacy policy and Data safety form updated (player ID, results) |

### Monetisation
- Never pay-to-win.
- No ads during a battle. A finished battle counts as a win for the interstitial rules.
- Cosmetics (belt colours, Sensei outfits) go in Pro.

### Prerequisites and effort
| What | Who | Effort |
|---|---|---|
| App created in Play Console (Play Games needs it) | You | — |
| Firebase project (free to create) | You | — |
| Asynchronous duels and weekly ladder | Claude | about 2 to 3 weeks |
| Live duel | Claude | 1 to 2 more weeks |

## Sources
- Market and ads: [sudoku-play.org comparison](https://sudoku-play.org/best-sudoku-apps/), [Gaming Route](https://gamingroute.com/best-sudoku-apps/), [NearHub no-ads list](https://www.nearhub.us/blog/10-best-sudoku-apps-no-ads), [Sudoku.com App Store listing](https://apps.apple.com/us/app/sudoku-com-number-games/id1193508329?xs=1), [Easybrain reviews](https://ie.trustpilot.com/review/www.easybrain.com)
- Play rules: [12 testers / 14 days](https://support.google.com/googleplay/android-developer/answer/14151465), [target API 36](https://support.google.com/googleplay/android-developer/answer/11926878)
- Tech: [AdMob + UMP with Capacitor](https://capgo.app/blog/admob-gdpr-consent-capacitor/), [ads in a TWA](https://kiwix.lema.org/stackoverflow.com_en_all_2023-11/questions/60899706/is-there-a-way-to-add-admob-to-a-trusted-web-activity), npm registry (Capacitor core 9.2.1, admob plugin 9.1.2, checked 30 Dec 2026)
