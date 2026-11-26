# Deeper Game Day: Phase 1 (to the preset-crew checkpoint) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild game day around named, leveled staff who specialize by use, stands that wear, trouble in two sizes that escalates, and posting/moving staff, playable with 3 preset crews. Then stop for Danny to play it.

**Architecture:** The sim stays plain TypeScript on a fixed 30 Hz tick. It's split into focused modules (`kinds`, `posts`, `staff`, `quirks`, `infra`, `presets`, `bots`), and `sim.ts` orchestrates them. Rendering (Three.js) and the canvas HUD read sim state and events. They never mutate sim state except through the command methods `setPost`, `moveTo` and `assign`.

**Tech Stack:** TypeScript, Three.js 0.181, Vite 8, `node --test` with Node 22 type stripping (no new dependencies), puppeteer-core with `/usr/bin/google-chrome` for the headless checks.

**Spec:** "Stadium Tycoon: Deeper Game Day". This is a Claude Docs artifact, https://claude.ai/artifact/PEdCMsKqnZFwbZMXw9MuQY (doc id `b41006a9-4044-4a02-b2cd-6a848d1dfd85`, approved at rev 12). Read it with the Claude Docs `read` tool. Also `STYLE-BIBLE.markdown` and `SPEC.markdown` in the repo root.

**Scope:** Phase 1 only: spec build-order steps 1–3. Phase 2 (the break, the season wrapper) gets its own plan after Danny plays the checkpoint, because his playtest may change it.

## Global Constraints

- Portrait phone: fits 375×812 with no page scroll, safe areas respected, tap targets ≥ 44 px.
- Drag is the main action, tap is for choosing. Drag starts only from bench tokens.
- Every UI element is drawn in the canvas, nothing in HTML. Trouble orange `#ff7a1a` (`C.trouble`) is used only for trouble.
- Lilita One is the only font. Never Bangers, Permanent Marker or Space Grotesk. No emoji. Icons come from game-icons via `src/ui/icons.ts` plus `node scripts/extract-icons.mjs`.
- Colors come only from `C` in `src/config.ts`.
- `src/sim/**` imports nothing from `three` or the DOM. Fixed tick `TICK = 1/30`.
- The bench holds at most 6 staff.
- New markdown files use `.markdown`, not `.md`.
- Artifact hosting: only served file types; nothing fetched from a CDN at runtime; GLB models stay inlined in the lazy `props` chunk.
- Every commit message ends with these two lines:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_01Q6t6CRa9REgBsRtPqoiP1H`
- Gate per task: `npm test`, `npm run typecheck` and `npm run build` all pass.

## Review Focus

1. **The drop target disappears mid-drag** (the trouble gets fixed, escalates or is taken by someone else before release). The drop is a no-op, the token springs back, no error is thrown. Covered in Task 10, check (e).
2. **Two staffers sent to the same post** stand side by side, not on top of each other. Covered in Task 1 (`standingSpot`) and Task 6 (two `moveTo` calls to one post).
3. **Small trouble with a staffer on the way never escalates.** Covered in Task 7.
4. **A Speed Demon's fix breaks again on a stand that already has trouble.** No second problem appears on that stand. Covered in Task 7.
5. **A burst of growth events** (several level-ups at halftime) queues its toasts: at most 2 visible, none dropped, at most 1 new every 0.8 s. Covered in Task 10 (`toastQueue` test).

---

### Task 1: Repo, test runner, trouble kinds, posts

**Files:**
- Create: `.gitignore` (`node_modules/`, `dist/`), `src/sim/kinds.ts`, `src/sim/posts.ts`, `src/sim/posts.test.ts`
- Modify: `package.json` scripts: `"test": "node --test src/"`, `"typecheck": "tsc -p ."`, `"build": "vite build"`
- Modify: `src/sim/sim.ts`: move `ProblemKind` to `kinds.ts` and re-export it

**Interfaces (produces):**
- `kinds.ts`:
    - `type Kind = 'plumbing'|'grills'|'taps'|'netting'|'cannon'`
    - `type XpKind = Kind | 'service'`
    - `type Size = 'small'|'big'`
    - `type System = 'plumbing'|'grills'|'taps'|'netting'`
    - `type ProblemKind = 'geyser'|'fire'|'gulls'|'foam'|'cannon'|'line'`
    - `KIND_OF: Record<ProblemKind, XpKind>`: geyser→plumbing, fire→grills, foam→taps, gulls→netting, cannon→cannon, line→service
    - `FACILITY_KINDS: Record<FacilityType, ProblemKind[]>`: bath ['geyser'], dogs ['fire','gulls'], beer ['foam','gulls'], merch []
    - `TITLE: Record<ProblemKind, {small: string; big: string}>`: LEAK / BATHROOM GEYSER, FLARE-UP / GRILL FIRE, DRIPPY TAP / TAP BLOWOUT, A COUPLE OF GULLS / SEAGULL RAID, CANNON SPUTTER / HOT DOG CANNON JAMMED, LINE OUT THE DOOR (both sizes)
- `posts.ts`:
    - `interface Post { id: string; x: number; z: number; kind: 'stand'|'plaza'|'room' }`
    - `POSTS: Post[]`, 17 in all:
        - One stand post per `FACILITIES` entry at its x,z, with id = side letter + section number (`W101`…`W104`, `E105`…`E108`, `N109`, `N110`, `S111`, `S112`)
        - Plazas `NW`, `NE`, `SW`, `SE` at (±50, ±62)
        - `STAFF` at `STAFF_ROOM`
    - `postById(id: string): Post`
    - `nearestPost(x: number, z: number): Post`
    - `standingSpot(post: Post, index: number): {x: number; z: number}`: index 0 is the post itself, later indexes fan out 2.2 units apart

- [ ] **Step 1: Init git and write failing tests**

Run `git init && git add -A && git commit` (message `chore: prototype 1 baseline` plus the trailer) before any change. Then create `src/sim/posts.test.ts`:

```ts
test('17 posts with unique ids', () => { assert.equal(POSTS.length, 17); assert.equal(new Set(POSTS.map(p => p.id)).size, 17); });
test('stand posts sit on their facilities', () => { for (const f of FACILITIES) assert.equal(nearestPost(f.x, f.z).kind, 'stand'); });
test('W104 is the 104 bathrooms', () => { const p = postById('W104'); assert.equal(FACILITIES[3].type, 'bath'); assert.deepEqual([p.x, p.z], [FACILITIES[3].x, FACILITIES[3].z]); });
test('standing spots do not overlap', () => { const p = postById('E106'); const a = standingSpot(p, 0), b = standingSpot(p, 1); assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= 2); assert.ok(Math.hypot(b.x - p.x, b.z - p.z) <= 3); });
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL (cannot find `./posts.ts`).
- [ ] **Step 3:** Implement `kinds.ts` and `posts.ts` per the interfaces. Re-export `ProblemKind` from `sim.ts` so existing imports keep working.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: 4 tests pass, no type errors.
- [ ] **Step 5:** Commit: `feat(sim): trouble kinds, 17 staff posts, test runner`.

