# Verifier report: Stadium Tycoon, deeper game day (preset-crew checkpoint)

No `game-verifier` agent ships with the skill, so I ran the four blocking checks myself. Browser: headless Chrome (SwiftShader software WebGL) at 375×812 @2x, 430×932 @1x and 812×375 @1x. Touch input came from Puppeteer's touchscreen. Style bible: `STYLE-BIBLE.markdown` (cel-shaded + low-poly).

Gates: `npm test` 80/80 pass; `npm run typecheck` clean; `node scripts/balance.ts` five PASS lines; `npm run build` OK.

## Blocking checks

| # | Check | Result | Evidence |
|---|---|---|---|
| a | Art matches the direction | **PASS** | Screenshots show faceted low-poly stands, two-step toon shading, ink outlines on structures, kiosks, staff and props, none on fans or particles. Palette matches the bible. Orange appears only on trouble tags, the incoming-trouble toast and gulls/fire tags. The night shot keeps the same shading, darker. |
| c | No web-app chrome | **PASS** | Every screen (presets, posting, play, final) is canvas-drawn: ink scorebug, cut-corner panels with hard offset shadows, icon tokens. No white rounded cards, pill buttons, system font or emoji. Lilita One only; no DOM UI (no innerHTML or DOM element creation in `src`). |
| e | Fits the phone viewport | **PASS** | `scrollHeight === innerHeight` at 375×812, 430×932 and 812×375. Safe areas via `env()` probe. Tap targets: bench tokens are at least 44×44 (48×44 at 375 wide with six tokens), mute hit area is its rect plus 6 px padding, buttons are about 58 px tall. Landscape (812×375) shows "TURN YOUR PHONE UPRIGHT TO PLAY" on a dark background, nothing else. |
| h | One full round via real touch | **PASS** | See "How the full round was run". |

## How the full round was run

`scripts/play.mjs` with `speed=6` replaced by `speed=2` (a temporary copy, deleted afterwards; the committed script is unchanged), seed 21, 375×812 @2x, `--shots`. All input is Puppeteer touch (tap, touchStart/Move/End). Output:

