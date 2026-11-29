// Real-input verification with touch events: pick a preset, post the crew, then the drop checks (PASS/FAIL),
// then play the round out dragging staff onto trouble, then the end-of-game checks on a second page.
// `--shots` saves @2x screenshots to /tmp/shots.
import puppeteer from 'puppeteer-core';
const SHOTS = process.argv.includes('--shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const PORTRAIT = { width: 375, height: 812, deviceScaleFactor: SHOTS ? 2 : 1, isMobile: true, hasTouch: true };
let page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.setViewport(PORTRAIT);
await page.goto('http://localhost:4173/?seed=21&speed=6', { waitUntil: 'load' });

const G = (fn, arg) => page.evaluate(fn, arg);
async function until(fn, ms = 10000, arg) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = await G(fn, arg);
    if (v) return v;
    await sleep(100);
  }
  return null;
}
const centre = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const fingerFor = (x, y) => ({ x, y: y + 70 }); // the ghost floats 70 px above the finger
const tagBody = (t) => ({ x: t.x, y: t.y - 30 });
async function tap(p) {
  await page.touchscreen.tap(p.x, p.y);
}
async function drag(from, to, { steps = 6, via, beforeEnd } = {}) {
  await page.touchscreen.touchStart(from.x, from.y);
  let at = from;
  for (const leg of via ? [via, to] : [to]) {
    for (let k = 1; k <= steps; k++) await page.touchscreen.touchMove(at.x + ((leg.x - at.x) * k) / steps, at.y + ((leg.y - at.y) * k) / steps);
    at = leg;
  }
  if (beforeEnd) await beforeEnd();
  await page.touchscreen.touchEnd();
}
// Chrome coalesces pointermoves to animation frames: wait until the page has seen the finger at p.
const settle = (p) => until(({ x, y }) => { const d = window.__game.drag; return !!d && Math.abs(d.x - x) < 1 && Math.abs(d.y - y) < 1; }, 4000, p);
const results = [];
function check(name, ok, detail = '') {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`);
}
const state = () => G(() => {
  const g = window.__game;
  return {
    screen: g.screen, phase: g.sim.phase, t: g.sim.time, mood: g.sim.mood, tags: g.tags, tokens: g.hud.tokens, bench: g.hud.bench,
    posts: g.postScreens().map((p) => ({ ...p })),
    staff: g.sim.staff.map((s) => ({ id: s.id, name: s.name, postId: s.postId, state: s.state, specialties: s.specialties, idle: g.sim.canAssign(s.id) })),
  };
});
// Record every command the page sends the sim.
const spy = () => G(() => {
  const s = window.__game.sim;
  window.__calls = [];
  if (s.__spied) return;
  s.__spied = true;
  for (const k of ['assign', 'moveTo', 'setPost']) {
    const f = s[k].bind(s);
    s[k] = (...a) => { window.__calls.push([k, ...a]); return f(...a); };
  }
});
const calls = () => G(() => window.__calls);
const freeze = () => G(() => { const s = window.__game.sim; s.__tick = s.tick; s.tick = () => {}; }); // an exact compare
const unfreeze = () => G(() => { const s = window.__game.sim; s.tick = s.__tick; delete s.__tick; });
const dragNow = () => G(() => { const d = window.__game.drag; return d && { staffId: d.staffId, x: d.x, y: d.y, target: { ...d.target } }; });
// Move a held touch in steps (Chrome coalesces moves to frames).
async function slide(h, from, to, steps = 6) {
  for (let k = 1; k <= steps; k++) await h.move(from.x + ((to.x - from.x) * k) / steps, from.y + ((to.y - from.y) * k) / steps);
}
// Posts a straight slide can drop on (the finger ends above the bench, so the drag arms), clear of open trouble
// (a tag would win the drop), sorted farthest from `from` first.
const reachablePosts = (s, from, skip) => {
  const open = s.tags.filter((t) => !t.assigned).map(tagBody);
  const ok = (p) => p.id !== skip && p.y + 70 < s.bench.y - 30 && open.every((b) => Math.hypot(b.x - p.x, b.y - p.y) > 120);
  return s.posts.filter(ok).sort((a, b) => Math.hypot(b.x - from.x, b.y - from.y) - Math.hypot(a.x - from.x, a.y - from.y));
};

// ---- (a) presets -> posting -> drag Dee (token 1) to E106 -> PLAY BALL ----
await until(() => window.__game && window.__game.screen === 'presets', 15000);
await sleep(300);
if (SHOTS) await page.screenshot({ path: '/tmp/shots/t10-play-presets.png' });
const presetBtn = await G(() => window.__game.hud.presetButtons[0]);
await tap(centre(presetBtn));
const posting = await until(() => window.__game.screen === 'posting');
let st = await state();
const e106 = st.posts.find((p) => p.id === 'E106');
await drag(centre(st.tokens[1]), fingerFor(e106.x, e106.y));
const posted = await G(() => window.__game.sim.staff[1].postId);
if (SHOTS) await page.screenshot({ path: '/tmp/shots/t10-play-posted.png' });
const playBtn = await G(() => window.__game.hud.button);
await tap(centre(playBtn));
const phase = await until(() => window.__game.screen === 'play' && window.__game.sim.phase, 3000);
check('(a) preset + post + PLAY BALL', !!posting && posted === 'E106' && phase === 'pregame',
  `screen posting=${!!posting}, staff[1].postId=${posted}, phase=${phase}`);

// ---- (c) an idle token dragged onto a far post starts moving ----
await spy();
st = await state();
{
  const who = st.staff.find((s) => s.idle && s.state === 'posted');
  const from = st.posts.find((p) => p.id === who.postId);
  const open = st.tags.filter((t) => !t.assigned).map(tagBody);
  const ok = (p) => p.id !== who.postId && p.y + 70 < 812 && p.y < st.bench.y && open.every((b) => Math.hypot(b.x - p.x, b.y - p.y) > 120);
  const to = st.posts.filter(ok).sort((a, b) => Math.hypot(b.x - from.x, b.y - from.y) - Math.hypot(a.x - from.x, a.y - from.y))[0];
  await drag(centre(st.tokens[who.id]), fingerFor(to.x, to.y));
  const after = await G((id) => ({ state: window.__game.sim.staff[id].state, postId: window.__game.sim.staff[id].postId }), who.id);
  check('(c) drop on a post moves', after.state === 'move' && after.postId === to.id, `${who.name} ${who.postId} -> ${to.id}: state=${after.state}`);
}

// ---- (d) drag out and back onto the bench: nothing in sim.staff changes ----
{
  await freeze();
  await spy();
  st = await state();
  const who = st.staff.find((s) => s.idle);
  const before = await G(() => JSON.stringify(window.__game.sim.staff));
  const from = centre(st.tokens[who.id]);
  const benchSpot = { x: st.bench.x + st.bench.w / 2, y: st.bench.y + 12 + 100 }; // finger low on the bench: ghost over it
  let hint = null;
  await drag(from, benchSpot, { via: { x: from.x, y: from.y - 220 }, beforeEnd: async () => { await settle(benchSpot); hint = await G(() => window.__game.drag?.target.kind); } });
  const after = await G(() => JSON.stringify(window.__game.sim.staff));
  const c = await calls();
  await unfreeze();
  check('(d) release over the bench', before === after && c.length === 0 && hint === 'cancel', `target=${hint}, commands=${c.length}, staff unchanged=${before === after}`);
}

// ---- (b) drag a token onto trouble: that problem's staffId is the token's id ----
const pickTag = (s, preferNearPost) => {
  const open = s.tags.filter((t) => !t.assigned && t.kind !== 'line' && t.y - 30 < s.bench.y);
  if (preferNearPost) {
    const near = open.filter((t) => s.posts.some((p) => Math.hypot(p.x - t.x, p.y - (t.y - 30)) < 56 + 60));
    if (near.length) return near[0];
  }
  return open[0];
};
const waitTrouble = (prefer) => until(() => {
  const g = window.__game;
  return g.tags.some((t) => !t.assigned && t.kind !== 'line') && g.sim.staff.some((s) => g.sim.canAssign(s.id));
}, 20000).then(state).then((s) => ({ s, tag: pickTag(s, prefer) }));
{
  await spy();
  const { s, tag } = await waitTrouble(false);
  const who = s.staff.find((m) => m.idle);
  let eta = null;
  if (tag && who) {
    const body = tagBody(tag);
    await drag(centre(s.tokens[who.id]), fingerFor(body.x, body.y), {
      beforeEnd: async () => {
        await settle(fingerFor(body.x, body.y));
        await sleep(SHOTS ? 1500 : 0); // let the cutaway finish fading in for the screenshot
        eta = await G(() => window.__game.drag?.target);
        if (SHOTS) await page.screenshot({ path: '/tmp/shots/t10-drag.png' });
      },
    });
  }
  const got = tag ? await G((id) => window.__game.sim.problems.find((p) => p.id === id)?.staffId ?? 'gone', tag.id) : 'no tag';
  check('(b) drop on trouble assigns', !!tag && got === who.id, `${who?.name} -> ${tag?.kind} #${tag?.id} (target ${JSON.stringify(eta)}): staffId=${got}`);
}