### Task 2: Staff model

**Files:**
- Create: `src/sim/staff.ts`, `src/sim/staff.test.ts`

**Interfaces:**
- Consumes: `XpKind`, `Size` (Task 1). Type-only: `QuirkId` and `FixContext` from `quirks.ts` (Task 3). If Task 3 isn't done yet, Task 2 creates `quirks.ts` with just those types plus `quirkFixMult`/`quirkRunMult` returning 1.
- Produces:
    - Tables (index = level − 1):
        - `LEVEL_XP = [0, 4, 10, 18, 30]`
        - `FIX_MULT = [1.8, 1.4, 1.0, 0.8, 0.65]`
        - `RUN_SPEED = [34, 40, 46, 51, 56]`
        - `WAGE = [400, 600, 900, 1300, 1800]`
    - Constants:
        - `SPECIALTY_XP = 6`
        - `SECOND_SPECIALTY = { level: 4, xp: 10 }`
        - `BASE_FIX = { small: 2, big: 5 }`
    - `interface StaffMember`:
        - `id`, `name`
        - `xp: Record<XpKind, number>`, `specialties: XpKind[]`, `quirks: QuirkId[]`
        - `postId: string`, `state: 'posted'|'run'|'work'|'move'`
        - `x`, `z`, `tx`, `tz`
        - `problemId: number|null`, `facilityId: number|null`, `workT: number`, `hesitate: number`
        - `career: { bigPlumbing: number; gullFixesSinceFear: number }`
        - `game: { halfFixes: number; distance: number; closeQ4Posted: number }`
    - Functions:
        - `makeStaff(id: number, seed: StaffSeed): StaffMember`, where `StaffSeed = { name: string; xp?: Partial<Record<XpKind, number>>; quirks?: QuirkId[]; postId: string }`
        - `totalXp(m): number`
        - `level(m): 1|2|3|4|5`
        - `primarySpecialty(m): XpKind | 'generic'`
        - `wage(m): number`
        - `runSpeed(m): number`: `RUN_SPEED[level−1] × quirkRunMult`
        - `fixSeconds(m, kind: XpKind, size: Size, ctx: FixContext): number`: `BASE_FIX[size] × FIX_MULT[level−1] × (specialty ? 0.5 : 1) × quirkFixMult`
        - `awardXp(m, kind: XpKind, amount: number): Growth[]`, where `Growth = {type:'levelup'; level: number} | {type:'specialty'; kind: XpKind}`
        - `nameFor(rng: Rng): string`: from fixed first-name and nickname lists

