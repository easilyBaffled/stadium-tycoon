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
