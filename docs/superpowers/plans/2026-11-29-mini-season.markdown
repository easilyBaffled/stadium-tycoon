# Mini-Season (Phase 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the single game day into a three-game run: a game report, a lean break with three work orders (hire, train, patch, upgrade), wear between games, carried mood and crew, rising pressure, and a season wrap-up.

**Architecture:** Two new pure-TypeScript models sit above the sim: `Season` (crew, infra, money, mood, results, stories; builds each game's `Sim` and settles it afterwards) and `Break` (the hiring board and up to three pending work orders, applied at kickoff). The `Sim` learns to take a carried crew, infra, starting mood and crowd/trouble pressure. The canvas HUD gets four season screens (intro, report, break, wrap-up); the single-game preset flow stays behind `?mode=presets` for the existing checks.

**Tech Stack:** TypeScript, plain Three.js 0.181, canvas 2D HUD, Vite, `node --test` (Node 22 type stripping), puppeteer-core headless checks.

**Spec:** Claude Doc "Stadium Tycoon: Deeper Game Day (Design)" (`b41006a9-4044-4a02-b2cd-6a848d1dfd85`, rev 13, https://claude.ai/artifact/PEdCMsKqnZFwbZMXw9MuQY): sections **Between games**, **The mini-season**, **Staff → How they grow / Quirks**, **Goals / Anti-goals**, **Constraints**, **Build order**. Phase 1 and the clutch level-ups are on `main`.

## Global Constraints

- Screens in order: final whistle → game report → break → posting → kickoff. Three home games; fan mood is the life bar across all three; mood 0 ends the season (vans).
- Mood carries between games, recovering 12 points toward 60 at most: `next = mood < 60 ? min(60, mood + 12) : mood`.
- Pressure: game 2 trouble ×1.15, crowd ×1.10; game 3 trouble ×1.30, crowd ×1.20. Each game rolls its own on-field script.
- Starting state: the `rookies` preset (Big Sal Lv3 plumber with Hums; Dee; Marco Two-Mops, a Speed Demon; Lil Ricky), every system Lv1, the 104 bathrooms and two other stands worn, $5,000.
- Break: three work-order slots; money limits what you can afford; you can't spend money you don't have. Releasing a staffer is free and uses no slot. The bench caps at 6. Wages come out automatically after each game, for the whole crew.
- Hiring board: 3 candidates, refreshed each break: 2 generalists at Lv1 and 1 specialist at Lv2–3; every candidate shows level, specialty and one quirk (hire quirks: Hums, Loudmouth, Superstitious, Speed Demon).
- Train: +`TRAIN_XP` in one kind; the staffer sits out the next game (only the next one).
- Game report: stars, revenue, wages paid, money in the bank, and up to 4 story lines.
- Wrap-up: stars per game, then the crew lined up with their stories, then RUN IT BACK (a new season, new seed). Nothing persists across reloads.
- A break takes under a minute; every UI element is drawn in the canvas in the cel style (STYLE-BIBLE.markdown); taps choose, drags only dispatch staff on game day. Tap targets ≥ 44 px. Fits 375×812 with no scroll; season screens must also keep their buttons on screen at 375×548.
- Trouble orange `#ff7a1a` stays reserved for trouble.
- Numbers below marked *(start)* are starting values that Task 4 tunes against the season checks; everything else is fixed by this plan.
- All sim and season randomness flows from seeded `mulberry32` RNGs (`this.r()` in the sim); test-only hooks are named `debug*`.
- `npm test` = `node --test "src/**/*.test.ts"`, `.ts` import extensions, `npm run typecheck` clean. Markdown files use `.markdown`.
- Commit messages end with:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01Q6t6CRa9REgBsRtPqoiP1H
  ```

## Review Focus

1. A pending work order whose target disappears during the same break (release a staffer who has a train order; a hire that would exceed the bench after a later hire): the order is dropped and refunded, never applied to a ghost. (Task 3 tests.)
2. A season that relocates in game 1 or 2: no break opens, the wrap-up shows only the games played, RUN IT BACK starts clean (fresh crew, $5,000, mood 62, game 1). (Task 2 test + Task 5 play check.)
3. A trained staffer who is also the clutch hero or holds the only specialty: he sits out exactly one game and returns with his xp, level and quirks intact. (Task 2 test.)
4. Money below a cost (including after wages push the bank under zero): every unaffordable order is refused with no partial charge, and the UI greys it rather than failing on tap. (Task 3 test + Task 6 play check.)
5. Rapid double taps on break buttons (KICK OFF, a hire card, a slot): exactly one action. (Task 6 play check.)

---

### Task 1: The sim takes a carried crew

**Files:**
- Modify: `src/sim/sim.ts`, `src/sim/staff.ts`
- Test: `src/sim/sim.test.ts`

**Interfaces:**
- Produces (in `staff.ts`): `resetForGame(m: StaffMember, id: number): void` — sets `id`, `state = 'posted'`, `problemId = null`, `facilityId = null`, `workT = 0`, `hesitate = 0`, `game = { halfFixes: 0, distance: 0, closeQ4Posted: 0 }`; keeps name, lv, xp, specialties, quirks, career, postId.
- Produces (in `sim.ts`):
  - constructor `new Sim(seed, opts: { preset?: Preset; crew?: StaffMember[]; infra?: Infra; mood?: number; pressure?: number; crowd?: number })`. With `crew`, the sim uses those very objects (`resetForGame(m, index)`, then claims each one's `postId` spot) instead of building the preset's crew; with `infra`, a `cloneInfra` of it; `mood` sets the starting mood (default 62); `crowd` (default 1) multiplies the per-section party rate (the `s.acc += 0.21 * mult * frac * dt …` line).
  - `Facility.bigSeen: boolean` — true once any problem at that stand is big this game (spawned big or escalated).
  - `highlights: Highlight[]` with `export type Highlight = { type: 'quirk'; staffId: number; quirk: QuirkId } | { type: 'clutch'; staffId: number }`, pushed wherever the matching `quirk` / `clutch` event is pushed.

- [ ] **Step 1: Write the failing tests** in `src/sim/sim.test.ts`:
  - `a carried crew keeps its people, xp and quirks; per-game state resets` — take `a = new Sim(1, { pressure: 0 })`, `bankXp(a.staff[1], 'plumbing', 6)`, set `a.staff[1].state = 'work'`, `a.staff[1].game.distance = 99`; `b = new Sim(2, { crew: [a.staff[1], a.staff[0]], pressure: 0 })` → `b.staff[0] === a.staff[1]`, `b.staff[0].id === 0`, `b.staff[1].id === 1`, `state === 'posted'`, `game.distance === 0`, `xp.plumbing === 6`, `quirks` unchanged.
  - `a carried infra is copied` — pass `infra`; mutate `sim.infra.wear[0] = 'failing'` → the passed object is unchanged.
  - `a carried mood is the starting mood` — `new Sim(1, { mood: 40 }).mood === 40`.
  - `crowd scales how often fans head to the stands` — for seeds 1–3 at `pressure: 0`, tick 160 s with `crowd: 1` and `crowd: 1.2`; summed `sim.served` with 1.2 ≥ 1.08 × the sum with 1.
  - `bigSeen marks stands that had big trouble` — pressure 0: a big geyser added at a bath → that facility's `bigSeen`; a small problem left unattended past escalation at another stand → `bigSeen`; an untouched stand → false.
  - `highlights record earned quirks and the clutch` — reuse the clutch setup (`debugClutchRoll = 0`, Dee banked, mood held at 10) → `highlights` contains `{ type: 'clutch', staffId: 1 }`; Dee fixing three big geysers → contains `{ type: 'quirk', staffId: 1, quirk: 'waterproof' }`.

- [ ] **Step 2: Run to verify they fail**

Run: `npm test`
Expected: FAIL — `resetForGame` missing / `bigSeen`, `highlights` undefined.

- [ ] **Step 3: Implement the interfaces above.** Presets path unchanged when `crew` is absent.

- [ ] **Step 4: Verify**

Run: `npm test && npm run typecheck && node scripts/balance.ts`
Expected: all pass; balance 6/6 PASS with the same table as before (the default path is unchanged).

- [ ] **Step 5: Commit**

```bash
git add src/sim/sim.ts src/sim/staff.ts src/sim/sim.test.ts
git commit -m "feat(sim): games can take a carried crew, infra, mood and crowd pressure"
```

---

### Task 2: The season model

**Files:**
- Create: `src/sim/season.ts`, `src/sim/season.test.ts`
- Modify: `src/sim/infra.ts` (wear between games), `src/sim/kinds.ts` (move `SPEC_TITLE` here from `src/ui/hud.ts`; hud imports it), `src/sim/quirks.ts` (`QUIRK_HEADLINE`)
- Test: `src/sim/season.test.ts`, `src/sim/infra.test.ts`

**Interfaces:**
- Consumes: Task 1's `Sim` opts, `bigSeen`, `highlights`; `cashIn`, `wage`, `level` from `staff.ts`.
- Produces (in `infra.ts`):
  - `WEAR_RULE = { served: 40 }` *(start; the spec's 25 would wear about two thirds of stands every game: the median stand serves ~30 groups)*
  - `wearAfterGame(infra: Infra, stands: { type: FacilityType; served: number; bigSeen: boolean }[]): Wear[]` — one step down (good→worn→failing) when `served >= WEAR_RULE.served` **or** `bigSeen`; on a Lv3 system both are needed; `merch` stands never wear (they get no trouble). Stand system: bath→plumbing, dogs→grills, beer→taps.
- Produces (in `quirks.ts`): `QUIRK_HEADLINE: Partial<Record<QuirkId, string>>` for earned quirks, `{N}` = name: halftimeHero `{N} OWNED HALFTIME`, waterproof `{N} GOT SOAKED ONE TOO MANY TIMES`, fanFavorite `THE CROWD CHANTED {N}'S NAME`, marathoner `{N} RAN THE MOST CONCOURSE`, afraidOfBirds `{N} GOT DIVE-BOMBED`, birdWhisperer `{N} MADE PEACE WITH THE GULLS`, gluedToGame `{N} WATCHED THE GAME INSTEAD`. A story line is `` `${headline}: ${QUIRKS[q].name}` ``.
- Produces (in `season.ts`):
  - `SEASON = { games: 3, startMoney: 5000, startMood: 62, recover: 12, recoverCap: 60, pressure: [{ trouble: 1, crowd: 1 }, { trouble: 1.15, crowd: 1.1 }, { trouble: 1.3, crowd: 1.2 }] } as const`
  - `interface Story { text: string; weight: number; staff?: string; game: number; seq: number }` — weights: specialty 5, clutch 5, quirk 4, failing stand 3, level-up 2.
  - `interface GameResult { stars: number; revenue: number; wages: number; endMood: number; relocated: boolean }`
  - `interface Season { seed: number; game: number; money: number; mood: number; crew: StaffMember[]; sittingOut: StaffMember[]; infra: Infra; results: GameResult[]; stories: Story[]; over: boolean }` (`game` = index of the next game to play, 0-based)
  - `newSeason(seed: number): Season` — rookies crew via `makeStaff`, rookies infra, `SEASON.startMoney`, `SEASON.startMood`.
  - `gameSeed(s: Season): number` = `(s.seed * 31 + s.game * 7919 + 1) % 1000003`
  - `gameSim(s: Season): Sim` — `new Sim(gameSeed(s), { crew: <crew minus sittingOut>, infra: s.infra, mood: s.mood, pressure: SEASON.pressure[s.game].trouble, crowd: SEASON.pressure[s.game].crowd })`; throws if `s.over`.
  - `interface GameReport { game: number; stars: number; revenue: number; wages: number; bank: number; stories: string[]; relocated: boolean; seasonOver: boolean }`
  - `endGame(s: Season, sim: Sim): GameReport` — in order: wages = Σ `wage(m)` over the whole crew (sitting out included), `money += revenue − wages` (may go below 0); stories from `sim.highlights` (quirk headline, `` `${NAME} CAME UP CLUTCH` ``); `cashIn` every crew member, stories `` `${NAME} IS A ${SPEC_TITLE[kind]} NOW` `` and `` `${NAME} HIT LEVEL ${n}` ``; `infra.wear = wearAfterGame(...)`, a story for each stand that became failing: `THE ${num} BATHROOMS ARE FAILING` / `THE ${num} GRILL IS FAILING` / `THE ${num} TAPS ARE FAILING` (`num` = 101 + section index); push the result; `sittingOut = []`; relocated (sim phase `relocated`) or third game → `over = true`, else `mood = next(mood)` per Global Constraints and `game += 1`. `NAME` = upper-cased name.
  - `pickStories(stories: Story[], n = 4): string[]` — the `n` heaviest (ties: later `seq` first), returned newest first.

- [ ] **Step 1: Write the failing tests.** `src/sim/infra.test.ts` (add):
  - `wear between games: busy or big drops a step` — a bath with `served: WEAR_RULE.served` good→worn; with `bigSeen` worn→failing; `served: WEAR_RULE.served - 1` and no big stays; failing stays failing.
  - `a Lv3 system needs both` — plumbing Lv3: served only → stays; big only → stays; both → drops.
  - `merch never wears`.

  `src/sim/season.test.ts` (helper `playOut(sim)`: `sim.start()`, tick until phase `final` or `relocated`):
  - `a new season: Sal and the rookies, $5,000, mood 62, game 1` — names `['Big Sal', 'Dee', 'Marco Two-Mops', 'Lil Ricky']`; Sal `level === 3`, specialties `['plumbing']`, quirks include `'hums'`; Marco quirks include `'speedDemon'`; every system 1; exactly 3 stands worn including SEC 104's bath; `money === 5000`; `mood === 62`; `game === 0`.
  - `each game gets its pressure` — `gameSim` for game 0 and 2 → `pressure` 1 and 1.3, crowd 1 and 1.2.
  - `endGame pays the whole crew and banks the revenue` — `s.sittingOut = [dee]`; play out; `r.wages === Σ wage(m) over all 4`; `s.money === 5000 + sim.revenue − r.wages`; `r.bank === s.money`; `s.game === 1`.
  - `endGame cashes in and tells it` — bank Dee `SPECIALTY_XP` plumbing before the play-out → after: Dee's specialty is plumbing and `r.stories` includes `'DEE IS A PLUMBER NOW'`.
  - `mood carries: +12 toward 60` — after play-out set `sim.mood` to 30 / 55 / 70 before `endGame` (three fresh seasons) → `s.mood` 42 / 60 / 70; the next `gameSim(s).mood` equals it.
  - `relocation ends the season early` (Review Focus 2) — force `sim.phase`/mood to relocation (`sim.mood = 0` then tick once) → `r.relocated`, `r.seasonOver`, `s.over`, `results.length === 1`; `gameSim(s)` throws.
  - `three games and done` — three play-outs → `s.over`, `results.length === 3`.
  - `a trained staffer sits out exactly one game and keeps everything` (Review Focus 3) — bank Sal 5 plumbing xp, `sittingOut = [sal]` → `gameSim` crew excludes him; after `endGame` he is back in the next `gameSim(s).staff` with the same lv, xp, specialties and quirks.
  - `a stand that turns failing makes a story` — infra wear SEC 104 bath `worn`, mark it `bigSeen` → story `THE 104 BATHROOMS ARE FAILING`.
  - `pickStories: heaviest four, newest first` — 6 stories with weights 2,5,4,3,5,2 (seq 0–5) → the texts of seq 4,3,2,1 in that order.

- [ ] **Step 2: Run to verify they fail**

Run: `npm test`
Expected: FAIL — `./season.ts` not found, `wearAfterGame` not exported.

- [ ] **Step 3: Implement the interfaces above.**

- [ ] **Step 4: Verify**

Run: `npm test && npm run typecheck`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/sim/season.ts src/sim/season.test.ts src/sim/infra.ts src/sim/infra.test.ts src/sim/kinds.ts src/sim/quirks.ts src/ui/hud.ts
git commit -m "feat(sim): a three-game season settles wages, growth, wear, mood and stories"
```

---

### Task 3: The break and its work orders

**Files:**
- Create: `src/sim/economy.ts`, `src/sim/break.ts`, `src/sim/break.test.ts`

**Interfaces:**
- Consumes: `Season`, `SEASON` (Task 2); `makeStaff`, `nameFor`, `LEVEL_XP`, `SPECIALTY_XP` from `staff.ts`.
- Produces (in `economy.ts`, all *(start)* — the spec's prices ×4, because a game banks ~$30k and the spec's prices would let you buy everything):
  - `COST = { hireGeneralist: 2400, hireSpecialist: { 2: 10000, 3: 16000 }, train: 3200, patch: { worn: 2000, failing: 3600 }, upgrade: { 2: 16000, 3: 32000 } }`
  - `TRAIN_XP = 4`
  - `ORDER_SLOTS = 3`, `BENCH_MAX = 6`
- Produces (in `break.ts`):
  - `interface Candidate { member: StaffMember; cost: number }`
  - `type Order = { kind: 'hire'; candidate: number } | { kind: 'train'; staff: StaffMember; xp: XpKind } | { kind: 'patch'; facility: number } | { kind: 'upgrade'; system: System }`
  - `type Refusal = 'slots' | 'money' | 'bench' | 'dup' | 'lastActive' | 'maxed' | 'good'`
  - `interface Break { season: Season; board: Candidate[]; orders: Order[] }`
  - `openBreak(s: Season): Break` — board from `mulberry32(gameSeed(s) * 13 + 5)`: two generalists (Lv1, xp 0, cost `hireGeneralist`) and one specialist (kind from plumbing/grills/taps/netting; Lv2 or Lv3 with even odds; xp in that kind = `max(SPECIALTY_XP, LEVEL_XP[lv − 1])`, cashed in so the specialty and level show; cost `hireSpecialist[lv]`); each with exactly one quirk from `['hums', 'loudmouth', 'superstitious', 'speedDemon']`; names from `nameFor`, unique against the crew and each other; `postId: 'STAFF'`.
  - `orderCost(b, o): number`; `spent(b): number`; `available(b): number` = `season.money − spent(b)`
  - `canOrder(b, o): true | Refusal` — `slots` when 3 orders already; `money` when `orderCost > available`; `bench` when crew + hires ≥ `BENCH_MAX`; `dup` for the same candidate, stand, system or trainee twice; `lastActive` when training would leave no active staffer (crew minus trainees); `maxed` for an upgrade at Lv3; `good` for patching a good stand.
  - `addOrder(b, o): true | Refusal` (adds only on `true`); `cancelOrder(b, index): void` (refund = it just leaves the list)
  - `release(b, m): boolean` — immediate, free; refused (false) if he is the last staffer who would be active; drops any pending order that names him (Review Focus 1)
  - `projectedWear(b, facility): Wear`; `projectedSystem(b, system): SysLevel` — what the stadium will be after the orders
  - `closeBreak(b): void` — charges `spent(b)`; hires join `season.crew` (posted at STAFF); trainees get `bankXp(+TRAIN_XP)` and join `season.sittingOut`; patched stands → good; upgrades +1.

- [ ] **Step 1: Write the failing tests** in `src/sim/break.test.ts` (season from `newSeason(1)` with `s.game = 1`, `s.money = 40000` unless stated):
  - `the board: two Lv1 generalists and one Lv2–3 specialist, each with one hire quirk` — seeds 1–20: exactly 2 candidates at level 1 with no specialty and cost `COST.hireGeneralist`; 1 at level 2 or 3 with one specialty and cost `COST.hireSpecialist[level]`; every `quirks.length === 1` from the hire list; no name repeats the crew or another candidate.
  - `three slots` — three orders accepted, the fourth refused `'slots'`.
  - `money binds and nothing is charged on refusal` (Review Focus 4) — `s.money = 2000`: patch a worn stand ok; upgrade refused `'money'`; `available(b) === 0`; `s.money = −500`: every order refused `'money'`.
  - `cancel refunds` — add, cancel → `spent(b) === 0`, slot free.
  - `one order per candidate, stand, system and trainee` → `'dup'`.
  - `patch needs wear, upgrade stops at Lv3` → `'good'`, `'maxed'`.
  - `the bench caps at 6` — crew of 5 + one hire ok, second hire `'bench'`.
  - `someone has to play` — training all four refuses the fourth `'lastActive'`; releasing down to one active refuses the last.
  - `releasing drops his pending orders` (Review Focus 1) — train Dee, release Dee → orders empty, `spent === 0`, Dee not in crew.
  - `closeBreak applies every order` — one hire, one train (Marco, netting), one patch (SEC 104 bath), then a second break with one upgrade (plumbing): crew grows by 1 with the hire posted at STAFF; Marco `xp.netting` +`TRAIN_XP` and in `sittingOut`; the stand good; plumbing 2; money down by exactly the summed costs.
  - `projected state previews the orders` — after a patch order, `projectedWear` good while `season.infra.wear` is still worn.

- [ ] **Step 2: Run to verify they fail**

Run: `npm test`
Expected: FAIL — `./break.ts` not found.

- [ ] **Step 3: Implement `economy.ts` and `break.ts`.**

- [ ] **Step 4: Verify**

Run: `npm test && npm run typecheck`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src/sim/economy.ts src/sim/break.ts src/sim/break.test.ts
git commit -m "feat(sim): the break: hiring board and three work orders"
```

---

### Task 4: Season balance and the growth retune

**Files:**
- Create: `scripts/season.ts`
- Modify: `src/sim/bots.ts` (`breakBot`), `src/sim/staff.ts` (`LEVEL_XP`, `SPECIALTY_XP`, `SECOND_SPECIALTY`, `WAGE`), `src/sim/economy.ts`, `src/sim/infra.ts` (`WEAR_RULE`), `src/sim/presets.ts`, and every test that hard-codes those numbers
- Test: the existing suites, `scripts/season.ts`, `scripts/balance.ts`

**Interfaces:**
- Consumes: everything from Tasks 1–3.
- Produces: `breakBot(b: Break, strategy: 'none' | 'patch' | 'hire' | 'upgrade' | 'spender'): void` — `none` orders nothing; `patch` patches the worst stands first; `hire` hires the specialist if affordable, else a generalist, then patches; `upgrade` upgrades the lowest system, then patches; `spender` each slot orders the priciest order it can afford.

- [ ] **Step 1: Make the tests number-free.** Rewrite every test that hard-codes a growth number to use the constants (`LEVEL_XP[1]` for "banks his next level", `SPECIALTY_XP` for "a specialty", `SECOND_SPECIALTY.xp`, `TRAIN_XP`), and give presets their xp from the constants (Big Sal `plumbing: LEVEL_XP[2]`; Coach Bev Lv4 with grills specialty and no netting specialty; Tiny Lv2) so they keep their levels when the numbers move.

Run: `npm test`
Expected: all pass with today's numbers.

- [ ] **Step 2: Write `scripts/season.ts`** — 8 seeds × break strategies `none | patch | hire | upgrade | spender`, game-day bot `nearest`; a season = `newSeason(seed)`, then per game `gameSim` → `start` → `botAct` loop → `endGame` → (if not over) `openBreak` + `breakBot` + `closeBreak`. Print one row per strategy (mood at the end of each game, relocations, levels gained, specialties formed, bank after each game). Exit non-zero unless all of these PASS:
  - `S1 after game 1, the median staffer has banked at most 1 level` (counted before cash-in)
  - `S2 a generalist specializes during the season in >=6/8 seasons` (`none`)
  - `S3 after game 1, at most half the generalists have a specialty in >=6/8 seasons` (`none`)
  - `S4 money binds: after game 1, spender could not afford its first choice in every slot in >=6/8 seasons`
  - `S5 investing pays: mean end mood of game 3 for patch and for upgrade > none`
  - `S6 pressure bites: none's mean end mood of game 3 < game 1`
  - `S7 not buyable: a maxed stadium (systems Lv3, stands good, 6 staff) at game-3 pressure gets >=50% of the median problems of rookies' game 1`
  - `S8 wear: after game 1, the median number of stands that dropped a step is 2–5`

Run: `node scripts/season.ts`
Expected: S1 and S3 FAIL with today's numbers (one busy game banks 2–3 levels and a specialty).

- [ ] **Step 3: Retune** until S1–S8 PASS, moving only these, starting from: `LEVEL_XP = [0, 10, 25, 45, 75]`, `SPECIALTY_XP = 12`, `SECOND_SPECIALTY = { level: 4, xp: 20 }`, `TRAIN_XP = 8`, `WAGE` ×1.5 `[600, 900, 1350, 1950, 2700]` (the spec's 10–15% of revenue), `WEAR_RULE.served`, and the `COST` table. Record the final values and the table in the commit message.

- [ ] **Step 4: Verify**

Run: `npm test && npm run typecheck && node scripts/balance.ts && node scripts/season.ts`
Expected: all tests pass; balance 6/6 PASS; season S1–S8 PASS.

- [ ] **Step 5: Commit**

```bash
git add scripts/season.ts src/sim/bots.ts src/sim/staff.ts src/sim/economy.ts src/sim/infra.ts src/sim/presets.ts src/**/*.test.ts scripts/balance.ts
git commit -m "feat(balance): season checks and a growth/economy retune for between-game growth"
```

---

### Task 5: Season screens: intro, report, wrap-up

**Files:**
- Modify: `src/main.ts`, `src/ui/hud.ts`, `scripts/play.mjs`

**Interfaces:**
- Consumes: `newSeason`, `gameSim`, `endGame`, `pickStories`, `GameReport` (Task 2); `openBreak`, `closeBreak` (Task 3).
- Produces:
  - `Screen` gains `'intro' | 'report' | 'break' | 'summary'`.
  - URL: default = season mode (`?seed=` sets the season seed). `?mode=presets` = today's single-game flow (presets screen, final card, SAME GAME, NEW CREW), unchanged.
  - `__game.season` (the live `Season`), `__game.report` (the `GameReport` the report screen draws) and `__game.brk` (the open `Break` or null) for the checks.
- Screens (cel-style canvas cards, same panel/tab/button helpers as the final card):
  - **Intro:** tab `SEASON #<seed>`, line `THREE HOME GAMES. KEEP THE FANS.`, the four starters as chips, button `START SEASON` → posting for game 1.
  - **Posting/play:** unchanged, plus `GAME <n> OF 3` on the posting screen.
  - **Report** (replaces the final card in season mode, after the same final-whistle delay): tab `GAME <n> FINAL`, score line, stars, lines `REVENUE`, `WAGES`, `BANK`, then up to 4 story lines; button `TO THE BREAK` (games 1–2) or `SEASON WRAP-UP` (game 3 or relocated). On relocation the vans scene plays first, then the report says `RELOCATED` under the tab.
  - **Break:** a placeholder in this task: money, `GAME <n> OF 3 NEXT`, and `KICK OFF` (→ `closeBreak`, `gameSim`, posting). Task 6 builds the real screen.
  - **Wrap-up:** tab `SEASON WRAP-UP`, one row per game played (`GAME 1` + stars, or `RELOCATED`), then the crew lined up (name, level pips, specialty title or `GENERALIST`, their newest story or a quirk story), button `RUN IT BACK` → a new season with a new seed → intro.
  - Both report and wrap-up keep their button(s) on screen down to 375×548 (give up story/crew rows before buttons, like `finalLayout`).

- [ ] **Step 1: Write play check (l)** in `scripts/play.mjs`, its own page at 375×812, `?seed=5&speed=6`: tap START SEASON; for each game: PLAY BALL, fast-forward with `ffwd` to the whistle, wait for `screen === 'report'`, check `__game.report.wages` and `.bank` match the season (`results` and `money`), tap the report button; at the break tap KICK OFF. Expect after game 3: `screen === 'summary'` with 3 game rows; tap RUN IT BACK → `screen === 'intro'`, `season.game === 0`, `money === 5000`, `mood === 62`, a different seed. A second pass with mood pinned to 0 in game 1 (Review Focus 2) → report says RELOCATED, then summary with 1 game row. Also add `&mode=presets` to every existing check URL (a–k) that uses the presets screen or the final card.

- [ ] **Step 2: Run to verify it fails**

Run: `npm run build && node scripts/play.mjs`
Expected: (l) FAIL (no START SEASON); (a)–(k) PASS.

- [ ] **Step 3: Implement the season flow and the three screens.**

- [ ] **Step 4: Verify**

Run: `npm test && npm run typecheck && npm run build && node scripts/play.mjs --shots`
Expected: every check PASS. Read the intro, report (×3, one relocated) and wrap-up screenshots at 375×812 and 375×548: nothing clipped, buttons on screen.

- [ ] **Step 5: Commit**

```bash
git add src/main.ts src/ui/hud.ts scripts/play.mjs
git commit -m "feat(ui): season intro, game report and wrap-up"
```

---

### Task 6: The break screen

**Files:**
- Modify: `src/ui/hud.ts`, `src/main.ts`, `src/render/stadium.ts` (only if stand hit-testing needs a helper), `scripts/play.mjs`

**Interfaces:**
- Consumes: Task 3's `Break` API (`canOrder`, `addOrder`, `cancelOrder`, `release`, `projectedWear`, `projectedSystem`, `available`, `orderCost`), `wage`, `QUIRKS`.
- Layout at 375×812, top to bottom, all canvas:
  - **Top:** `BREAK · GAME <n> OF 3 NEXT`, money available (counts down as orders are added), the fan-mood bar at next game's starting mood, three order slots (empty slot outlined; a filled slot shows an icon, a two-word label like `PATCH 104` / `TRAIN DEE` / `HIRE SAL` / `PLUMBING 2`, and its cost; tap a filled slot → cancel).
  - **Middle:** the 3D stadium in its cutaway view with `projectedWear` on every stand (staff figures hidden). Tap a worn or failing stand → patch order; a stand with a pending patch shows a check badge.
  - **Bottom:** the bench, one token per crew member (sitting-out trainees dimmed with `SITS OUT`), and two buttons `HIRE` and `UPGRADES`, and `KICK OFF`.
  - **Staff card** (tap a token): name, level pips, specialty, wage, a bar per xp kind (labelled with the kind's icon), each quirk with its name and `QUIRKS[q].story`; buttons `TRAIN` (then pick a kind: plumbing, grills, taps, netting, service) and `RELEASE` (second tap `SURE?` within 2 s confirms); `CLOSE`.
  - **Hiring board:** the 3 candidates as cards (level pips, specialty or `GENERALIST`, quirk name + story, cost); tap a card → hire order. **Upgrades panel:** the 4 systems with level pips and next cost; tap → upgrade order.
  - Anything `canOrder` refuses is greyed with its reason in one word (`NO CASH`, `FULL`, `BENCH FULL`, `MAXED`); tapping a greyed thing does nothing but a bonk sound.
  - Taps act once: ignore taps during the 160 ms button squash, as the other screens do (Review Focus 5).

- [ ] **Step 1: Write play check (m)** on its own page (`?seed=5&speed=6`, 375×812), driven by taps at the HUD's exposed rects (expose `hud.slotRects`, `hud.standHits`, `hud.benchTokens`, `hud.panelHits` the way `crewChips` is exposed): reach the first break; set `__game.season.money` to a known amount; tap a worn stand → one patch order and money down by its cost; open HIRE, tap the cheapest candidate → hire order; open a staff card, TRAIN → service → train order; a 4th order is refused and greyed; tap slot 1 → cancelled and refunded; double-tap KICK OFF → exactly one transition to posting, with the hire on the bench and the trainee absent. Also at 375×548 the break's three slots, bench and KICK OFF are all on screen.

- [ ] **Step 2: Run to verify it fails**

Run: `npm run build && node scripts/play.mjs`
Expected: (m) FAIL; everything else PASS.

- [ ] **Step 3: Implement the break screen.**

- [ ] **Step 4: Verify**

Run: `npm test && npm run typecheck && npm run build && node scripts/play.mjs --shots`
Expected: every check PASS. Read the break, staff card, hiring board and upgrades screenshots at 375×812 and 375×548.

- [ ] **Step 5: Commit**

```bash
git add src/ui/hud.ts src/main.ts src/render/stadium.ts scripts/play.mjs
git commit -m "feat(ui): the break screen: work orders, staff cards, hiring and upgrades"
```

---

### Task 7: Verify, review and publish

**Files:**
- Modify: `VERIFY-REPORT.markdown`

- [ ] **Step 1: Full verification**

Run: `npm test && npm run typecheck && node scripts/balance.ts && node scripts/season.ts && npm run build && node scripts/play.mjs --shots`
Expected: all pass. Then the game-design skill's blocking checks at 375×812, as Phase 1 ran them, plus a timed run of one break by script (open → three orders → KICK OFF) to confirm the flow has no dead ends.

- [ ] **Step 2: Update `VERIFY-REPORT.markdown`** with a "Mini-season" section: the season table, the tuned numbers, the play checks, the screenshots read, and warnings.

- [ ] **Step 3: Commit**

```bash
git add VERIFY-REPORT.markdown
git commit -m "chore: verify the mini-season"
```

- [ ] **Step 4: Final whole-branch review** (fresh reviewer, most capable model), one fix pass.

- [ ] **Step 5: Publish (controller).** `get_artifact` on `46fc9106-505a-407a-a082-91cc16a35a95` (it is shared publicly: pass `shared_live: "public"` and `artifact_title: "Stadium Tycoon"`), `list_files`, then `publish_files` with every file in `dist/`, `mode: "replace"`.

- [ ] **Step 6: STOP.** Tell Danny the season is live at the same public link, what to try (a full season; hire after game 1 and see if it pays off; let one stand rot), and ask the spec's success questions: did you hesitate over who to send, did a generalist become a specialist because of where you sent them, can you tell one staffer's story, what would you do differently between games, did each break take under a minute.