- [ ] **Step 1: Write failing tests** in `staff.test.ts`:

```ts
const ctx = { phase: 'q2', closeQ4: false } as const;
test('levels follow LEVEL_XP', () => { assert.equal(level(makeStaff(0, { name: 'A', xp: { service: 3 }, postId: 'STAFF' })), 1); assert.equal(level(makeStaff(0, { name: 'A', xp: { service: 4 }, postId: 'STAFF' })), 2); assert.equal(level(makeStaff(0, { name: 'A', xp: { grills: 30 }, postId: 'STAFF' })), 5); });
test('the level gap is the point', () => { const rookie = makeStaff(0, { name: 'Dee', postId: 'STAFF' }); const sal = makeStaff(1, { name: 'Big Sal', xp: { plumbing: 10 }, postId: 'STAFF' }); assert.equal(fixSeconds(rookie, 'plumbing', 'big', ctx), 9); assert.equal(fixSeconds(sal, 'plumbing', 'big', ctx), 2.5); });
test('specialty forms at exactly 6 xp', () => { const m = makeStaff(0, { name: 'Dee', postId: 'STAFF' }); assert.deepEqual(awardXp(m, 'plumbing', 3).filter(g => g.type === 'specialty'), []); assert.deepEqual(awardXp(m, 'plumbing', 3).find(g => g.type === 'specialty'), { type: 'specialty', kind: 'plumbing' }); });
test('second specialty needs level 4 and 10 xp', () => { const m = makeStaff(0, { name: 'Bev', xp: { grills: 10, netting: 7 }, postId: 'STAFF' }); assert.deepEqual(m.specialties, ['grills']); awardXp(m, 'netting', 3); assert.deepEqual(m.specialties.sort(), ['grills', 'netting']); });
test('wage by level', () => { assert.equal(wage(makeStaff(0, { name: 'Sal', xp: { plumbing: 10 }, postId: 'STAFF' })), 900); });
```

- [ ] **Step 2:** Run `npm test`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `staff.ts`. `makeStaff` must derive specialties by running seeded xp through `awardXp` from zero, so seeded and earned staff follow one rule.
- [ ] **Step 4:** Run `npm test`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(sim): named staff with levels, xp and specialties`.

### Task 3: Quirks

**Files:**
- Create or replace: `src/sim/quirks.ts`, `src/sim/quirks.test.ts`

**Interfaces (produces):**
- `type QuirkId = 'hums'|'loudmouth'|'superstitious'|'halftimeHero'|'waterproof'|'fanFavorite'|'marathoner'|'speedDemon'|'afraidOfBirds'|'birdWhisperer'|'gluedToGame'`
- `QUIRKS: Record<QuirkId, { name: string; story: string }>`: names in caps as in the spec ("AFRAID OF BIRDS")
- `interface FixContext { phase: Phase; closeQ4: boolean }`
- Modifiers:
    - `quirkFixMult(q: QuirkId[], kind: XpKind, ctx): number`: halftimeHero ×0.7 when `ctx.phase === 'half'`; waterproof ×0.8 on plumbing; birdWhisperer ×0.6 on netting
    - `quirkRunMult(q): number`: marathoner 1.15, speedDemon 1.25
    - `hesitation(q, kind, ctx): number`: afraidOfBirds 2 s on netting; gluedToGame 1 s when `ctx.closeQ4`
    - `refixChance(q): number`: speedDemon 0.2
    - `moodBonus(q): number`: fanFavorite 1
- `addQuirk(m: StaffMember, q: QuirkId): boolean`: max 2; returns false if full or already held
- Earning rules (each returns the quirk earned, or null):
    - `earnOnFix(m, e: { kind: XpKind; size: Size; secondsSinceHomeTD: number }): QuirkId|null`. Waterproof when `career.bigPlumbing` reaches 3. Fan Favorite when `secondsSinceHomeTD <= 4`. The afraidOfBirds → birdWhisperer flip after 2 netting fixes, replacing in place.
    - `earnOnArrive(m, e: { kind: XpKind; size: Size; age: number }): QuirkId|null`. Afraid of Birds when netting, big, and `age >= 15`.
    - `earnAtPhaseEnd(m, ended: Phase, ctx: { closeQ4: boolean; roll: number }): QuirkId|null`. Halftime Hero when ended is `'half'` and `game.halfFixes >= 3`. Glued to the Game when ended is `'q4'`, `ctx.closeQ4`, `game.closeQ4Posted >= 10` and `roll < 0.3`.
    - `marathonerOf(crew: StaffMember[]): number|null`: the id with the greatest `game.distance` of at least 400; ties go to the lowest id

- [ ] **Step 1: Write failing tests** covering:
    - Flavor quirks change nothing. For `hums`, `loudmouth` and `superstitious`: `quirkFixMult` = 1, `quirkRunMult` = 1, `hesitation` = 0, `refixChance` = 0.
    - `addQuirk` refuses a third quirk.
    - Waterproof is earned on the 3rd big plumbing fix and not the 2nd.
    - Fan Favorite is earned at 4 s after a home touchdown and not at 4.1 s.
    - Afraid of Birds is earned at age 15 and not at 14.9.
    - After 2 more netting fixes, `quirks` contains `birdWhisperer`, not `afraidOfBirds`, and the length is unchanged.
    - Halftime Hero is earned at 3 halftime fixes and not at 2.
    - Glued to the Game is earned only when every condition holds and `roll` is 0.29.
    - `marathonerOf` returns null when everyone ran under 400.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement `quirks.ts`.
- [ ] **Step 4:** Run `npm test`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(sim): quirks with earn and flip rules`.