// ---- (e) the target vanishes mid-drag: release on its old spot does nothing, no error ----
{
  await spy();
  const { s, tag } = await waitTrouble(true);
  const who = s.staff.find((m) => m.idle);
  const errsBefore = errs.length;
  let aimed = null;
  if (tag && who) {
    const body = tagBody(tag);
    await drag(centre(s.tokens[who.id]), fingerFor(body.x, body.y), {
      beforeEnd: async () => {
        await settle(fingerFor(body.x, body.y));
        aimed = await G(() => window.__game.drag?.target);
        await G((id) => window.__game.resolveProblem(id), tag.id);
        await sleep(150); // a few frames with the target gone
      },
    });
  }
  const after = await G((id) => {
    const g = window.__game;
    const m = g.sim.staff[id];
    return { state: m.state, problemId: m.problemId, idle: m.state === 'posted' || m.state === 'move', mine: g.sim.problems.filter((p) => p.staffId === id).length };
  }, who.id);
  const c = await calls();
  const ok = !!tag && aimed?.kind === 'problem' && aimed.id === tag.id && errs.length === errsBefore && c.length === 0 && after.idle && after.problemId == null && after.mine === 0;
  check('(e) target vanishes mid-drag', ok, `aimed=${JSON.stringify(aimed)}, pageerrors=${errs.length - errsBefore}, commands=${c.length}, ${who?.name} state=${after.state}`);
}

