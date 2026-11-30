# Eight-Game Season Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stretch the season to eight home games with a rising pressure curve and "fans expect more" fix rewards, so later games are measurably harder, retuned so growth lasts the whole season.

**Architecture:** `SEASON` (src/sim/season.ts) grows to eight games and carries a per-game pressure and fix-reward table; the `Sim` takes the fix reward as an option (default = today's values, so game 1 and presets mode are unchanged). The season balance script runs eight games and makes the pressure check a gate again; level costs are retuned against it. The HUD gets the eight-game copy, a posting-screen line for the reward, and a 2×4 star grid on the wrap-up.

**Tech Stack:** TypeScript, plain Three.js 0.181, canvas 2D HUD, Vite, `node --test` (Node 22 type stripping), puppeteer-core headless checks.

**Spec:** Claude Doc "Stadium Tycoon: Deeper Game Day (Design)" (`b41006a9-4044-4a02-b2cd-6a848d1dfd85`, rev 14, https://claude.ai/artifact/PEdCMsKqnZFwbZMXw9MuQY), section **8-game season** (and, for context, **Between games**, **The mini-season**).

## Global Constraints

- Eight home games. Fan mood is the life bar; mood carry unchanged (`next = mood < 60 ? min(60, mood + 12) : mood`); relocation ends the run.
- Pressure in game n (1-based): trouble ×(1 + 0.05·(n−1)), crowds ×(1 + 0.04·(n−1)) — game 8 is trouble ×1.35, crowds ×1.28.
- Fans expect more — mood a fix pays, by game: small fix +3 in games 1–2, +2 in 3–5, +1 in 6–8; big fix +3 in 1–5, +2 in 6–8; line served +2 in 1–5, +1 in 6–8. Quirk mood bonuses (e.g. Fan Favorite) still add on top.
- From game 3 the posting screen says `FANS EXPECT MORE: FIXES +<small-fix value>` (e.g. `FANS EXPECT MORE: FIXES +2`); games 1–2 show nothing new.
- Game 1 plays exactly as today: trouble ×1, crowd ×1, rewards small +3 / big +3 / line +2. `?mode=presets` single games are unchanged.
- Screens say `GAME n OF 8`; the intro pitch reads `EIGHT HOME GAMES. KEEP THE FANS.`; the wrap-up shows the games played as a compact 2×4 star grid (a relocated game's cell says `RELOCATED`).
- Retune targets: the busiest staffer reaches Lv5 near season's end, not by game 4; the median staffer gains at least 2 levels.
- No other game-day difficulty constant changes (BASE_RATE, escalation, drains, `gain()`'s diminishing factor, fix speeds).
- UI: everything drawn in the canvas in the cel style (STYLE-BIBLE.markdown); tap targets ≥ 44 px; fits 375×812; season screens keep their buttons on screen at 375×548; trouble orange `#ff7a1a` reserved for trouble.
- All randomness seeded; `npm test` = `node --test "src/**/*.test.ts"`, `.ts` imports, `npm run typecheck` clean; Markdown files use `.markdown`.
- Commit messages end with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01Q6t6CRa9REgBsRtPqoiP1H
  ```

## Review Focus

1. A relocation late in the season (game 2+): the wrap-up grid shows only the games played, the last cell `RELOCATED`; RUN IT BACK starts clean. (Task 3 play check.)
2. A long, rich season: eight games, a six-person crew with long stories and a six-digit bank (e.g. `$214,550`) — the report, break money and wrap-up stay readable and keep their buttons on screen at 375×548. (Task 3 play check + screenshots.)
3. The posting line never disagrees with the reward the sim actually pays that game. (Task 1 unit test ties both to the same table; Task 3 play check reads the line.)
4. The season ends after exactly game 8: no ninth game, no break after game 8. (Task 1 test.)
5. Late-season relocation in balance runs: season checks must count seasons that relocated before game 8 instead of reading missing games as zero. (Task 2.)

---

### Task 1: Eight games, the pressure curve and fans expect more

**Files:**
- Modify: `src/sim/season.ts`, `src/sim/sim.ts`
- Test: `src/sim/season.test.ts`, `src/sim/sim.test.ts`

**Interfaces:**
- Produces (in `sim.ts`): `export interface FixMood { small: number; big: number; line: number }`, `export const DEFAULT_FIX_MOOD: FixMood = { small: 3, big: 3, line: 2 }`, `export function fixMoodFor(kind: ProblemKind, size: Size, fm: FixMood): number` (line → `fm.line`, big → `fm.big`, else `fm.small`); Sim option `fixMood?: FixMood` (default `DEFAULT_FIX_MOOD`), used where `resolve` pays mood today (`(p.kind === 'line' ? 2 : 3) + moodBonus(...)` becomes `fixMoodFor(p.kind, p.size, this.fixMood) + moodBonus(...)`).
- Produces (in `season.ts`): `SEASON.games = 8`; `SEASON.pressure` = 8 entries `{ trouble: 1 + 0.05·g, crowd: 1 + 0.04·g }` (g = 0..7); `SEASON.fixMood: FixMood[]` = 8 entries per the Global Constraints table; `gameSim` passes `fixMood: SEASON.fixMood[s.game]`.

- [ ] **Step 1: Write the failing tests.**
  - `season.test.ts` `each game gets its pressure` → for g = 0 and 7: pressure 1 / 1.35 and crowd 1 / 1.28 (±1e-9), and `gameSim` passes them through.
  - `season.test.ts` new `fans expect more: the reward table` → `SEASON.fixMood.map(f => f.small)` equals `[3,3,2,2,2,1,1,1]`, `.big` equals `[3,3,3,3,3,2,2,2]`, `.line` equals `[2,2,2,2,2,1,1,1]`; `SEASON.fixMood[0]` deep-equals `DEFAULT_FIX_MOOD`; `SEASON.pressure[0]` deep-equals `{ trouble: 1, crowd: 1 }`.
  - `season.test.ts` `three games and done` → renamed `eight games and done`: eight play-outs → `s.over`, `results.length === 8`, `gameSim(s)` throws; after seven, `s.over` is false.
  - `sim.test.ts` new `fixMoodFor picks small, big or line` → `{small:3,big:2,line:1}`: geyser small → 3, geyser big → 2, line (big) → 1.
  - `sim.test.ts` new `a fix pays the sim's fixMood` → two sims, seed 1, `pressure: 0`, identical except `fixMood` `DEFAULT_FIX_MOOD` vs `{ small: 1, big: 1, line: 1 }`; mood held at 50 until Dee is working a small geyser, then released; after the fix, `moodA − moodB` equals 2 (±1e-9).
  - `sim.test.ts` new `game 1 is unchanged by default` → `new Sim(1, {}).fixMood` deep-equals `DEFAULT_FIX_MOOD`.

- [ ] **Step 2: Run to verify they fail**

Run: `npm test`
Expected: FAIL — `fixMoodFor`/`DEFAULT_FIX_MOOD` not exported, pressure/fixMood tables wrong length.

- [ ] **Step 3: Implement the interfaces above.**

- [ ] **Step 4: Verify**

Run: `npm test && npm run typecheck && node scripts/balance.ts`
Expected: all pass; balance 6/6 PASS with an unchanged table (presets don't pass `fixMood`). `node scripts/season.ts` may now fail its checks — Task 2 owns that.

- [ ] **Step 5: Commit**

```bash
git add src/sim/season.ts src/sim/sim.ts src/sim/season.test.ts src/sim/sim.test.ts
git commit -m "feat(sim): an eight-game season with rising pressure and fans who expect more"
```

---

### Task 2: Eight-game balance and the level retune

**Files:**
- Modify: `scripts/season.ts`, `src/sim/staff.ts` (`LEVEL_XP`, `SECOND_SPECIALTY` only)
- Test: `scripts/season.ts`, `scripts/balance.ts`, the existing suites

**Interfaces:**
- Consumes: Task 1's `SEASON.games`, `SEASON.pressure`, `SEASON.fixMood`.

- [ ] **Step 1: Update the season script for eight games** (all gates over `GAMES = SEASON.games`):
  - S5 → `S5 investing pays: mean end mood of the last game played for patch and for upgrade > none` (a season that relocated counts its relocation game's end mood).
  - S6 becomes a gate again → `S6 pressure bites: same crew and seed, game-8 pressure and rewards end at least 3 mood lower than game 1 (seeds 1–8)`; the measurement passes `pressure`, `crowd` and `fixMood` for game 1 (index 0) and game 8 (index 7).
  - S7 → measured at the last game's pressure and crowd.
  - S9 → `S9 growth lasts the season: with none and nearest, the busiest staffer is below Lv5 at every break before game 6 and gains >=2 levels; the median staffer gains >=2 levels` (busiest = most xp earned among season-start staffers; seasons that relocate are measured up to their end).
  - Add a column for the game each season ended (8 or the relocation game), and report how many seasons relocated per strategy.

Run: `node scripts/season.ts`
Expected: S9 FAIL with today's `LEVEL_XP` (busy staff hit Lv5 by about game 4); S6 PASS or FAIL as measured.

- [ ] **Step 2: Retune** `LEVEL_XP` (start from `[0, 20, 60, 120, 220]`) and, only if a check forces it, `SECOND_SPECIALTY.xp`, until S1–S9 all PASS. No other constant moves. If S6 fails with the spec's reward table and pressure curve, stop and report it (DONE_WITH_CONCERNS) with the measured numbers rather than changing difficulty constants.

- [ ] **Step 3: Verify**

Run: `npm test && npm run typecheck && node scripts/balance.ts && node scripts/season.ts`
Expected: all tests pass, balance 6/6, season S1–S9 PASS (exit 0). Record the final `LEVEL_XP` and the season table in the commit message.

- [ ] **Step 4: Commit**

```bash
git add scripts/season.ts src/sim/staff.ts
git commit -m "feat(balance): eight-game season checks, pressure gate back, levels retuned"
```

---

### Task 3: Eight-game screens

**Files:**
- Modify: `src/ui/hud.ts`, `src/main.ts` (only if the posting line needs season data passed in), `scripts/play.mjs`
- Test: `scripts/play.mjs` checks (l) and (m); `src/ui/cardLayout.test.ts` if the grid changes its inputs

**Interfaces:**
- Consumes: `SEASON.games`, `SEASON.fixMood`, `DEFAULT_FIX_MOOD` (Task 1).

- [ ] **Step 1: Write the failing play-check changes.**
  - (l): every `OF 3` becomes `OF ${8}` (read from the season, not hard-coded); the full pass plays all eight games (fast-forwarded as today); at each posting, game 1–2 must **not** say `FANS EXPECT MORE`, and games 3–8 must say `FANS EXPECT MORE: FIXES +<SEASON.fixMood[g].small>` (read via `__game`); the intro says `EIGHT HOME GAMES. KEEP THE FANS.`; the wrap-up has 8 grid cells.
  - (l) relocation pass: relocate in **game 2** (pin mood 0 after game 1 is played) → the wrap-up grid has 2 cells, the second `RELOCATED`; RUN IT BACK starts clean (game 0, $5,000, mood 62, the starting four, a new seed) (Review Focus 1).
  - (m): `GAME 2 OF 3 NEXT` → `GAME 2 OF 8 NEXT`.
  - New (n), its own page at 375×548: a long rich season built through `__game` (eight results with mixed stars, a six-person crew with long stories, `money = 214550`), shown on the report and on the wrap-up → both buttons on screen, every grid cell and crew row inside the card, nothing clipped (Review Focus 2); `--shots` saves `wrapup-8-548.png` and `report-rich-548.png`.

- [ ] **Step 2: Run to verify they fail**

Run: `npm run build && node scripts/play.mjs`
Expected: (l) and (n) FAIL (three-game copy, no posting line, row list instead of grid); others PASS.

- [ ] **Step 3: Implement**
  - Intro pitch `EIGHT HOME GAMES. KEEP THE FANS.`
  - Posting screen in season mode, games 3–8: one line `FANS EXPECT MORE: FIXES +n` (n = that game's `SEASON.fixMood[g].small`), placed with the existing `GAME n OF 8` title, in the card style; nothing for games 1–2 or presets mode.
  - Wrap-up: replace the per-game rows with a 2×4 grid (two columns, up to four rows), each cell `G<n>` plus three small stars, or `RELOCATED`; only games played get cells; keep `hud.gameRows` as the cell rects for the checks. The crew rows below and the cardLayout fitting stay.

- [ ] **Step 4: Verify**

Run: `npm test && npm run typecheck && npm run build && node scripts/play.mjs --shots`
Expected: every check PASS. Read `wrapup-8-548.png`, `report-rich-548.png`, a game-3 posting screenshot and an 812 wrap-up: cel style, nothing clipped, buttons on screen.

- [ ] **Step 5: Commit**

```bash
git add src/ui/hud.ts src/main.ts scripts/play.mjs src/ui/cardLayout.test.ts
git commit -m "feat(ui): eight-game season screens: fans-expect-more line and a 2x4 star grid"
```

---

### Task 4: Verify, review and publish

**Files:**
- Modify: `VERIFY-REPORT.markdown`

- [ ] **Step 1: Full verification**

Run: `npm test && npm run typecheck && node scripts/balance.ts && node scripts/season.ts && npm run build && node scripts/play.mjs --shots`
Expected: all pass; then the game-design skill's four blocking checks at 375×812 across an eight-game season, as the mini-season section of VERIFY-REPORT ran them.

- [ ] **Step 2: Update `VERIFY-REPORT.markdown`** with an "Eight-game season" section: the season table, the S6 numbers (now a gate), the tuned `LEVEL_XP`, the play checks, screenshots read, warnings.

- [ ] **Step 3: Commit**

```bash
git add VERIFY-REPORT.markdown
git commit -m "chore: verify the eight-game season"
```

- [ ] **Step 4: Final whole-branch review** (fresh reviewer, most capable model), one fix wave.

- [ ] **Step 5: Publish (controller).** `get_artifact` on `46fc9106-505a-407a-a082-91cc16a35a95` (public: pass `shared_live: "public"`, `artifact_title: "Stadium Tycoon"`), `list_files`, `publish_files` with every file in `dist/`, `mode: "replace"`.

- [ ] **Step 6: STOP.** Tell Danny the eight-game season is live; ask whether games 6–8 feel harder than 1–2 and whether the `FANS EXPECT MORE` line reads clearly. Do not start project 2 (constant saving) before he answers.