### Task 4: Infrastructure

**Files:**
- Create: `src/sim/infra.ts`, `src/sim/infra.test.ts`

**Interfaces (produces):**
- `type Wear = 'good'|'worn'|'failing'`
- `type SysLevel = 1|2|3`
- `interface Infra { systems: Record<System, SysLevel>; wear: Wear[] }`, with `wear` indexed by facility id, length 12
- Constants:
    - `SYSTEM_MULT = {1: 1.0, 2: 0.7, 3: 0.45}`
    - `WEAR_MULT = {good: 0.6, worn: 1.0, failing: 1.8}`
    - `BIG_CHANCE = {good: 0.15, worn: 0.3, failing: 0.6}`
    - `PHASE_TROUBLE = {title: 0, pregame: 0.6, q1: 0.9, q2: 1.0, half: 2.2, q3: 1.0, q4: 1.1, final: 0, relocated: 0}`
    - `BASE_RATE = 0.006`, per stand per kind per second; tuned in Task 8
- `systemOf(kind: ProblemKind): System | null`: null for cannon and line
- `troubleRate(infra, facilityId, kind, phase, pressure): number` = `BASE_RATE × SYSTEM_MULT × WEAR_MULT × PHASE_TROUBLE[phase] × pressure`
- `bigChance(infra, facilityId): number`
- `cloneInfra(i: Infra): Infra`

- [ ] **Step 1: Write failing tests:**
    - A failing stand's rate is exactly 3× a good stand's.
    - Lv3 plumbing is ×0.45 of Lv1.
    - `bigChance` for a failing stand is 0.6.
    - Halftime's rate is 2.2× q2's.
    - `systemOf('cannon')` and `systemOf('line')` are null.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement `infra.ts`.
