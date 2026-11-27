# Clutch Level-Ups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff bank XP during a game instead of growing; the only mid-game growth is a rare, danger-scaled "clutch" level-up that saves you, and the final card previews who is ready to grow.

**Architecture:** `StaffMember` gets a stored applied level `lv`; XP keeps accruing per kind but only `cashIn()` (between games, and when seeding a crew) turns it into levels and specialties. A pure `clutch.ts` decides eligibility and odds; the sim rolls once when a staffer starts a big fix and fires the level-up at half progress. The renderer/HUD add the spectacle and the final-card growth preview.

**Tech Stack:** TypeScript, plain Three.js 0.181, canvas 2D HUD, Vite, `node --test` with Node 22 type stripping, puppeteer-core headless checks.

**Spec:** Claude Doc "Stadium Tycoon: Deeper Game Day (Design)", section **Clutch level-ups** (doc id `b41006a9-4044-4a02-b2cd-6a848d1dfd85`, rev 13, https://claude.ai/artifact/PEdCMsKqnZFwbZMXw9MuQY). Also changed in that doc: Staff → How they grow, new bullet "Levels and specialties land between games."

## Global Constraints

- During a game, levels and specialties never change except by the clutch; XP still accrues from the same sources (small fix +1, big fix +3, line shift +1 service). Quirks are unchanged: still earned and applied mid-game.
- Clutch is possible only when fan mood is **under 25**, the staffer is fixing a **big** problem (not a line), and his banked XP already covers his next level (`xpLevel > lv`, so never at Lv5).
- **One roll when the fix starts** (on arrival). Odds: `0` at mood ≥ 25; `0.15 + 0.35 × (25 − mood) / 20` below it, capped at `0.5` (so 15% just under 25, 50% at mood 5 or lower).
- On a hit it fires when that fix's progress reaches **0.5**; the rest of the fix runs at the new level's speed.
- **At most once per game. One level only, no specialty**, even with more banked.
- Clutch copy: banner `CLUTCH!` (big toast, gold) with sub-line `<NAME> HITS LEVEL <n>`. Plus a short slow-mo and a crowd eruption.
- Final card: each staffer shows a bar toward his next level and a `LEVEL UP READY` or `SPECIALTY READY` badge; the clutch hero gets a star. Relocated screen unchanged.
- No difficulty retune: `BASE_RATE`, `LEVEL_XP`, `FIX_MULT` and the other tuned constants stay as they are.
- All sim randomness goes through `this.r()` (deterministic per seed); test-only hooks are named `debug*`.
- `npm test` runs `node --test "src/**/*.test.ts"`; imports use `.ts` extensions; `npm run typecheck` must stay clean.
- Markdown files use the `.markdown` extension.
- Commit messages end with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01Q6t6CRa9REgBsRtPqoiP1H
  ```

## Review Focus

1. A clutch roll hits, then the problem vanishes before half progress: nothing fires, and that stale pending clutch must not block a later one. (Task 2 test.)
2. Two banked staffers start big fixes in the danger zone at the same time and both rolls would hit: exactly one clutch that game. (Task 2 test.)
3. Mood climbs back above 25 between the roll and half progress: the clutch still fires (the roll was earned). (Task 2 test.)
4. A Lv5 staffer with XP far past 30: never clutch-eligible, final card shows a full bar and no LEVEL UP badge. (Task 1 test for `levelReady`/`levelProgress`; Task 2 test for `canClutch`.)
5. The final whistle or a new game during the slow-mo: no slow state carries over; the final card and the next game run at normal speed. (Task 3 step + play check.)

---

### Task 1: Banked growth

**Files:**
- Modify: `src/sim/staff.ts`, `src/sim/sim.ts`, `src/main.ts` (delete the `specialty` and `levelup` cases), `scripts/balance.ts` (check 5)
- Test: `src/sim/staff.test.ts`, `src/sim/sim.test.ts`

**Interfaces:**
- Produces (in `staff.ts`):
  - `export type Level = 1 | 2 | 3 | 4 | 5`
  - `StaffMember.lv: Level` (applied level)
  - `level(m): Level` returns `m.lv`
  - `xpLevel(m): Level` — level the total XP has earned (the old `level` logic over `LEVEL_XP`)
  - `bankXp(m, kind: XpKind, amount: number): void` — adds XP only
  - `nextSpecialty(m, lv: Level = m.lv): XpKind | null` — kinds not yet held, by XP descending, ties in `XP_KINDS` order; with 0 specialties the first with ≥ `SPECIALTY_XP`; with 1 specialty and `lv >= SECOND_SPECIALTY.level` the first with ≥ `SECOND_SPECIALTY.xp`; else null
  - `cashIn(m): Growth[]` — raises `lv` to `xpLevel` (one `levelup` per level), then adds specialties while `nextSpecialty` returns one
  - `levelReady(m): boolean` = `xpLevel(m) > m.lv`
  - `specialtyReady(m): XpKind | null` = `nextSpecialty(m, xpLevel(m))`
  - `levelProgress(m): number` in 0..1 toward `lv + 1`, clamped to 1; 1 at Lv5
  - `awardXp` is removed. `makeStaff` banks the seed XP, then `cashIn`s it (drop the old replay-order code and comment).
- Produces (in `sim.ts`): the sim calls `bankXp` where it called `awardXp`; `growth()` and the `levelup` / `specialty` members of `SimEvent` are removed.

- [ ] **Step 1: Write the failing tests** in `src/sim/staff.test.ts` (replace the `specialty forms at exactly 6 xp` and `second specialty` tests; keep the rest; import `bankXp, cashIn, xpLevel, levelReady, specialtyReady, levelProgress` instead of `awardXp`):

```ts
test('XP banks: level and specialties stay put', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  bankXp(m, 'plumbing', 6);
  assert.equal(level(m), 1); assert.deepEqual(m.specialties, []);
  assert.equal(xpLevel(m), 2); assert.equal(levelReady(m), true); assert.equal(specialtyReady(m), 'plumbing');
});
test('cashIn applies banked levels, then the specialty', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  bankXp(m, 'plumbing', 6);
  assert.deepEqual(cashIn(m), [{ type: 'levelup', level: 2 }, { type: 'specialty', kind: 'plumbing' }]);
  assert.equal(level(m), 2); assert.deepEqual(m.specialties, ['plumbing']);
  assert.equal(levelReady(m), false); assert.equal(specialtyReady(m), null);
  assert.deepEqual(cashIn(m), []);
});
test('specialty is ready at exactly 6 xp', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  bankXp(m, 'plumbing', 5); assert.equal(specialtyReady(m), null);
  bankXp(m, 'plumbing', 1); assert.equal(specialtyReady(m), 'plumbing');
});
test('second specialty needs level 4 and 10 xp', () => {
  const m = makeStaff(0, { name: 'Bev', xp: { grills: 10, netting: 7 }, postId: 'STAFF' });
  assert.deepEqual(m.specialties, ['grills']); assert.equal(level(m), 3);
  bankXp(m, 'netting', 3);
  assert.deepEqual(m.specialties, ['grills']); assert.equal(specialtyReady(m), 'netting');
  assert.deepEqual(cashIn(m), [{ type: 'levelup', level: 4 }, { type: 'specialty', kind: 'netting' }]);
});
test('levelProgress fills toward the next level and caps at Lv5', () => {
  const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  bankXp(m, 'service', 2); assert.equal(levelProgress(m), 0.5);
  bankXp(m, 'service', 4); assert.equal(levelProgress(m), 1);
  const top = makeStaff(1, { name: 'Sal', xp: { plumbing: 40 }, postId: 'STAFF' });
  assert.equal(level(top), 5); assert.equal(levelProgress(top), 1); assert.equal(levelReady(top), false);
});
```

And in `src/sim/sim.test.ts`, replace `Dee resolving two big geysers emits one specialty event, plumbing` with the same setup and loop, asserting:

```ts
test('Dee resolving two big geysers banks 6 plumbing xp and grows nothing mid-game', () => {
  // ...same Sim(1, { pressure: 0 }), start, two big geysers at facility 3 assigned to staff 1...
  assert.ok(ev.every(e => !['levelup', 'specialty'].includes(e.type)));
  assert.equal(sim.staff[1].xp.plumbing, 6);
  assert.equal(level(sim.staff[1]), 1);
  assert.deepEqual(sim.staff[1].specialties, []);
  assert.equal(specialtyReady(sim.staff[1]), 'plumbing');
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npm test`
Expected: FAIL — `bankXp` / `cashIn` not exported.

- [ ] **Step 3: Implement the staff.ts interface above, switch sim.ts to `bankXp`, remove `growth()` and the two `SimEvent` members, delete the two cases in `main.ts`.** Presets must come out unchanged: Big Sal Lv3 plumber, Coach Bev Lv4 grills only, Tiny Lv2.

- [ ] **Step 4: Replace balance check 5** in `scripts/balance.ts`: record, at the end of each run, whether any staffer who started without a specialty has `specialtyReady(m) != null`; the check becomes `'5 rookies/nearest: a generalist banks a specialty on >=3/8 seeds'`. Keep the `specialty/8` column, now counting that.

- [ ] **Step 5: Verify**

Run: `npm test && npm run typecheck && node scripts/balance.ts`
Expected: all tests pass, typecheck clean, `PASS` on checks 1–5. If any of 1–4 fails, do not touch tuned constants; report the table as a concern.

- [ ] **Step 6: Commit**

```bash
git add src/sim/staff.ts src/sim/staff.test.ts src/sim/sim.ts src/sim/sim.test.ts src/main.ts scripts/balance.ts
git commit -m "feat(sim): staff bank xp during a game; cashIn turns it into levels and specialties"
```

---

### Task 2: The clutch roll

**Files:**
- Create: `src/sim/clutch.ts`, `src/sim/clutch.test.ts`
- Modify: `src/sim/sim.ts`, `scripts/balance.ts` (check 6)
- Test: `src/sim/sim.test.ts`

**Interfaces:**
- Consumes: `Level`, `levelReady`, `bankXp`, `level` from Task 1.
- Produces (in `clutch.ts`):
  - `export const CLUTCH = { mood: 25, floor: 5, low: 0.15, high: 0.5, at: 0.5 } as const`
  - `clutchOdds(mood: number): number` — the Global Constraints formula
  - `canClutch(m: StaffMember, size: Size, mood: number): boolean` — `size === 'big' && mood < CLUTCH.mood && levelReady(m)`
- Produces (in `sim.ts`):
  - `SimEvent` member `{ type: 'clutch'; staffId: number; level: Level }`
  - `clutchHero: number | null` (staff id once a clutch has fired this game, else null)
  - `debugClutchRoll?: number` (test-only: used instead of `this.r()` for the roll)
  - private pending `{ staffId, problemId } | null`; a pending clutch counts only while that staffer's `problemId` still equals its `problemId` (checked when read, so a vanished problem never blocks a later roll)
  - Roll in `arrive()` for non-line problems when `clutchHero == null`, no live pending, and `canClutch(s, p.size, this.mood)`; draw from `this.r()` only in that case. Hit = roll `< clutchOdds(mood)`.
  - Fire in `tickWork()` after progress is added and before the resolve check: matching pending and `p.progress >= CLUTCH.at` → `s.lv += 1`, `clutchHero = s.id`, clear pending, push the event. No specialty.

- [ ] **Step 1: Write the failing tests.** `src/sim/clutch.test.ts`:

```ts
test('clutchOdds: 0 at 25+, 15% just under, 32.5% at 15, 50% at 5 and below', () => {
  assert.equal(clutchOdds(25), 0); assert.equal(clutchOdds(62), 0);
  assert.ok(Math.abs(clutchOdds(24.999) - 0.15) < 1e-3);
  assert.ok(Math.abs(clutchOdds(15) - 0.325) < 1e-9);
  assert.equal(clutchOdds(5), 0.5); assert.equal(clutchOdds(0), 0.5);
});
test('canClutch needs big trouble, mood under 25 and banked xp', () => {
  const dee = makeStaff(0, { name: 'Dee', postId: 'STAFF' });
  assert.equal(canClutch(dee, 'big', 10), false);
  bankXp(dee, 'plumbing', 6);
  assert.equal(canClutch(dee, 'big', 10), true);
  assert.equal(canClutch(dee, 'small', 10), false);
  assert.equal(canClutch(dee, 'big', 25), false);
  assert.equal(canClutch(makeStaff(1, { name: 'Sal', xp: { plumbing: 40 }, postId: 'STAFF' }), 'big', 1), false);
});
```

In `src/sim/sim.test.ts` (all with `new Sim(1, { pressure: 0 })`, `start()`, staff 1 = Dee, big geysers at bath facilities; hold mood inside the `tickUntil` predicate; "banked" = `bankXp(sim.staff[1], 'plumbing', 6)`):
  - `clutch: banked Dee on a big geyser at mood 10 levels up halfway through` — `debugClutchRoll = 0`; exactly one `{ type: 'clutch', staffId: 1, level: 2 }`, before that problem's `fixed`; progress when `clutchHero` first becomes 1 is in `[0.5, 0.6)`; `level === 2`; specialties still `[]`; `sim.clutchHero === 1`.
  - `no clutch at mood 25` — mood held at 25, roll 0 → no clutch event, level 1.
  - `no clutch without banked xp` — fresh Dee, mood 10, roll 0 → none.
  - `no clutch on small trouble` — small geyser, mood 10, roll 0 → none.
  - `a missed roll means no clutch on that fix` — `debugClutchRoll = 0.99`, mood 5 → none.
  - `at most one clutch per game` — after the first clutch, `bankXp(dee, 'plumbing', 3)` (so `levelReady` again), second big geyser at mood 10, roll 0 → still exactly one clutch event in total.
  - `two banked staffers at once: one clutch` (Review Focus 2) — Dee and staff 3 both banked, two big geysers on two different bath facilities (find them via `FACILITY_KINDS`), both assigned, mood 10, roll 0, tick until both fixed → exactly one clutch event.
  - `a pending clutch dies with its problem` (Review Focus 1) — roll 0, mood 10; tick until Dee is `work`; `debugResolve` that problem; a second big geyser → the clutch fires on the second fix.
  - `mood recovering after the roll still fires` (Review Focus 3) — mood 10 until Dee is `work`, then mood 40 until fixed → one clutch.

- [ ] **Step 2: Run to verify they fail**

Run: `npm test`
Expected: FAIL — `./clutch.ts` not found.

- [ ] **Step 3: Implement `clutch.ts` and the sim changes above.**

- [ ] **Step 4: Add balance check 6** in `scripts/balance.ts`: per run record `clutch` (any clutch event) and `minMood`; print the clutch count per row; check `'6 clutch fires in <=1/3 of nearest+specialist games, only in games that dipped under 25'`.

- [ ] **Step 5: Verify**

Run: `npm test && npm run typecheck && node scripts/balance.ts`
Expected: all pass, `PASS` on checks 1–6.

- [ ] **Step 6: Commit**

```bash
git add src/sim/clutch.ts src/sim/clutch.test.ts src/sim/sim.ts src/sim/sim.test.ts scripts/balance.ts
git commit -m "feat(sim): rare clutch level-up when the crowd is about to walk"
```

---

### Task 3: Clutch on screen

**Files:**
- Modify: `src/main.ts`, `src/audio/audio.ts`, `scripts/play.mjs`

**Interfaces:**
- Consumes: the `clutch` event and `sim.clutchHero` from Task 2.
- Produces: `audio.clutch(): void`; `main.ts` constant `SLOWMO = { seconds: 1.2, scale: 0.3 }` and state `slowT`; `__game` getter `slow` (returns `slowT`).

- [ ] **Step 1: Handle `clutch` in `main.ts`**: `staffViz.rebuild(e.staffId)`; `hud.toast('CLUTCH!', C.gold, true, \`${nameOf(e.staffId)} HITS LEVEL ${e.level}\`, 2.0)`; `slowT = SLOWMO.seconds`; `crowd.erupt('home')`; `fx.eruption('home')`; a gold/cream `fx.burst` at the staffer; `shakeT = 0.18`; `audio.clutch()`.

- [ ] **Step 2: Slow-mo in `frame()`**: while `slowT > 0`, `slowT -= rdt` and `dt` is scaled — held at `SLOWMO.scale`, easing back to 1 over the last 0.4 s. `finalDelay` keeps using `rdt`. Reset `slowT = 0` wherever `shakeT`/`freezeT` are reset for a new game (Review Focus 5).

- [ ] **Step 3: `audio.clutch()`** in `src/audio/audio.ts`, procedural and built like `touchdown()` but distinct: a faster rising run (`C5 E5 G5 C6`, ~0.08 s apart), a held `C5 G5 C6` chord, and `cheer(t, 2.2, 0.55)`.

- [ ] **Step 4: Add play check (j)** in `scripts/play.mjs` on its own fresh page (`?preset=rookies&autostart&seed=7`): during play, through `__game.sim` give one idle staffer +30 plumbing XP, set `debugClutchRoll = 0`, hold `mood = 10` every frame, add a big geyser on a free bath and `assign` him. Expect, within 30 s: `clutchHero` equals his id, his level rose by exactly 1, `__game.slow > 0` right after, no page errors; with `--shots` save `/tmp/shots/clutch.png` during the slow-mo. Then release the mood hold and expect `__game.slow` back to 0 within 2 s.

- [ ] **Step 5: Verify**

Run: `npm run typecheck && npm run build && node scripts/play.mjs --shots`
Expected: every check PASS, including (j); read `/tmp/shots/clutch.png` and confirm the CLUTCH! banner and the burst are visible.

- [ ] **Step 6: Commit**

```bash
git add src/main.ts src/audio/audio.ts scripts/play.mjs
git commit -m "feat(fx): CLUTCH! banner, slow-mo, crowd eruption and sting"
```

---

### Task 4: Final card growth preview

**Files:**
- Modify: `src/ui/hud.ts` (`finalScreen`)

**Interfaces:**
- Consumes: `level`, `levelProgress`, `levelReady`, `specialtyReady` (Task 1); `sim.clutchHero` (Task 2).

- [ ] **Step 1: Add a CREW section to `finalScreen`** between the star hint and NEXT GAME DAY: one chip per staffer in two columns (one row for a 2-person crew). Each chip: short name, applied-level pips, a bar of `levelProgress`, and a badge — `LEVEL UP + SPECIALTY` when both are ready, else `LEVEL UP READY` or `SPECIALTY READY`, else none. The clutch hero's chip gets a `round-star` icon. The card grows to fit; the two buttons and their tap rects move with it.

- [ ] **Step 2: Fit check.** At 375×667, a 6-person crew's card (through the SAME GAME, NEW CREW button) ends at or above `h − safe.bottom − 8`. If it doesn't, shrink chips (not below 34 px tall) before the type.

- [ ] **Step 3: Verify**

Run: `npm run typecheck && npm run build`, then `scripts/shoot.mjs` for the final card at 375×667 with `?preset=deepBench&autostart&bot=nearest&skip=400` and `?preset=shinyPipes&autostart&bot=nearest&skip=400`, then `node scripts/play.mjs`.
Expected: both screenshots show every staffer's chip, bar and any badges legibly, nothing clipped, buttons fully on screen; play checks all PASS (the end-of-game taps still hit SAME GAME, NEW CREW).

- [ ] **Step 4: Commit**

```bash
git add src/ui/hud.ts
git commit -m "feat(ui): final card shows banked growth and the clutch hero"
```

---

### Task 5: Verify and publish the checkpoint

**Files:**
- Modify: `VERIFY-REPORT.markdown`

- [ ] **Step 1: Full verification**

Run: `npm test && npm run typecheck && node scripts/balance.ts && npm run build && node scripts/play.mjs --shots`
Expected: all tests pass, typecheck clean, checks 1–6 PASS, build OK, every play check PASS. Read every screenshot.

- [ ] **Step 2: Update `VERIFY-REPORT.markdown`** with a "Clutch level-ups" section: the balance table (including clutch counts), the play-check results, the screenshots read, and any warnings.

- [ ] **Step 3: Commit**

```bash
git add VERIFY-REPORT.markdown
git commit -m "chore: verify clutch level-ups checkpoint"
```

- [ ] **Step 4: Publish (controller).** `get_artifact` on `46fc9106-505a-407a-a082-91cc16a35a95` for the live version, then `publish_files` with every file in `dist/` (`index.html`, `assets/*`), that `base_version`, `mode: "replace"`.

- [ ] **Step 5: STOP.** Tell Danny it's live at the same link and what to try: let the crowd sink under 25 with a banked staffer on a big fix, and read the final card. Note the rescue is a roll, so it may take a few tries; do not start Phase 2.