// ---- (f) a second finger mid-drag: it neither moves nor ends the drag; the real drag still lands ----
{
  await freeze(); // nothing in the sim changes under the fingers
  await spy();
  st = await state();
  const who = st.staff.find((s) => s.idle);
  const from = st.posts.find((p) => p.id === who.postId);
  const [to] = reachablePosts(st, from, who.postId);
  const other = reachablePosts(st, to, who.postId).find((p) => p.id !== to.id); // far from `to`
  const tok = centre(st.tokens[who.id]);
  const f1 = fingerFor(to.x, to.y);
  const h1 = await page.touchscreen.touchStart(tok.x, tok.y);
  await slide(h1, tok, f1);
  await settle(f1);
  const aimed = await dragNow();
  // a second finger lands on the field, slides over another post, then lifts
  const mid = { x: 187, y: 400 };
  const h2 = await page.touchscreen.touchStart(mid.x, mid.y);
  await slide(h2, mid, fingerFor(other.x, other.y));
  await sleep(300);
  const during = await dragNow();
  await h2.end();
  await sleep(300);
  const afterLift = await dragNow();
  const c0 = (await calls()).length;
  await h1.end();
  await sleep(100);
  const c1 = await calls();
  const after = await G((id) => ({ state: window.__game.sim.staff[id].state, postId: window.__game.sim.staff[id].postId }), who.id);
  await unfreeze();
  const same = (d) => !!d && d.staffId === who.id && Math.abs(d.x - f1.x) < 1 && Math.abs(d.y - f1.y) < 1 && d.target.kind === 'post' && d.target.id === to.id;
  const ok = same(aimed) && same(during) && same(afterLift) && c0 === 0 && c1.length === 1 && c1[0][0] === 'moveTo' && c1[0][1] === who.id && c1[0][2] === to.id && after.postId === to.id;
  check('(f) a second touch mid-drag is ignored', ok,
    `${who.name} -> ${to.id} (2nd finger over ${other.id}): during=${JSON.stringify(during?.target)} @${during?.x.toFixed(0)},${during?.y.toFixed(0)}, ` +
    `after 2nd lifts=${JSON.stringify(afterLift?.target)}, commands before/after release=${c0}/${JSON.stringify(c1)}, state=${after.state} ${after.postId}`);
}