- [ ] **Step 4:** Run `npm test`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(sim): system levels and stand wear`.

### Task 5: Preset crews

**Files:**
- Create: `src/sim/presets.ts`, `src/sim/presets.test.ts`

**Interfaces:**
- Consumes: `StaffSeed` (Task 2), `Infra` (Task 4), post ids (Task 1).
- Produces: `interface Preset { id: 'rookies'|'deepBench'|'shinyPipes'; title: string; blurb: string; crew: StaffSeed[]; infra: Infra }`, `PRESETS: Preset[]`, `presetById(id): Preset`.

| id | title | crew | infra |
| --- | --- | --- | --- |
| `rookies` | SAL AND THE ROOKIES | Big Sal (`xp {plumbing:10}`, `hums`, post `W103`); Dee (`STAFF`); Marco Two-Mops (`speedDemon`, `E106`); Lil Ricky (`loudmouth`, `N109`) | systems all 1; wear: facilities 3 (the 104 bathrooms), 0 and 5 `worn`, the rest `good` |
| `deepBench` | DEEP BENCH, ROTTEN PIPES | 6 staff: 2 at Lv2 with no specialty (`xp {service:2, grills:2}`), 4 at Lv1; posts spread over all four sides | systems all 1; facilities 1, 3, 4, 5, 8, 11 `failing`, the rest `worn` |
| `shinyPipes` | SHINY PIPES, THIN CREW | Coach Bev (`xp {grills:10, netting:8}`, Lv4, `superstitious`, `NE`); Tiny (`xp {service:4}`, Lv2, `SW`) | systems all 3; all `good` |

- [ ] **Step 1: Write failing tests:**
    - Every preset has 1–6 crew, and every `postId` exists in `POSTS`.
    - `rookies` has exactly one Lv3 plumbing specialist and three Lv1 generalists, exactly one of them with `speedDemon`.
    - `shinyPipes` has every system at 3.
    - `deepBench` has 6 crew.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement per the table. Each blurb is one line, ≤ 40 characters.
- [ ] **Step 4:** Run `npm test`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(sim): three preset crews for the checkpoint`.

### Task 6: Sim, part 1: crew, commands, fix model, growth

**Files:**
- Modify: `src/sim/sim.ts`: replace `ROLES`, `Role`, `SPECIALIST`, `fixTime`, `sendBack`, `canAssign` and `assign`
- Modify: `src/ui/hud.ts`, `src/render/staffViz.ts`, `src/main.ts`: only enough to compile, by switching `staff.role` reads to `primarySpecialty(staff)` (the real UI comes in Tasks 9–10)
- Create: `src/sim/sim.test.ts`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces:
    - Construction:
        - `new Sim(seed: number, opts?: { preset?: Preset; pressure?: number })`: crew from `preset.crew` via `makeStaff`, placed at `standingSpot`; `infra = cloneInfra(preset.infra)`; default preset `rookies`, default pressure 1
        - `sim.staff: StaffMember[]`
        - `sim.infra: Infra`
    - Commands:
        - `setPost(staffId, postId): boolean`: only while `phase === 'title'`; teleports to the next free `standingSpot`
        - `moveTo(staffId, postId): boolean`: during play, when `state` is `posted` or `move`; sets `state = 'move'`, emits `{type:'moved'}`
        - `canAssign(staffId): boolean`: `state` is `posted` or `move`, and the phase is pregame–q4
        - `assign(staffId, problemId): boolean`: unassigned problems only; sets `hesitate = hesitation(...)`, then `state = 'run'` once `hesitate` reaches 0
    - `etaTo(staffId, problemId): number` = distance / `runSpeed` + hesitation + `fixSeconds` for the problem's current size
    - After finishing a job, the staffer's `postId` becomes `nearestPost(problem).id` and they move to that post's next free standing spot. There's no return to the staff room.
    - Lines: on arrival `workT = 10`, the facility gets a boost, and the staffer earns `awardXp(service, 1)`
    - XP on resolve: small +1, big +3, in `KIND_OF[kind]`
    - Quirk hooks call Task 3's earn functions at fix, at arrival, at phase ends and at final
    - `game.distance` and `game.closeQ4Posted` accumulate every tick
    - Fan Favorite adds `moodBonus` per fix
    - New events:
        - `{type:'moved'; staffId; postId}`
        - `{type:'levelup'; staffId; level}`
        - `{type:'specialty'; staffId; kind: XpKind}`
        - `{type:'quirk'; staffId; quirk: QuirkId}`
    - `'fixed'` gains `staffId` and `size`
    - `'assigned'` gains `loud: boolean` (staffer has `loudmouth`)

- Test-only hooks, marked with a comment and never called by game code:
    - `debugAddProblem(kind: ProblemKind, facilityId: number, size: Size): Problem`
    - `debugResolve(problemId: number): void`: removes the problem with no XP
    - `debugRefixChance?: number`: overrides `refixChance` when set
- `Phase` is imported into `quirks.ts` as `import type` to avoid a runtime cycle.