- PASS (a) preset + post + PLAY BALL (Dee dragged to E106, then PLAY BALL tapped)
- PASS (c) drop on a post moves
- PASS (d) release over the bench (nothing sent to the sim)
- PASS (b) drop on trouble assigns (Big Sal to foam #1, staffId matched)
- PASS (e) target vanishes mid-drag (0 page errors)
- INFO ended final, mood 71; next game day returned to presets: true
- 29 trouble assignments via touch, `pageerrors: []`, 5/5 checks.

The game reached FINAL: Possums 13, Moose 10, 3 stars, "A perfect game day".

## Screenshots (all read and checked)

- `/tmp/shots/v-presets.png`: title over the stadium, three blue cut-corner preset buttons (Sal and the Rookies, Deep Bench Rotten Pipes, Shiny Pipes Thin Crew), a cream how-to panel with three icon rows, credits at the bottom.
- `/tmp/shots/v-posting.png` (deepBench): "POST YOUR CREW" panel, green PLAY BALL, white ring posts labelled around the stands, six bench tokens each showing a post code (W101, E107, ...), staff standing on their rings.
- `/tmp/shots/v-mid.png` (shinyPipes, nearest bot, Q2): scorebug, mood bar, money, orange "DRIPPY TAP IN 110" warning toast, two staff tokens on the bench.
- `/tmp/shots/v-night.png` (Q4): dark blue sky, two orange gull tags with timer bars (big trouble), three staff tokens marked FIXING.
- `/tmp/shots/v-final.png`: FINAL card, 13-10, three stars, mood 100, $31,830, NEXT GAME DAY button.
- `/tmp/shots/v-430.png` (430×932): layout scales cleanly, flare-up toast, two trouble tags, "+3 MOOD" toast.
- `/tmp/shots/v-landscape.png`: rotate prompt only.
- `/tmp/shots/t10-drag.png` (from play.mjs): mid-drag cutaway with a translucent token ghost above the finger, an "ETA 3s" readout, the trouble target highlighted, bench slot emptied and labelled with its destination (NE).
- `/tmp/shots/t10-play-end.png`: FINAL card from the speed=2 touch run (13-10, mood 71, 30 handled, "MARATHONER" growth toast fading).

## Warnings and notes

- **Real-device fps is not verified.** SwiftShader is a CPU rasterizer (about 1 to 3 fps here). Counts were about 110 to 156 draw calls and 87k to 90k triangles per frame, which should suit a phone GPU but needs checking on a phone.
- **Sound is not verified.** Web Audio is synthesized and unlocked on first tap; it cannot be heard headless.
- **`speed=6` relocation note:** the full round with `speed=6` relocates because SwiftShader can't keep up with the sim. At `speed=2` it finishes. This is a headless artifact; the balance script covers sim logic separately.
- The only console error is a favicon 404 from the local preview server.
- The "STAFF" bench at the bottom shows the whole crew (one token per staffer, up to six) on the posting screen and mid-game alike. Mid-game, staff who are running to or fixing trouble stay on the bench but are dimmed (with a progress bar while fixing) and cannot be dragged; posted and moving staff stay bright and draggable.

**VERDICT: PASS**

## Clutch level-ups (2026-11-26)

Branch `clutch-level-ups`. XP banks during a game; the only mid-game growth is the clutch level-up; the final card previews banked growth.

**Unit tests:** 105/105 pass (`npm test`). Typecheck clean. Build OK.

**Balance** (`node scripts/balance.ts`, seeds 1–8):

```
preset      strategy    reloc/8  meanMood  meanProbs  specialty/8  clutch/8
rookies     nearest           0      89.8       39.0            5         0
rookies     specialist        0      56.6       27.4            7         0
rookies     lazy              8       0.0        3.0            0         0
deepBench   nearest           0      77.9       50.5            8         0
deepBench   specialist        0      34.1       28.3            8         1
deepBench   lazy              8       0.0        3.0            0         0
shinyPipes  nearest           0      87.3       21.6            0         0
shinyPipes  specialist        0      59.9       16.9            5         0
shinyPipes  lazy              8       0.0        3.3            0         0
PASS 1 lazy relocates on every preset and seed before Q4
PASS 2 rookies: nearest and specialist each finish without relocating on >=6/8
PASS 3 some preset: strategies differ in mean mood by >=8
PASS 4 shinyPipes/nearest averages >=6 problems per game
PASS 5 rookies/nearest: a generalist banks a specialty on >=3/8 seeds
PASS 6 clutch fires in <=1/3 of nearest+specialist games, only in games that dipped under 25
```

One clutch in 48 nearest/specialist bot games (deepBench/specialist, the only crew whose bots sink under 25 at times).

**Play checks** (`node scripts/play.mjs --shots`): 11/11 PASS, no page errors.

- PASS (h) the final whistle drops a held drag :: ffwd to 140.0s q4; held=true (checked at 152.6s q4); at final: drag=false; cutaway=0; commands after lifting=0; Pickles posted W101 -> posted W101
- PASS (j) a clutch level-up plays out :: Big Sal Lv3 -> Lv4; slow-mo at fire=1.2; banner on screen=CLUTCH!; back to normal speed=true; pageerrors=0
- PASS (k) final card fits a 6-person crew at 375x667 :: chips=6 (min h 35px), SAME GAME bottom=648 of 667

(h) now fast-forwards to 140 s instead of 155 s: on this machine the 166 s whistle fired before the drag armed, and `main` failed the same way (a timing flake in the test, not the game).

**Screenshots read:** clutch.png (CLUTCH! / BIG SAL HITS LEVEL 4, Sal at 4 pips, burst and crowd pop), final-crew-667.png (6 chips fit 375×667 with every badge state and the hero star), final-deepBench-667.png and final-shinyPipes-667.png (natural bot games), t10-final-buttons.png (812 tall).

**Warnings:**
- After one busy game nearly every deepBench staffer reads LEVEL UP + SPECIALTY: XP is still earned at the old mid-game pace. Raising XP costs is Phase 2 tuning (design doc: not in this change).
- Slow-mo, sound and feel on a real phone are unverified.

**Final review fix:** a fresh reviewer found the final card pushed its buttons off phone-browser-height screens (SAME GAME bottom at 645 on a 548-tall viewport). Fixed with `src/ui/finalLayout.ts`: the card drops its stat lines, then the crew chips, before the buttons can leave the screen. Play check (k) now measures 667/600/548/530 (6 chips at 667–548, buttons on screen at all four); 11/11 PASS; unit tests 112/112.

## Mini-season (2026-11-29)

Branch `mini-season`. A three-game season: season intro, game reports, a break screen with three work-order slots, a wrap-up and RUN IT BACK. Browser: headless Chrome (SwiftShader) at 375×812 @2x, touch input from Puppeteer's touchscreen. Season screens were also read at 375×548.

**Gates:** `npm test` 170/170 pass; `npm run typecheck` clean; `node scripts/balance.ts` six PASS lines (the single-game rows moved slightly from the clutch section above: deepBench/specialist mood 33.4 with 2/8 clutch, shinyPipes/nearest 1/8 specialties; every gate still passes); `node scripts/season.ts` S1–S5 and S7–S9 PASS; `npm run build` OK; `node scripts/play.mjs --shots` **14/14 PASS**, no page errors.

### Tuned numbers

`LEVEL_XP [0, 10, 30, 60, 110]`, `SPECIALTY_XP 6`, `SECOND_SPECIALTY {level 4, xp 20}`, `TRAIN_XP 4`, `WAGE [600, 900, 1350, 1950, 2700]` per game, `WEAR_RULE.served 45`. Costs are the spec's prices ×4: generalist hire $2,400, specialist hire $10,000 (Lv2) / $16,000 (Lv3), train $3,200, patch $2,000 (worn) / $3,600 (failing), upgrade $16,000 (to Lv2) / $32,000 (to Lv3). Three order slots, bench cap 6. Game 1 revenue about $29.8k, wages $3.1k (10.6%).

### Season table (`node scripts/season.ts`, seeds 1–8, rookies crew)

```
strategy  mood g1/g2/g3        reloc/8  levels  specs  bank g1/g2/g3
none       83.9  89.3  90.4        0     8.4    4.3   31.6k  60.4k  88.6k
patch      83.9  94.3  96.0        0     6.4    3.8   31.6k  51.7k  71.1k
hire       83.9  97.0  97.5        0     6.8    2.8   31.6k  38.7k  44.8k
upgrade    83.9  93.6  96.1        0     7.0    3.8   31.6k  38.5k  44.0k
spender    83.9  95.4  95.8        0     6.6    3.3   31.6k  31.3k  29.5k
game 1: revenue 29.8k, wages 3.1k (10.6%), xp/staffer median 9.5, banked levels [24,8,0,0,0], stands worn [5,7,5,3,5,5,3,7]
```

| Gate | Result | Value |
|---|---|---|
| S1 median staffer banks at most 1 level after game 1 | PASS | 0 |
| S2 a generalist specializes during the season in >=6/8 | PASS | 8/8 |
| S3 at most half the generalists have a specialty after game 1 in >=6/8 | PASS | 7/8 |
| S4 money binds after game 1 in >=6/8 | PASS | 8/8 |
| S5 investing pays (patch and upgrade end mood > none) | PASS | 96.0, 96.1 vs 90.4 |
| S7 a maxed stadium at game-3 pressure gets >=50% of rookies' game-1 problems | PASS | 27 vs 40.5 |
| S8 median stands dropping a step after game 1 is 2–5 | PASS | 5 |
| S9 growth stays visible (busiest gains 1–3 levels, median >=1) | PASS | busiest 2–3, median 2 |
| S6 pressure effect | INFO | game-3 pressure 93.5 vs game-1 pressure 89.8 mean end mood |

**S6 is an INFO line, not a gate, by design.** Each fix pays mood, so extra trouble gives a fast crew more fixes and mood goes up, not down. Game-day difficulty under pressure is parked for the human playtest.

### Play checks (`node scripts/play.mjs --shots`, build served by `vite preview` on 4173)

- PASS (a) preset + post + PLAY BALL
- PASS (c) drop on a post moves
- PASS (d) release over the bench
- PASS (b) drop on trouble assigns
- PASS (e) target vanishes mid-drag
- PASS (f) a second touch mid-drag is ignored
- PASS (g) landscape: release cancels, tap ignored
- PASS (h) the final whistle drops a held drag
- PASS (i) SAME GAME, NEW CREW / NEXT GAME DAY
- PASS (j) a clutch level-up plays out
- PASS (k) final card keeps both buttons on short phones (667/600/548/530)
- PASS (l) a full season by taps: intro, three reports (2, 2 and 3 stars; wages $3,150 each; bank matches the season each game), two breaks, KICK OFF, wrap-up with three game rows, RUN IT BACK to a clean season (new seed, game 0, $5,000, mood 62, fresh crew). Every season screen fits at 375×812 and 375×548.
- PASS (l) a season that relocates in game 1: the vans, a RELOCATED report, no break, a one-game wrap-up, RUN IT BACK starts clean.
- PASS (m) the break screen: 3 slots, 12 stand targets (>=44 px), bank at −$500 greys every stand, hire card and upgrade with NO CASH and a tap orders nothing, patch ($3,600), hire double-tapped 250 ms apart gives one order, train gives SITS OUT, a 4th order is refused (everything greys FULL), cancelling a slot refunds, KICK OFF double-tapped 80 ms apart acts once; Dee sits out game 2; the finished game's trouble effects are gone at the break.

### Blocking checks (by hand again; no verifier agent), 375×812, intro → posting → play → report → break → posting → … → wrap-up

Script: `/tmp/verify/season-check.mjs` (not committed), seed 5, `speed=2`. Game 1 was played in real time by touch (28 trouble assignments by drag, the round ended on its own at the whistle); games 2 and 3 were fast-forwarded to the whistle and their reports, break and wrap-up tapped through.

| # | Check | Result | Evidence |
|---|---|---|---|
| a | Art matches the direction | **PASS** | Intro, mid-play, report, break and wrap-up screenshots keep the cel look: ink outlines, hard offset shadows, cut-corner panels, two-step shading. Orange `#ff7a1a` appears only on the trouble toast and trouble tags. |
| c | No web-app chrome | **PASS** | `document.body` holds only `CANVAS#gl`, `CANVAS#hud`, `DIV#safe` on every screen; zero button/input/p/h/li elements. All season UI is canvas. |
| e | Fits the phone viewport | **PASS** | `scrollHeight === innerHeight` (812) and `scrollWidth === innerWidth` (375) on all 12 screens probed (intro, posting 1, play, report 1, break 1, posting 2, report 2, break 2, report 3, wrap-up). Smallest tap target on the break screen 44.5 px; buttons 58 px. 375×548 covered by play checks (l), (m). |
| h | One full round via real touch | **PASS** | Game 1 by touch: 28 drag assignments, report reached, `pageerrors: []`. |

### Timed break (scripted, same rects as check (m))

Break open → patch a failing stand (1 tap) → HIRE (1) → cheapest candidate (1) → CLOSE (1) → Dee's token (1) → TRAIN (1) → SERVICE (1) → KICK OFF (1) → posting. Orders at kickoff: `[patch, hire, train]`.

**8 taps, 10.1 s wall time**, about 1.8 s of which is the script's own settle waits; the rest is SwiftShader frame time. There were no dead ends: every step's target was on screen and tappable, and the game-2 posting screen came up. A human reading the board would add thinking time; the design target is under a minute and nothing in the path suggests it will take longer. Whether it feels under a minute is for the human playtest.

### Screenshots read

`/tmp/shots/v-s-intro.png` (SEASON #5 tab, four starter cards with levels and quirks, START SEASON, how-to panel), `v-s-play-mid.png` (Q2, scorebug, mood, money, orange geyser toast and two trouble tags, STAFF bench with Big Sal RUNNING), `v-s-report1.png` (GAME 1 FINAL, 24-17, two stars, revenue $28,780, wages −$3,150, bank $30,630, four story lines, TO THE BREAK), `v-s-break1-3orders.png` (three filled slots PATCH 101 $3,600, HIRE BIG BEV $2,400, TRAIN DEE $3,200 each with an X, Dee's card open with TRAINING check, Dee marked SITS OUT, HIRE / UPGRADES / KICK OFF at the bottom), `v-s-wrapup.png` (three game rows with stars, five crew cards with stories, RUN IT BACK). From play.mjs: `season-*` and `break-*` at 812 and 548, `final-crew-*`, `clutch.png`, `t10-drag.png`. Names there agree with the checks above.

### Warnings

- **Real-device fps and sound are not verified** (SwiftShader, no audio headless), as in the earlier sections.
- **`speed=6` still relocates games played by an idle crew in headless**; (l) and (m) use ffwd with mood pinned, so they prove the flow, not game-day difficulty.
- **Game-day difficulty under season pressure is unplaytested** (S6 is INFO). A 93.5 vs 89.8 mean mood means bot crews cope with the pressure; a human may find games 2 and 3 easy or hard.
- **The timed break is script speed**, not human speed. The question "did each break take under a minute" goes to the playtest.
- The only console errors are 404s for the favicon from the local preview server.
- Big Bev (the hire in the timed run) reads as the same quirk text as Lil Ricky on the wrap-up ("NARRATES EVERY REPAIR AT STADIUM VOLUME"): a cosmetic duplicate from random quirk assignment, not a bug.

**VERDICT: PASS**

## Eight-game season (2026-11-30)

Branch `eight-game-season`: eight home games, pressure rising by game (trouble ×1.35, crowds ×1.28 at game 8), "fans expect more" fix rewards, levels retuned, `GAME n OF 8` screens and a 2×4 wrap-up star grid.

**Gates:** `npm test` 180/180 pass; `npm run typecheck` clean; `node scripts/balance.ts` six PASS lines; `node scripts/season.ts` S1–S9 all PASS (S6 is a gate again); `npm run build` OK; `node scripts/play.mjs --shots` **15/15 PASS**, no page errors.

### Tuned numbers

`LEVEL_XP [0, 30, 90, 190, 340]` (was `[0, 10, 30, 60, 110]` for the three-game season). Other constants unchanged from the mini-season.

### Season table (`node scripts/season.ts`, seeds 1–8, rookies crew)

```
strategy  mood g1/g2/g3        reloc/8  ended  levels  specs  bank g1/g2/g3
none       83.9  88.0  79.4        0    8.0     9.5    5.5   31.6k  59.3k  87.3k
patch      83.9  96.0  93.4        0    8.0     6.0    4.0   31.6k  50.7k  69.5k
hire       83.9  96.9  94.6        0    8.0     6.0    4.9   31.6k  38.3k  43.1k
upgrade    83.9  92.3  88.9        0    8.0     6.3    4.1   31.6k  36.7k  42.1k
spender    83.9  94.9  92.9        0    8.0     6.0    5.1   31.6k  31.6k  30.7k
game 1: revenue 29.8k, wages 3.1k (10.6%), xp/staffer median 9.5, banked levels [32,0,0,0,0], relocated {none 0, patch 0, hire 0, upgrade 0, spender 0}, stands worn [5,7,5,3,5,5,3,7]
```

All 40 seasons played all eight games (reloc 0, ended 8.0).

| Gate | Result | Value |
|---|---|---|
| S1 median staffer banks at most 1 level after game 1 | PASS | 0 |
| S2 a generalist specializes during the season in >=6/8 | PASS | 8/8 |
| S3 at most half the generalists have a specialty after game 1 in >=6/8 | PASS | 7/8 |
| S4 money binds after game 1 in >=6/8 | PASS | 8/8 |
| S5 investing pays (patch and upgrade last-game mood > none) | PASS | 78.5, 79.6 vs 76.0 |
| S6 pressure bites: game-8 pressure and rewards end >=3 mood lower than game 1 | **PASS** | **71.1 (game 8) vs 89.8 (game 1)**, 18.7 lower |
| S7 maxed stadium at game-8 pressure gets >=50% of rookies' game-1 problems | PASS | 24 vs 40.5 |
| S8 median stands dropping a step after game 1 is 2–5 | PASS | 5 |
| S9 busiest staffer below Lv5 at every break before game 6 AND Lv5 by game 8 in >=4/8; median gains >=2 | PASS | Lv5 before game 6 in 0/8, by game 8 in 8/8, median gains 2 |

Busiest staffer per `none` season (seed: start Lv → final Lv, game Lv5 was hit): 1: 3→5, game 6 | 2: 3→5, game 7 | 3: 3→5, game 6 | 4: 3→5, game 7 | 5: 3→5, game 6 | 6: 3→5, game 6 | 7: 3→5, game 6 | 8: 3→5, game 7. Lv5 lands in games 6–7, never before game 6.

### Play checks (`node scripts/play.mjs --shots`, build served by `vite preview` on 4173)

- PASS (a) preset + post + PLAY BALL
- PASS (c) drop on a post moves
- PASS (d) release over the bench
- PASS (b) drop on trouble assigns
- PASS (e) target vanishes mid-drag
- PASS (f) a second touch mid-drag is ignored
- PASS (g) landscape: release cancels, tap ignored
- PASS (h) the final whistle drops a held drag
- PASS (i) SAME GAME, NEW CREW / NEXT GAME DAY
- PASS (j) a clutch level-up plays out
- PASS (k) final card keeps both buttons on short phones (667/600/548/530)
- PASS (l) a full eight-game season by taps: intro SEASON #5; postings read `GAME 1 OF 8` and `GAME 2 OF 8` with no FANS EXPECT MORE line, `GAME 3 OF 8` to `GAME 5 OF 8` with `FANS EXPECT MORE: FIXES +2`, `GAME 6 OF 8` to `GAME 8 OF 8` with `FANS EXPECT MORE: FIXES +1`; eight reports with wages $3,150 and the bank matching the season each game (to $216,550); seven breaks, TO THE BREAK and SEASON WRAP-UP double-taps act once; game 8 report goes straight to the wrap-up (no break, no game 9); wrap-up has 8 grid cells; RUN IT BACK gives a new seed, game 0, $5,000, mood 62, fresh crew. Every screen fits at 375×812 and 375×548.
- PASS (l) a season that relocates in game 2 ends at the wrap-up: vans, RELOCATED report, no break, 2-cell grid `[G1, RELOCATED]`, RUN IT BACK starts clean (results 0).
- PASS (n) a long rich season: report and wrap-up keep their buttons on screen at 375×548 (report button y 450–508; wrap-up 8 cells, 3 of 6 crew rows kept, button y 430–488); 375×812 shows all 8 cells and 6 crew rows.
- PASS (m) the break screen: 3 slots, 12 stand targets (>=44 px), NO CASH greying, double-tap guards, FULL on a 4th order, refunds, trouble effects gone at the break.

### Blocking checks (by hand; no verifier agent), 375×812, eight-game season

Script: `/tmp/verify/s8.mjs` (adapted from `season-check.mjs`, not committed), seed 5, `speed=2`. Game 1 was played in real time by touch (34 trouble assignments by drag, the round ended on its own at the whistle); games 2–8 were fast-forwarded to the whistle and every posting, report and break was tapped through to the wrap-up. 27 screens probed.

| # | Check | Result | Evidence |
|---|---|---|---|
| a | Art matches the direction | **PASS** | Intro, postings, mid-play, reports, breaks and the 2×4 wrap-up keep the cel look: ink outlines, hard offset shadows, cut-corner panels. Orange appears only on trouble (toast and tags in the mid-play shot). The FANS EXPECT MORE line is a cream cut-corner chip with dark text, not orange. |
| c | No web-app chrome | **PASS** | `document.body` holds only `CANVAS#gl`, `CANVAS#hud`, `DIV#safe` on every screen; zero button/input/p/h/li elements. |
| e | Fits the phone viewport | **PASS** | `scrollHeight === innerHeight` (812) and `scrollWidth === innerWidth` (375) on all 27 screens (intro, postings 1–8, play, reports 1–8, breaks 1–7, wrap-up). Smallest tap target on the break screen 44.5 px; buttons 58 px. 375×548 covered by play checks (l), (m), (n). |
| h | One full round via real touch | **PASS** | Game 1 by touch: 34 drag assignments, report reached, `pageerrors: []`. |

### Re-shot game-3 posting from a real season

`/tmp/shots/posting-game3.png` replaced (the old file was a stale ad hoc shot, `GAME 1 OF 8` with `+2`, made via a debug poke). The new shot comes from the run above: game 1 played by touch, game 2 fast-forwarded, both reports and breaks tapped through, no poking of `season.game`. It reads **`GAME 3 OF 8`** and **`FANS EXPECT MORE: FIXES +2`**. Also shot from the same season: games 1 and 2 (header only, no such line) and game 6 (`GAME 6 OF 8`, `FANS EXPECT MORE: FIXES +1`).

### Screenshots read

`/tmp/shots/posting-game3.png` (GAME 3 OF 8, cream chip FANS EXPECT MORE: FIXES +2 under DRAG STAFF ONTO A RING, rings and crew bench intact), `v-posting-game1.png` and `v-posting-game2.png` (GAME 1 OF 8 / GAME 2 OF 8, no chip), `v-posting-game6.png` (GAME 6 OF 8, FIXES +1), `v-s-play-mid.png` (Q2, orange gull toast and +3 MOOD at game 1, bench), `v-s-break7.png` (BREAK · GAME 8 OF 8 NEXT, $181,610, three empty slots, failing stands, HIRE / UPGRADES / KICK OFF), `v-s-report8.png` (GAME 8 FINAL, 10–16, two stars, bank $206,910, SEASON WRAP-UP button), `v-s-wrapup8.png` (2×4 grid G1–G8 with stars, four crew cards, RUN IT BACK, all on screen).

### Warnings

- **Real-device fps and sound are not verified** (SwiftShader, no audio headless).
- **Bot S6 is a model, not a person**: game 8 ends 18.7 mood lower than game 1 for the `none` bot crew, so pressure bites, but whether games 6–8 feel harder to a human is for the playtest.
- **Fast-forwarded games 2–8 pin mood at 70** in the headless runs (checks (l), (m), (n) and `s8.mjs`), so they prove flow and layout, not difficulty.
- **The season table prints mood for games 1–3 only**; game-8 mood is visible only through S6 and S5.
- The `FANS EXPECT MORE` chip was read at 375×812 only; its fit at 375×548 is not covered by a posting-specific check (the posting screen does not scroll; (a)/(i) run at 812).
- The only console errors are two 404s (favicon) from the local preview server.

**VERDICT: PASS** (with the warnings above)