// ---- (g) under the rotate prompt: a held drag released in landscape commits nothing; a tap starts nothing ----
{
  await freeze();
  await spy();
  st = await state();
  const who = st.staff.find((s) => s.idle);
  const from = st.posts.find((p) => p.id === who.postId);
  const [to] = reachablePosts(st, from, who.postId);
  const before = await G(() => JSON.stringify(window.__game.sim.staff));
  const tok = centre(st.tokens[who.id]);
  const f1 = fingerFor(to.x, to.y);
  const h = await page.touchscreen.touchStart(tok.x, tok.y);
  await slide(h, tok, f1);
  await settle(f1);
  const aimed = await dragNow();
  await page.setViewport({ ...PORTRAIT, width: 812, height: 375 });
  await until(() => innerWidth > innerHeight, 4000);
  await sleep(300);
  const held = !!(await dragNow()); // still held when the phone turned (so the release below is what cancels it)
  await h.end();
  await sleep(200);
  const released = await dragNow();
  const lt = await G(() => window.__game.hud.tokens[0]); // where a token sits in the landscape layout
  const h2 = await page.touchscreen.touchStart(lt.x + lt.w / 2, lt.y + lt.h / 2);
  await sleep(200);
  const tapped = await dragNow();
  await h2.end();
  await page.setViewport(PORTRAIT);
  await until(() => innerWidth < innerHeight, 4000);
  await sleep(300);
  const after = await G(() => JSON.stringify(window.__game.sim.staff));
  const c = await calls();
  await unfreeze();
  check('(g) landscape: release cancels, tap ignored', aimed?.target.kind === 'post' && held && !released && !tapped && c.length === 0 && before === after,
    `aimed=${JSON.stringify(aimed?.target)}, held after turning=${held}, drag after release=${!!released}, drag from landscape tap=${!!tapped}, commands=${c.length}, staff unchanged=${before === after}`);
}

// ---- play the round out (one full round by touch) ----
let assigned = 0, tries = 0, toastShot = false;
const kindOf = { geyser: 'plumbing', foam: 'taps', fire: 'grills', gulls: 'netting', cannon: 'cannon', line: 'service' };
while (tries++ < 120) {
  st = await state();
  if (st.screen === 'final' || st.screen === 'relocated') { console.log('INFO ended', st.screen, st.phase, 'mood', st.mood.toFixed(0)); break; }
  const tag = st.tags.find((t) => !t.assigned && t.y - 30 < st.bench.y);
  if (tag) {
    let idx = st.staff.findIndex((s) => s.idle && s.specialties.includes(kindOf[tag.kind]));
    if (idx < 0) idx = st.staff.findIndex((s) => s.idle);
    if (idx >= 0) {
      const body = tagBody(tag);
      await drag(centre(st.tokens[idx]), fingerFor(body.x, body.y), { steps: 4 });
      const after = await G((id) => window.__game.sim.problems.find((p) => p.id === id)?.staffId ?? 'gone', tag.id);
      if (after === idx) assigned++;
    }
  }
  if (SHOTS && !toastShot && st.t > 70) {
    toastShot = true;
    await page.screenshot({ path: '/tmp/shots/t10-play-mid.png' });
  }
  await sleep(700);
}
if (SHOTS) await page.screenshot({ path: '/tmp/shots/t10-play-end.png' });
// NEXT GAME DAY / TRY AGAIN goes back to the presets screen
await sleep(2000);
const endBtn = await G(() => window.__game.hud.button);
const seed0 = await G(() => window.__game.seed);
if (endBtn) await tap(centre(endBtn));
const back = await until(() => window.__game.screen === 'presets', 4000);
console.log('INFO next game day -> presets:', !!back, 'seed', seed0, '->', await G(() => window.__game.seed));
console.log('INFO assigned via touch:', assigned, 'pageerrors:', errs);
await page.close();

// ---- page 2: the end of a game ----
// Test-only fast-forward: pin fan mood so the idle crew can't get the team moved, tick to `t` sim seconds, and drop
// the events on the floor (no flood of toasts). The page's own loop plays the last seconds and the final whistle.
const ffwd = (t) => G((t) => {
  const s = window.__game.sim;
  Object.defineProperty(s, 'mood', { configurable: true, get: () => 70, set: () => {} });
  while (s.time < t && s.phase !== 'final') { s.tick(1 / 30); s.drainEvents(); }
  return { phase: s.phase, time: s.time };
}, t);
page = await browser.newPage();
page.on('pageerror', (e) => errs.push(e.message));
await page.setViewport(PORTRAIT);
await page.goto('http://localhost:4173/?seed=21&preset=deepBench&autostart&speed=6', { waitUntil: 'load' });
await until(() => window.__game && window.__game.screen === 'play', 15000);