- [ ] **Step 1: Write failing tests** in `sim.test.ts`. Drive the sim with hand-placed trouble through `debugAddProblem`.
    - `setPost` works on the title screen and is refused after `start()`.
    - Two `moveTo` calls to `E106` end at standing spots ≥ 2 units apart (Review Focus 2).
    - Big Sal takes `etaTo` ≈ distance/46 + 2.5 to a big geyser at W104, and the Lv1 Dee takes distance/34 + 9.
    - After resolving, the staffer's `postId === nearestPost(problem).id` and they never head for `STAFF`.
    - Dee resolving two big geysers emits one `specialty` event with `kind 'plumbing'`.
    - An assigned staffer can't be assigned again until they're posted or moving.
    - `assign` returns false for a problem someone else already has.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement in `sim.ts`, and make the minimal UI compile changes.
- [ ] **Step 4:** Run `npm test && npm run typecheck && npm run build`. Expected: all pass.
- [ ] **Step 5:** Commit: `feat(sim): posted crew, move and assign commands, fix model, growth events`.

### Task 7: Sim, part 2: per-stand trouble, two sizes, escalation

**Files:**
- Modify: `src/sim/sim.ts`: `Problem` gains `size: Size` and `escalateIn: number`; replace `spawnProblem` and the drain in `tickProblems`
- Modify: `src/sim/sim.test.ts`

**Interfaces (produces):**
- `ESCALATE_S = 12`.
- **Spawning:** each tick, each facility without trouble rolls each kind in `FACILITY_KINDS[type]` with chance `troubleRate(...) × dt`. Size is big with chance `bigChance`, otherwise small.
- **Caps:** at most 3 spectacles (non-line trouble) at once, 4 at halftime. These are the existing caps.
- **The cannon stays a wildcard,** one roll every `range(40, 60)` s. It starts small and escalates to a jam.
- **Escalation:** small trouble with `staffId == null` counts `escalateIn` down by dt. At 0 it becomes `size: 'big'` and emits `{type:'escalated'; id}`.
- **Drain:** small trouble 0.08 mood/s; big trouble keeps the existing `min(1.3, 0.24 × (1 + age/25))`.
- **Speed Demon refix:** on resolve, with chance `refixChance`, add small trouble of the same kind at that facility, but only if `facility.problemId == null`.

- [ ] **Step 1: Write failing tests:**
    - Small trouble left alone becomes big after 12 s and emits `escalated` once.
    - Small trouble assigned at age 1 s never escalates, even when the run takes 20 s (Review Focus 3).
    - A facility never holds two problems (Review Focus 4). Set the test-only `sim.debugRefixChance = 1` and `pressure: 1e6` so every stand rolls trouble each tick. Have a Speed Demon resolve big trouble at facility 3, tick once, and assert exactly one problem at facility 3.
    - Over 2,000 seeded big-or-small rolls on a failing stand, the big share is between 0.55 and 0.65.
    - Over one simulated game with no staff action (seed 3), Lv3 systems produce fewer stand problems than Lv1.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `npm test && npm run typecheck`. Expected: pass.
- [ ] **Step 5:** Commit: `feat(sim): per-stand trouble, two sizes, escalation`.

### Task 8: Bots and balance

**Files:**
- Create: `src/sim/bots.ts` (move `botAct` here from `sim.ts`)
- Modify: `scripts/balance.ts`, `src/main.ts` (`?bot=nearest|specialist|lazy`; `?bot=1` means nearest)

**Interfaces (produces):**
- `type Strategy = 'nearest'|'specialist'|'lazy'`
- `botAct(sim: Sim, s: Strategy): void`, with a 1.2 s reaction delay as before:
    - `nearest`: for each unassigned problem, oldest first, assign the available staffer with the lowest `etaTo`.
    - `specialist`: prefer an available staffer with the matching specialty. Otherwise wait, unless the trouble is big and at least 6 s old, then take the lowest `etaTo`.

**Acceptance targets.** Tune `BASE_RATE`, `ESCALATE_S` and the small drain until `node scripts/balance.ts` prints a per-preset × per-strategy table (seeds 1–8) meeting all five:

1. `lazy` relocates on every preset and seed before Q4 starts (`time < 152`).
2. On `rookies`, both `nearest` and `specialist` finish without relocating on ≥ 6 of 8 seeds.
3. On at least one preset, the two strategies' mean final mood differs by ≥ 8.
4. `shinyPipes` with `nearest` sees ≥ 6 problems per game on average. Money doesn't make game day quiet.
5. On `rookies` with `nearest`, a generalist forms a specialty within the game on ≥ 3 of 8 seeds.

