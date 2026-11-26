# Verifier report: Stadium Tycoon, prototype 1 (final pass)

No `game-verifier` agent or `agents/game-verifier.md` ships with this copy of the skill, so I ran the four blocking checks myself, plus extras. The browser was headless Chrome (SwiftShader software WebGL) at 375×812 @2x, 390×844 @3x, 430×932 @1x and 812×375. Touch input came from Puppeteer's touchscreen.

Direction: `cel-shaded` + `low-poly` (a mix, the user's call). No `game-art/` shots folder was available. Style bible: `STYLE-BIBLE.markdown`.

## Blocking checks

| # | Check | Result | Evidence |
|---|---|---|---|
| a | Art matches the direction | **PASS** | Faceted untextured meshes, two-step toon ramp, rim light, ink inverted-hull outlines on structures, kiosks, staff, props and spectacles. No outlines on fans or particles, as the bible says. The palette matches the bible. Trouble orange appears only on beacons, tags, problem toasts and fire. |
| c | No web-app chrome | **PASS** | Everything is drawn in the canvas: an ink scorebug, cut-corner panels with hard offset shadows, squashing staff tokens. No DOM UI, cards, nav bar, pill buttons or system font. Fonts: Lilita One only. None of the banned fonts or tropes appear. |
| e | Fits the phone viewport | **PASS** | `scrollHeight === innerHeight` at every size. Safe areas come from `env()` through a probe element. Portrait only; landscape shows a styled rotate prompt and pauses the sim. Tap targets: staff tokens are 70×60, the mute button's hit area is 44×44, buttons are 58 px tall. |
| h | One full round is playable | **PASS** | The title tap starts the game. Eight real touch drags assigned staff (token, then cutaway, then drop on the tag); all succeeded. Bot runs reached FINAL (3 stars, 20–13) and the relocation ending (lazy play). The headless balance script covered 18 runs across 3 play styles. |

## Warnings and notes

- **Performance:** about 60–85 draw calls and about 74k triangles per frame, which is light for a phone GPU. SwiftShader runs at about 1 fps because it's a CPU rasterizer, so **real-device fps is not verified**. Check it on your phone.
- **Sound:** synthesized with Web Audio and unlocked on the first tap. It can't be heard in a headless run; no console errors.
- **Kenney models:** they keep their own color map, so their colors sit outside the 18-color cap. The bible allows this.
- The only console error is a favicon 404 from the local preview server.

**VERDICT: PASS**