// ---- (h) a drag held through the final whistle is dropped at once: no ghost or cutaway over the FINAL card ----
{
  const at = await ffwd(140); // the final whistle is at 166 s: ~4 real s at speed 6 to arm the drag before it
  await spy();
  st = await state();
  const who = st.staff.find((s) => s.idle);
  const tok = centre(st.tokens[who.id]);
  const up = { x: tok.x, y: tok.y - 260 };
  const h = await page.touchscreen.touchStart(tok.x, tok.y);
  await slide(h, tok, up);
  await settle(up);
  const held = !!(await dragNow());
  const heldAt = await G(() => `${window.__game.sim.time.toFixed(1)}s ${window.__game.sim.phase}`);
  const whistle = await until(() => ['final', 'relocated'].includes(window.__game.sim.phase) && { phase: window.__game.sim.phase, drag: !!window.__game.drag }, 20000);
  await until(() => window.__game.cut === 0, 4000);
  const cut = await G(() => window.__game.cut);
  const target = await G((id) => { const m = window.__game.sim.staff[id]; return `${m.state} ${m.postId}`; }, who.id);
  await h.end(); // the finger lifts long after the whistle
  await sleep(200);
  const c = await calls();
  const after = await G((id) => { const m = window.__game.sim.staff[id]; return `${m.state} ${m.postId}`; }, who.id);
  check('(h) the final whistle drops a held drag', held && !!whistle && !whistle.drag && cut === 0 && c.length === 0 && after === target,
    `ffwd to ${at.time.toFixed(1)}s ${at.phase}; held=${held} (checked at ${heldAt}); at ${whistle?.phase}: drag=${whistle?.drag}; cutaway=${cut}; commands after lifting=${c.length}; ${who.name} ${target} -> ${after}`);
}

// ---- (i) SAME GAME, NEW CREW keeps the game day; NEXT GAME DAY rolls a new one ----
{
  const card = await until(() => ['final', 'relocated'].includes(window.__game.screen) && window.__game.hud.altButton && window.__game.screen, 15000);
  const seed = await G(() => window.__game.seed);
  const [b1, b2] = await G(() => [window.__game.hud.button, window.__game.hud.altButton]);
  const gap = b1 && b2 ? b2.y - (b1.y + b1.h) : null;
  if (SHOTS) await page.screenshot({ path: '/tmp/shots/t10-final-buttons.png' });
  if (b2) await tap(centre(b2));
  const same = b2 && await until(() => window.__game.screen === 'presets' && { seed: window.__game.seed, simSeed: window.__game.sim.seed, day: window.__game.hud.gameDay }, 4000);
  await sleep(300);
  if (SHOTS) await page.screenshot({ path: '/tmp/shots/t10-presets-gameday.png' });
  // play it again with another crew, to its end
  const presetBtn = same && await G(() => window.__game.hud.presetButtons[2]);
  if (presetBtn) await tap(centre(presetBtn));
  const posting2 = presetBtn && await until(() => window.__game.screen === 'posting');
  const crew = await G(() => window.__game.hud.crewTitle);
  const money = await G(() => window.__game.hud.shownRevenue); // the counter starts the new game at $0
  if (posting2) await tap(centre(await G(() => window.__game.hud.button)));
  const replay = posting2 && await until(() => window.__game.screen === 'play');
  const replaySeed = await G(() => window.__game.sim.seed);
  if (replay) await ffwd(165);
  const end2 = replay && await until(() => ['final', 'relocated'].includes(window.__game.screen) && window.__game.hud.button, 20000);
  if (end2) await tap(centre(end2));
  const next = end2 && await until(() => window.__game.screen === 'presets' && { seed: window.__game.seed, day: window.__game.hud.gameDay }, 4000);
  const ok = !!card && b1?.h >= 44 && b2?.h >= 44 && gap >= 12 && same?.seed === seed && same.simSeed === seed && same.day === seed &&
    replaySeed === seed && money === 0 && !!next && next.seed !== seed && next.day === next.seed;
  check('(i) SAME GAME, NEW CREW / NEXT GAME DAY', ok,
    `on ${card}: buttons ${b1?.h}px + ${b2?.h}px, ${gap}px apart; same game -> presets seed ${seed} -> ${same?.seed} (GAME DAY #${same?.day}); ` +
    `replayed with ${crew} on seed ${replaySeed} (money counter at posting: $${money}); next game day -> seed ${next?.seed} (GAME DAY #${next?.day})`);
}
await page.close();