- [ ] **Step 1:** Write `bots.ts` and extend `balance.ts` to print the five checks as PASS or FAIL lines.
- [ ] **Step 2:** Run `node scripts/balance.ts`. Expected at first: some FAIL lines.
- [ ] **Step 3:** Tune only the constants named above, plus the per-phase multipliers in `PHASE_TROUBLE`.
- [ ] **Step 4:** Run `node scripts/balance.ts && npm test`. Expected: five PASS lines, tests green. If a target can't be met by tuning, stop and report which one and why instead of changing the rules.
- [ ] **Step 5:** Commit: `feat(sim): bot strategies and tuned balance`.

### Task 9: Rendering: staff looks, trouble sizes, wear, posts

**Files:**
- Modify: `src/render/staffViz.ts`, `src/render/fx.ts`, `src/render/stadium.ts`
- Create: `src/render/posts.ts`
- Modify: `src/ui/icons.ts` (add `'toolbox','tap','fishing-net','musical-notes','position-marker'`), then run `node scripts/extract-icons.mjs`

**Interfaces:**
- Consumes: `primarySpecialty`, `level`, the quirk ids, `sim.infra.wear`, `POSTS`, `Problem.size`, and the events from Tasks 6–7.
- Produces:
    - `LOOK: Record<XpKind | 'generic', { color: number; icon: IconName }>` in `staffViz.ts`:
        - plumbing: `C.water`, monkey-wrench
        - grills: `C.cream`, chef-toque
        - taps: `C.gold`, tap
        - netting: `C.asphalt`, fishing-net
        - cannon: `C.home`, cannon
        - service: `C.good`, stopwatch
        - generic: `C.concrete` coveralls with no hat, toolbox
    - `StaffViz.rebuild(staffId)`, called on `specialty` events
    - Figure scale `1.6 + 0.06 × (level − 1)`
    - `Stadium.setWear(facilityId, wear)`: worn = a cream duct-tape X on the counter; failing = the counter color darkened 35% plus a drip or spark every ~1.5 s through `fx`
    - `PostMarkers` in `posts.ts`: a flat cream ring per post, with `setVisible(v: boolean)` and `screenPositions(camera, w, h): {id; x; y}[]`
    - Small spectacles (in `fx.ts`): column height ×0.4, particle rate ×0.35, 2 gulls, flames ×0.5, beacon ×0.7. Escalation plays a 24-shard burst.
- **Quirk tells**, all in `StaffViz.update`:

| Quirk | Tell |
| --- | --- |
| hums | gold note shards while working |
| superstitious | a sideways hop every 1 s while running |
| halftimeHero | gold rim at halftime |
| waterproof | a water-shard shake after plumbing fixes |
| fanFavorite | the nearest section jumps on fix |
| marathoner | bob ×1.6 |
| speedDemon | gray puff trail |
| afraidOfBirds | squashed to 0.8 while running to netting |
| birdWhisperer | one cream shard circling while posted |
| gluedToGame | faces the field center while posted in Q4 |

- [ ] **Step 1:** Implement looks, scale and `rebuild`, then the size-scaled spectacles, then wear, then post markers.
- [ ] **Step 2:** Build, run `vite preview`, then `node scripts/shoot.mjs` with:
    - `{"name":"wear","q":"?preset=deepBench&shot=drag"}`
    - `{"name":"mid","q":"?preset=rookies&autostart&bot=nearest&skip=40"}`
    - `{"name":"night","q":"?preset=rookies&autostart&bot=nearest&skip=110"}`

    Expected: failing stands look visibly different from good ones; post rings show in the cutaway; specialists and generalists are distinguishable; small and big trouble are visibly different sizes; no pageerror lines.
- [ ] **Step 3:** Run `npm run typecheck && npm run build`. Expected: pass.
- [ ] **Step 4:** Commit: `feat(render): staff looks and quirk tells, two trouble sizes, wear, post markers`.

### Task 10: HUD, input and flow: presets, posting, drops, growth toasts

**Files:**
- Modify: `src/ui/hud.ts`, `src/main.ts`, `scripts/play.mjs`
- Create: `src/ui/toastQueue.ts`, `src/ui/toastQueue.test.ts`

