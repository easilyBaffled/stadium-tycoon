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