// ---- page 3: (j) a clutch level-up plays out: one level, slow-mo during it, normal speed after ----
page = await browser.newPage();
page.on('pageerror', (e) => errs.push(e.message));
await page.setViewport(PORTRAIT);
await page.goto('http://localhost:4173/?seed=7&preset=rookies&autostart&speed=3', { waitUntil: 'load' });
await until(() => window.__game && window.__game.screen === 'play' && ['pregame', 'q1'].includes(window.__game.sim.phase), 15000);
{
  const errsBefore = errs.length;
  // Test-only setup: bank a level for an idle staffer, force the roll, hold the crowd in the danger zone, and hand him a big geyser.
  const setup = await G(() => {
    const s = window.__game.sim;
    const m = s.staff.find((x) => x.state === 'posted' && x.lv < 5);
    const bath = s.facilities.find((f) => f.def.type === 'bath' && f.problemId == null);
    if (!m || !bath) return null;
    m.xp.plumbing += 30;
    s.debugClutchRoll = 0;
    Object.defineProperty(s, 'mood', { configurable: true, get: () => 10, set: () => {} });
    const p = s.debugAddProblem('geyser', bath.def.id, 'big');
    return { id: m.id, name: m.name, lv: m.lv, assigned: s.assign(m.id, p.id) };
  });
  const fired = setup && await until((id) => window.__game.sim.clutchHero === id && { lv: window.__game.sim.staff[id].lv, slow: window.__game.slow, banner: window.__game.hud.bigs[0]?.text }, 30000, setup.id);
  if (SHOTS && fired) await page.screenshot({ path: '/tmp/shots/clutch.png' });
  await G(() => { const s = window.__game.sim; delete s.mood; s.mood = 60; });
  const calm = fired && await until(() => window.__game.slow === 0, 2000);
  check('(j) a clutch level-up plays out', !!setup?.assigned && !!fired && fired.lv === setup.lv + 1 && fired.slow > 0 && fired.banner === 'CLUTCH!' && !!calm && errs.length === errsBefore,
    `${setup?.name} Lv${setup?.lv} -> ${fired ? 'Lv' + fired.lv : 'no clutch'}; slow-mo at fire=${fired?.slow}; banner on screen=${fired?.banner}; back to normal speed=${!!calm}; pageerrors=${errs.length - errsBefore}`);
}
await page.close();

// ---- page 4: (k) the final card keeps its buttons on short phones; the crew shows while it fits ----
page = await browser.newPage();
page.on('pageerror', (e) => errs.push(e.message));
await page.setViewport({ ...PORTRAIT, height: 667 });
await page.goto('http://localhost:4173/?seed=21&preset=deepBench&autostart&speed=6', { waitUntil: 'load' });
await until(() => window.__game && window.__game.screen === 'play', 15000);
{
  await ffwd(150);
  // Test-only: bank some growth and name a clutch hero, so the chips show every state.
  await G(() => {
    const s = window.__game.sim;
    s.staff[0].xp.plumbing += 8; s.staff[1].xp.service += 3; s.staff[2].xp.taps += 6;
    s.clutchHero = 3;
  });
  await until(() => window.__game.screen === 'final' && window.__game.hud.altButton, 30000);
  // 667 = a 375x667 phone's full height; 600 and 548 = the same phone inside Safari's toolbars; 530 = shorter still.
  const want = { 667: 6, 600: 6, 548: 6, 530: 0 };
  const seen = [];
  let ok = true;
  for (const height of [667, 600, 548, 530]) {
    await page.setViewport({ ...PORTRAIT, height });
    await sleep(500);
    const m = await G(() => ({ b: window.__game.hud.button, alt: window.__game.hud.altButton, chips: window.__game.hud.crewChips, h: innerHeight }));
    const onScreen = m.b && m.alt && m.b.y >= 0 && m.alt.y + m.alt.h <= m.h - 8;
    const inside = m.chips.every((c) => c.y >= 0 && c.y + c.h <= m.alt.y && c.h >= 34);
    ok = ok && m.h === height && onScreen && inside && m.chips.length === want[height];
    seen.push(`${height}: ${m.chips.length} chips${m.chips.length ? ` (min ${Math.min(...m.chips.map((c) => c.h))}px)` : ''}, SAME GAME bottom ${m.alt.y + m.alt.h}`);
    if (SHOTS) await page.screenshot({ path: `/tmp/shots/final-crew-${height}.png` });
  }
  check('(k) final card keeps both buttons on short phones, crew while it fits', ok, seen.join('; '));
}
console.log('INFO pageerrors (all pages):', errs);
console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
await browser.close();