**Interfaces:**
- Consumes: Tasks 6–9.
- Produces:
    - Screens:
        - `Screen` adds `'presets' | 'posting'`
        - Flow: loading → presets → posting → play → final/relocated, where "next game day" returns to presets
        - `?preset=<id>` skips the presets screen
        - `?autostart` skips presets and posting
    - Bench:
        - Up to 6 tokens, `tw = min(56, (benchWidth − 7 × 8) / 6)`, never under 44 px
        - Each token shows the look color and icon, level pips (1–5 dots), then two 14 px lines: name, and the post id or state (RUNNING / FIXING / MOVING)
    - Tags: small trouble draws at 0.8 scale without the pulse. While dragging, every unassigned tag shows `Math.ceil(sim.etaTo(dragged, id)) + 's'` above it.
    - `dropTarget(x, y): {kind:'cancel'} | {kind:'problem'; id} | {kind:'post'; id}`, checked in this order:
        1. Over the bench panel: cancel
        2. Nearest unassigned tag within 92 px of the ghost: problem
        3. Nearest post marker within 56 px: post
        4. Anything else: cancel
    - Ghost hint: "DROP ON TROUBLE OR A POST"
    - Presets screen: 3 stacked buttons (title plus blurb) in the title layout.
    - Posting screen: cutaway on, post markers and labels visible, tokens dragged onto posts call `setPost`, header "POST YOUR CREW", button "PLAY BALL".
    - `toastQueue.ts`: `class ToastQueue { push(t: ToastSpec): void; update(dt: number): ToastSpec[] /* visible */ }`, at most 2 visible, at most 1 newly shown per 0.8 s, never drops.
    - Toast copy:
        - levelup: `"<NAME> HIT LEVEL <n>"`
        - specialty: `"<NAME> IS A <PLUMBER|GRILL BOSS|TAP WIZARD|BIRD COP|CANNONEER|REGISTER ACE> NOW"`
        - quirk: `"<NAME>: <QUIRK NAME>"`
        - escalated: `"<SMALL TITLE> → <BIG TITLE> IN <section>"`
    - Loudmouth: pop "I GOT IT!" over the token on assign.
    - `__game` gains `resolveProblem(id)`, which calls `sim.debugResolve(id)` and is for tests only.

- [ ] **Step 1: Write failing `toastQueue.test.ts`:** push 5 toasts at t = 0. After `update(0)`, 1 is visible. After 3 × `update(0.8)` advances, never more than 2 are visible, and over 10 s all 5 were shown exactly once (Review Focus 5).
- [ ] **Step 2:** Run `npm test`. Expected: FAIL. Implement `ToastQueue`. Run `npm test`. Expected: pass.
- [ ] **Step 3:** Implement the HUD, input and flow changes.
- [ ] **Step 4:** Extend `scripts/play.mjs` with five touch checks, each printing PASS or FAIL:
    - (a) Choose `rookies`, drag token 1 to the `E106` marker: `sim.staff[1].postId === 'E106'`. Tap PLAY BALL: `phase === 'pregame'`.
    - (b) When trouble appears, drag a token onto its tag: that problem's `staffId` is the token's id.
    - (c) Drag an idle token onto a post: `state === 'move'`.
    - (d) Drag and release over the bench: nothing in `sim.staff` changes.
    - (e) Start dragging toward a tag, call `__game.resolveProblem(id)`, then release on its old spot: no pageerror, no assignment, the token is idle (Review Focus 1).
- [ ] **Step 5:** Run `npm run build`, preview, `node scripts/play.mjs`. Expected: 5 PASS lines.
- [ ] **Step 6:** Commit: `feat(ui): preset picker, posting step, 6-token bench, drop on trouble/post/bench, growth toasts`.

### Task 11: Verify, publish, stop

**Files:**
- Modify: `VERIFY-REPORT.markdown`

- [ ] **Step 1:** Run `npm test && npm run typecheck && node scripts/balance.ts && npm run build`. Expected: all green, five balance PASS lines.
- [ ] **Step 2:** Screenshot at 375×812 @2x: presets, posting, mid-game with small and big trouble, cutaway drag showing ETAs and posts, a night shot, the final screen. Also 430×932 and landscape (the rotate prompt).
- [ ] **Step 3:** Run the game-design skill's four blocking checks (art matches direction; no web-app chrome; fits the phone viewport; one full round playable via `play.mjs`). Update `VERIFY-REPORT.markdown` with results and a VERDICT.
- [ ] **Step 4:** Publish to the existing artifact `46fc9106-505a-407a-a082-91cc16a35a95`:
    1. `get_artifact` to get the live version.
    2. `publish_files` with that `base_version`, `mode: "replace"`, and every file in `dist/`.
- [ ] **Step 5:** Commit: `chore: verify and publish preset-crew checkpoint`.
- [ ] **Step 6: STOP.** Tell Danny the checkpoint is live and what to try: the same seed with two different presets. Ask what felt deep and what felt dead. Do not start Phase 2.
