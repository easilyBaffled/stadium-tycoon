// Real-input verification with touch events. Pages 1-4 run the single-game flow (?mode=presets): pick a preset, post
// the crew, then the drop checks (PASS/FAIL), then play the round out dragging staff onto trouble, then the
// end-of-game checks. Page 5 plays the default flow, a three-game season, by taps (check l). Page 6 works a break by
// taps (check m).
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
await page.goto('http://localhost:4173/?mode=presets&seed=21&speed=6', { waitUntil: 'load' });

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
// A fresh screen or card ignores taps for a moment (main.ts, tapGate). A deliberate tap waits for the page to take taps
// again, as a person reading the new screen would; only the double taps below land inside that moment.
const tapsOpen = () => until(() => !window.__game || window.__game.tapsOpen !== false, 3000);
async function tap(p) {
  await tapsOpen();
  await page.touchscreen.tap(p.x, p.y);
}
// A double tap at human speed, `gap` ms apart. Puppeteer's taps land ~500 ms apart here, or in one frame when sent
// together, so the two taps are dispatched in the page as touch pointer events on the HUD canvas. The second tap lands
// where the first did, or on `second`: a spot, or 'button' for the centre of the screen's main button as drawn when it
// lands (where KICK OFF or RUN IT BACK is by then). Returns the screen each tap landed on, and where.
async function doubleTap(first, gap, second = first) {
  await tapsOpen();
  return G(({ first, gap, second }) => new Promise((done) => {
    const el = document.getElementById('hud');
    const landed = [];
    const once = (spot) => {
      const b = window.__game.hud.button;
      const p = spot === 'button' ? b && { x: b.x + b.w / 2, y: b.y + b.h / 2 } : spot;
      landed.push({ screen: window.__game.screen, at: p });
      if (p) ['pointerdown', 'pointerup'].forEach((type) => el.dispatchEvent(new PointerEvent(type, {
        pointerId: 77, pointerType: 'touch', isPrimary: true, clientX: p.x, clientY: p.y, bubbles: true, cancelable: true,
      })));
    };
    once(first);
    setTimeout(() => { once(second); done(landed); }, gap);
  }), { first, gap, second });
}
// From now on, keep every screen the page shows in window.__screens (one entry per change; the first is the current).
const watchScreens = () => G(() => {
  window.__screens = [window.__game.screen];
  if (window.__watching) return;
  window.__watching = true;
  const watch = () => { const s = window.__game.screen; if (window.__screens.at(-1) !== s) window.__screens.push(s); requestAnimationFrame(watch); };
  requestAnimationFrame(watch);
});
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
await page.goto('http://localhost:4173/?mode=presets&seed=21&preset=deepBench&autostart&speed=6', { waitUntil: 'load' });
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
await page.goto('http://localhost:4173/?mode=presets&seed=7&preset=rookies&autostart&speed=3', { waitUntil: 'load' });
await until(() => window.__game && window.__game.screen === 'play' && ['pregame', 'q1'].includes(window.__game.sim.phase), 15000);
{
  const errsBefore = errs.length;
  // Test-only setup: bank a level for an idle staffer, force the roll, hold the crowd in the danger zone, and hand him a big geyser.
  const setup = await G(() => {
    const s = window.__game.sim;
    const m = s.staff.find((x) => x.state === 'posted' && x.lv < 5);
    const bath = s.facilities.find((f) => f.def.type === 'bath' && f.problemId == null);
    if (!m || !bath) return null;
    m.xp.plumbing += 400; // enough for any starter's next level (Big Sal is Lv3, and levels cost more since the eight-game retune)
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
await page.goto('http://localhost:4173/?mode=presets&seed=21&preset=deepBench&autostart&speed=6', { waitUntil: 'load' });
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
await page.close();

// ---- page 5: (l) a season by taps: the intro, eight games each with a report (and a break after games 1-7), the
// wrap-up and RUN IT BACK; then a season that relocates in game 2 (Review Focus 1). Every TO THE BREAK and SEASON
// WRAP-UP is double-tapped 250 ms apart, the second tap on the next screen's button (KICK OFF, RUN IT BACK): one screen
// change, and the new screen stays. With --shots the season screens are saved at 375x812 and 375x548. ----
page = await browser.newPage();
page.on('pageerror', (e) => errs.push(e.message));
await page.setViewport(PORTRAIT);
await page.goto('http://localhost:4173/?seed=5&speed=6', { waitUntil: 'load' });
{
  const SHORT = { ...PORTRAIT, height: 548 };
  const drawn = () => G(() => window.__game.hud.texts ?? []); // every string the HUD drew last frame
  const says = async (...want) => { const t = await drawn(); return want.every((s) => t.includes(s)); };
  const tapButton = async () => { const b = await G(() => window.__game.hud.button); if (b) await tap(centre(b)); return !!b; };
  // The card's button is a real tap target fully on screen, and every row the card shows sits above it.
  const fits = () => G(() => {
    const h = window.__game.hud, b = h.button;
    const rows = [...(h.crewChips ?? []), ...(h.storyRows ?? []), ...(h.gameRows ?? [])];
    return !!b && b.h >= 44 && b.y >= 0 && b.y + b.h <= innerHeight - 8 && rows.every((r) => r.y >= 0 && r.y + r.h <= b.y);
  });
  const rowCounts = () => G(() => { const h = window.__game.hud; return `${h.storyRows?.length ?? 0} stories/${h.gameRows?.length ?? 0} games/${h.crewChips?.length ?? 0} crew`; });
  // Read the screen at 375x812 and 375x548 (a 375x667 phone inside Safari's toolbars).
  async function bothSizes(name) {
    const seen = [];
    let ok = true;
    for (const vp of [PORTRAIT, SHORT]) {
      await page.setViewport(vp);
      await sleep(400);
      const f = await fits();
      ok = ok && f;
      seen.push(`${vp.height}:${f ? 'fits' : 'CLIPPED'} (${await rowCounts()})`);
      if (SHOTS) await page.screenshot({ path: `/tmp/shots/season-${name}-${vp.height}.png` });
    }
    await page.setViewport(PORTRAIT);
    await sleep(200);
    return { ok, seen: seen.join(' ') };
  }
  const seasonNow = () => G(() => {
    const s = window.__game.season;
    return s && { seed: s.seed, game: s.game, money: s.money, mood: s.mood, over: s.over, results: s.results.length, crew: s.crew.map((m) => `${m.name} Lv${m.lv}`).join(', ') };
  });
  const clean = (s, seedBefore) => !!s && s.game === 0 && s.money === 5000 && s.mood === 62 && !s.over && s.results === 0 && s.seed !== seedBefore &&
    s.crew === 'Big Sal Lv3, Dee Lv1, Marco Two-Mops Lv1, Lil Ricky Lv1';
  // The card's button double-tapped 250 ms apart at viewport `vp`, the second tap on the next screen's button as drawn
  // when it lands; then a second to see what stuck: the screens shown, the break's orders. Back to 375x812 after.
  async function doubleTapButton(vp) {
    await page.setViewport(vp);
    await sleep(400);
    await watchScreens();
    const [, second] = await doubleTap(centre(await G(() => window.__game.hud.button)), 250, 'button');
    await sleep(1000);
    const after = await G(() => ({ screens: window.__screens.join(' > '), screen: window.__game.screen, orders: window.__game.brk?.orders.length ?? null }));
    await page.setViewport(PORTRAIT);
    await sleep(200);
    // `on`: the second tap did land on the next screen's button (else the case proves nothing)
    return { ...after, on: second.screen !== 'report' && !!second.at, second: `on ${second.screen}${second.at ? '' : ' (no button)'}` };
  }

  const errsBefore = errs.length;
  const intro = await until(() => window.__game && window.__game.screen === 'intro', 15000);
  if (!intro) {
    const at = await G(() => window.__game && window.__game.screen);
    check('(l) a full season: intro, reports, breaks, wrap-up, RUN IT BACK', false, `no START SEASON: screen is ${at}`);
    check('(l) a season that relocates in game 2 ends at the wrap-up', false, 'no START SEASON');
  } else {
    // ---- pass 1: eight games ----
    const log = [];
    let ok = true;
    const need = (cond, what) => { if (!cond) ok = false; log.push(`${cond ? '' : 'FAIL '}${what}`); };
    const N = await G(() => window.__game.fixMood.length); // SEASON.games, read from the build
    const s0 = await seasonNow();
    const introFit = await bothSizes('intro');
    need(await says('SEASON #5', 'EIGHT HOME GAMES. KEEP THE FANS.', 'START SEASON') && (await G(() => window.__game.hud.crewChips.length)) === 4 && introFit.ok,
      `intro SEASON #${s0.seed}, 4 starters, ${introFit.seen}`);
    await tapButton();
    for (let g = 0; g < N; g++) {
      const posting = await until(() => window.__game.screen === 'posting', 4000);
      await sleep(150);
      // From game 3 the posting screen says what a small fix pays (the same table the sim pays from); games 1-2 say nothing.
      const small = await G((g) => window.__game.fixMood[g].small, g);
      const expect = g >= 2 ? `FANS EXPECT MORE: FIXES +${small}` : null;
      const more = (await drawn()).filter((t) => t.includes('FANS EXPECT MORE'));
      need(!!posting && await says(`GAME ${g + 1} OF ${N}`) && (expect ? more.length === 1 && more[0] === expect : more.length === 0),
        `game ${g + 1} posting says GAME ${g + 1} OF ${N}, ${expect ? `"${expect}"` : 'no FANS EXPECT MORE'} (drew [${more}])`);
      await tapButton(); // PLAY BALL
      const playing = await until(() => window.__game.screen === 'play', 3000);
      if (playing) await ffwd(160); // the page's own loop plays the whistle (166 s), so endGame runs as in a real game
      const rep = await until(() => window.__game.screen === 'report' && window.__game.report, 20000);
      const s = await seasonNow();
      const res = await G((g) => window.__game.season.results[g], g);
      const label = g < N - 1 ? 'TO THE BREAK' : 'SEASON WRAP-UP';
      const copy = await says(`GAME ${g + 1} FINAL`, 'REVENUE', 'WAGES', 'BANK', label);
      const fit = rep ? await bothSizes(`report-${g + 1}`) : { ok: false, seen: '' };
      need(!!rep && rep.game === g && !rep.relocated && rep.wages === res?.wages && rep.bank === s.money && copy && fit.ok,
        `game ${g + 1} report: ${rep?.stars} stars, revenue $${rep?.revenue}, wages $${rep?.wages} (season ${res?.wages}), bank $${rep?.bank} (season ${s.money}), ` +
        `${rep?.stories.length} stories, "${label}" ${copy ? 'shown' : 'MISSING'}, ${fit.seen}`);
      // TO THE BREAK (game 1 at 375x548, the rest at 375x812) or SEASON WRAP-UP (game 8, 375x812), double-tapped
      const vp = g === 0 ? SHORT : PORTRAIT;
      const dt = await doubleTapButton(vp);
      if (g < N - 1) {
        need(dt.on && dt.screens === 'report > break' && dt.screen === 'break' && dt.orders === 0,
          `TO THE BREAK double-tapped 250 ms apart at 375x${vp.height}, 2nd tap ${dt.second} at KICK OFF: screens ${dt.screens}, now ${dt.screen}, break orders ${dt.orders}`);
        const brk = dt.screen === 'break' && await until(() => window.__game.screen === 'break' && !!window.__game.brk, 4000);
        need(!!brk && await says(`GAME ${g + 2} OF ${N} NEXT`, 'KICK OFF'), `break before game ${g + 2}`);
        if (brk) {
          await tapButton(); // KICK OFF
          const kicked = await until((n) => window.__game.screen === 'posting' && window.__game.brk === null && window.__game.season.game === n, 4000, g + 1);
          need(!!kicked, `KICK OFF -> game ${g + 2} posting`);
        }
      } else {
        const held = await seasonNow();
        need(dt.on && dt.screens === 'report > summary' && dt.screen === 'summary' && held.seed === s.seed && held.results === N && held.over,
          `SEASON WRAP-UP double-tapped 250 ms apart at 375x${vp.height}, 2nd tap ${dt.second} at RUN IT BACK: screens ${dt.screens}, now ${dt.screen}, season #${s.seed} -> #${held.seed} with ${held.results} results`);
      }
    }
    const sum = await until(() => window.__game.screen === 'summary' && window.__game.hud.gameRows.length, 4000);
    const sumCopy = await says('SEASON WRAP-UP', ...Array.from({ length: N }, (_, i) => `G${i + 1}`), 'RUN IT BACK');
    const sumFit = sum ? await bothSizes('wrapup') : { ok: false, seen: '' };
    need(sum === N && sumCopy && sumFit.ok, `wrap-up: ${sum} grid cells (want ${N}), ${sumFit.seen}`);
    const before = await seasonNow();
    if (sum) await tapButton(); // RUN IT BACK (with no wrap-up up, the button there is another screen's)
    const fresh = await until(() => window.__game.screen === 'intro', 4000) && await seasonNow();
    need(clean(fresh, before.seed) && await says(`SEASON #${fresh.seed}`), `RUN IT BACK: season #${before.seed} -> #${fresh?.seed}, game ${fresh?.game}, $${fresh?.money}, mood ${fresh?.mood}, ${fresh?.crew}`);
    check('(l) a full season: intro, reports, breaks, wrap-up, RUN IT BACK', ok && errs.length === errsBefore, log.join('; ') + `; pageerrors=${errs.length - errsBefore}`);

    // ---- pass 2: game 1 played, then fan mood pinned to 0 in game 2: the vans, a RELOCATED report, no break, a
    // two-cell wrap-up (G1 and RELOCATED) ----
    log.length = 0;
    ok = true;
    let sawBreak = false;
    await tapButton(); // START SEASON
    await until(() => window.__game.screen === 'posting', 4000);
    await tapButton(); // PLAY BALL
    if (await until(() => window.__game.screen === 'play', 3000)) await ffwd(160);
    await until(() => window.__game.screen === 'report' && window.__game.report, 20000);
    await sleep(500);
    await tapButton(); // TO THE BREAK
    await until(() => window.__game.screen === 'break' && !!window.__game.brk, 4000);
    await sleep(500);
    await tapButton(); // KICK OFF
    await until((n) => window.__game.screen === 'posting' && window.__game.season.game === n, 4000, 1);
    await sleep(500);
    await tapButton(); // PLAY BALL, game 2
    const playing = await until(() => window.__game.screen === 'play', 3000);
    if (playing) await G(() => Object.defineProperty(window.__game.sim, 'mood', { configurable: true, get: () => 0, set: () => {} }));
    const vans = await until(() => window.__game.screen === 'relocated', 5000);
    const rep = await until(() => { const g = window.__game; if (g.screen === 'break') return 'break'; return g.screen === 'report' && g.report; }, 15000);
    sawBreak = rep === 'break';
    const fit = rep && !sawBreak ? await bothSizes('report-relocated') : { ok: false, seen: '' };
    need(!!vans && !sawBreak && rep?.game === 1 && rep?.relocated && rep.seasonOver && await says('GAME 2 FINAL', 'RELOCATED', 'SEASON WRAP-UP') && fit.ok,
      `vans=${!!vans}, report game ${rep?.game + 1} relocated=${rep?.relocated} seasonOver=${rep?.seasonOver}, ${fit.seen}`);
    const s2 = await seasonNow();
    const dt = await doubleTapButton(SHORT); // SEASON WRAP-UP, double-tapped at 375x548
    const held = await seasonNow();
    need(dt.on && dt.screens === 'report > summary' && dt.screen === 'summary' && held.seed === s2.seed && held.results === 2 && held.over,
      `SEASON WRAP-UP double-tapped 250 ms apart at 375x548, 2nd tap ${dt.second} at RUN IT BACK: screens ${dt.screens}, now ${dt.screen}, season #${s2.seed} -> #${held.seed} with ${held.results} results`);
    const sum2 = await until(() => { const g = window.__game; if (g.screen === 'break') return 'break'; return g.screen === 'summary' && g.hud.gameRows.length; }, 4000);
    sawBreak = sawBreak || sum2 === 'break';
    const brk = await G(() => window.__game.brk);
    if (SHOTS && sum2 === 2) await page.screenshot({ path: '/tmp/shots/season-wrapup-relocated-812.png' });
    const cellOrder = await G(() => window.__game.hud.texts.filter((t) => t === 'G1' || t === 'G2' || t === 'RELOCATED').join(','));
    need(sum2 === 2 && brk === null && cellOrder === 'G1,RELOCATED' && !(await says('G3')) && await says('RUN IT BACK'),
      `wrap-up: ${sum2} grid cell(s) [${cellOrder}], break opened=${sawBreak || brk !== null}`);
    const before2 = await seasonNow();
    if (sum2 === 2) await tapButton(); // RUN IT BACK
    const fresh2 = await until(() => window.__game.screen === 'intro', 4000) && await seasonNow();
    need(clean(fresh2, before2.seed), `RUN IT BACK: season #${before2.seed} -> #${fresh2?.seed}, game ${fresh2?.game}, $${fresh2?.money}, mood ${fresh2?.mood}, results ${fresh2?.results}, ${fresh2?.crew}`);
    check('(l) a season that relocates in game 2 ends at the wrap-up', ok && errs.length === errsBefore, log.join('; ') + `; pageerrors=${errs.length - errsBefore}`);
  }
}
await page.close();

// ---- page 5b: (n) a long, rich season at 375x548 (Review Focus 2): eight results with mixed stars, a six-person crew with
// long stories, $214,550 in the bank. The report (mid-season, then the last game) and the wrap-up keep their buttons on
// screen and every grid cell and crew row inside the card. With --shots: report-rich-548.png, wrapup-8-548.png. ----
page = await browser.newPage();
page.on('pageerror', (e) => errs.push(e.message));
await page.setViewport({ ...PORTRAIT, height: 548 });
await page.goto('http://localhost:4173/?seed=5&speed=6', { waitUntil: 'load' });
{
  const errsBefore = errs.length;
  const log = [];
  let ok = true;
  const need = (cond, what) => { if (!cond) ok = false; log.push(`${cond ? '' : 'FAIL '}${what}`); };
  const says = async (...want) => { const t = await G(() => window.__game.hud.texts ?? []); return want.every((s) => t.includes(s)); };
  const tapButton = async () => { const b = await G(() => window.__game.hud.button); if (b) await tap(centre(b)); return !!b; };
  const geometry = () => G(() => {
    const h = window.__game.hud, b = h.button, rows = [...(h.storyRows ?? []), ...(h.gameRows ?? []), ...(h.crewChips ?? [])];
    return { b, rows, vh: innerHeight, cells: h.gameRows?.length ?? 0, crew: h.crewChips?.length ?? 0, stories: h.storyRows?.length ?? 0 };
  });
  const buttonOk = (m) => !!m.b && m.b.h >= 44 && m.b.x >= 0 && m.b.x + m.b.w <= 375 && m.b.y >= 0 && m.b.y + m.b.h <= m.vh - 8;
  const rowsOk = (m) => m.rows.every((r) => r.x >= 0 && r.x + r.w <= 375 && r.y >= 0 && r.y + r.h <= m.b.y);

  await until(() => window.__game && window.__game.screen === 'intro', 15000);
  await tapButton(); // START SEASON
  await until(() => window.__game.screen === 'posting', 4000);
  await tapButton(); // PLAY BALL
  if (await until(() => window.__game.screen === 'play', 3000)) await ffwd(160);
  const rep = await until(() => window.__game.screen === 'report' && window.__game.report, 20000);
  if (!rep) need(false, `no report: screen ${await G(() => window.__game.screen)}`);
  else {
    // Build the rich season through the debug object, the way the other checks reach their screens.
    await G(() => {
      const g = window.__game, s = g.season;
      const names = ['BIG SAL', 'DEE', 'MARCO TWO-MOPS', 'LIL RICKY', 'PROFESSOR SPLASH-ZONE', 'CAPTAIN NOODLE-ARMS'];
      while (s.crew.length < 6) s.crew.push(structuredClone(s.crew[s.crew.length - 1]));
      s.crew.forEach((m, i) => { m.id = 100 + i; m.name = names[i]; });
      const stars = [3, 2, 3, 1, 2, 3, 0, 2];
      s.results = stars.map((n) => ({ stars: n, revenue: 4200, wages: 1800, endMood: 60, relocated: false }));
      s.stories = s.crew.map((m, i) => ({
        text: `${m.name} SAVED THE LEFT FIELD GRILL FROM A GREASE FIRE AND TWO ANGRY SEAGULLS DURING THE BIG SECOND HALF RUSH`,
        weight: 5, staff: m.name, game: 7 - (i % 3), seq: 200 + i,
      }));
      s.money = 214550;
      s.game = 7;
      const r = g.report;
      r.game = 7; r.stars = 3; r.revenue = 123456; r.wages = 18400; r.bank = 214550;
      r.stories = s.stories.slice(0, 4).map((x) => x.text);
      r.seasonOver = false;
    });
    await sleep(500);
    const m1 = await geometry();
    if (SHOTS) await page.screenshot({ path: '/tmp/shots/report-rich-548.png' });
    need(buttonOk(m1) && rowsOk(m1) && await says('GAME 8 FINAL', '$214,550', 'TO THE BREAK'),
      `report at 375x548: button ${JSON.stringify(m1.b)}, ${m1.stories} story rows, vh ${m1.vh}`);
    await G(() => { window.__game.report.seasonOver = true; window.__game.season.over = true; });
    await sleep(300);
    const m2 = await geometry();
    need(buttonOk(m2) && rowsOk(m2) && await says('SEASON WRAP-UP'), `last report at 375x548: button ${JSON.stringify(m2.b)}, ${m2.stories} story rows`);
    // The wrap-up
    await G(() => { window.__game.screen = 'summary'; });
    await sleep(700);
    const m3 = await geometry();
    if (SHOTS) await page.screenshot({ path: '/tmp/shots/wrapup-8-548.png' });
    const cells = await says(...Array.from({ length: 8 }, (_, i) => `G${i + 1}`), 'SEASON WRAP-UP', 'RUN IT BACK');
    need(buttonOk(m3) && rowsOk(m3) && m3.cells === 8 && cells && m3.crew >= 1,
      `wrap-up at 375x548: ${m3.cells} grid cells, ${m3.crew} of 6 crew rows kept, button ${JSON.stringify(m3.b)}, vh ${m3.vh}`);
    // 812: the whole crew fits
    await page.setViewport(PORTRAIT);
    await sleep(500);
    const m4 = await geometry();
    if (SHOTS) await page.screenshot({ path: '/tmp/shots/wrapup-8-812.png' });
    need(buttonOk(m4) && rowsOk(m4) && m4.cells === 8 && m4.crew === 6, `wrap-up at 375x812: ${m4.cells} grid cells, ${m4.crew} crew rows`);
  }
  check('(n) a long rich season: report and wrap-up keep their buttons and rows on screen at 375x548', ok && errs.length === errsBefore, log.join('; ') + `; pageerrors=${errs.length - errsBefore}`);
}
await page.close();

// ---- page 6: (m) the break screen by taps: a patch, a hire, a training order, a 4th order refused, a cancel and
// refund, money that can't pay greys every order, rapid double taps act once (also where a card opens or closes under
// the finger: CLOSE over a stand, a token's name under TRAIN / RELEASE), and KICK OFF lands the orders. The break,
// staff card, hiring board and upgrades are read at 375x812 and 375x548 (--shots saves them). ----
page = await browser.newPage();
page.on('pageerror', (e) => errs.push(e.message));
await page.setViewport(PORTRAIT);
await page.goto('http://localhost:4173/?seed=5&speed=6', { waitUntil: 'load' });
{
  const SHORT = { ...PORTRAIT, height: 548 };
  const errsBefore = errs.length;
  const log = [];
  let ok = true;
  const need = (cond, what) => { if (!cond) ok = false; log.push(`${cond ? '' : 'FAIL '}${what}`); };
  const says = async (...want) => { const t = await G(() => window.__game.hud.texts ?? []); return want.every((s) => t.includes(s)); };
  const tapButton = async () => { const b = await G(() => window.__game.hud.button); if (b) await tap(centre(b)); return !!b; };
  const hud = () => G(() => {
    const h = window.__game.hud;
    return { slots: h.slotRects, stands: h.standHits, tokens: h.benchTokens, panel: h.panelHits, button: h.button, vh: innerHeight };
  });
  const orders = () => G(() => (window.__game.brk?.orders ?? []).map((o) => `${o.kind}:${o.facility ?? o.candidate ?? o.system ?? `${o.staff.name}/${o.xp}`}`));
  const avail = () => G(() => window.__game.available);
  const byId = (list, id) => (list ?? []).find((r) => r.id === id);
  const settled = () => sleep(400); // the 160 ms squash, then a few frames
  // Every rect fully on screen (8 px clear of the bottom) and a real tap target.
  const onScreen = (rs, vh) => rs.length > 0 && rs.every((r) => r.x >= 0 && r.x + r.w <= 375 && r.y >= 0 && r.y + r.h <= vh - 8 && r.h >= 44 && r.w >= 44);
  // Read the screen at both sizes: what's tappable fits (and passes `extra`, if given), and (--shots) a screenshot.
  async function bothSizes(name, rects, extra) {
    const seen = [];
    let fit = true;
    for (const vp of [PORTRAIT, SHORT]) {
      await page.setViewport(vp);
      await sleep(400);
      const h = await hud();
      const rs = rects(h);
      const more = extra ? await extra(h) : { ok: true, note: '' };
      const f = onScreen(rs, h.vh) && more.ok;
      fit = fit && f;
      seen.push(`${vp.height}:${f ? 'fits' : 'CLIPPED'}${more.note}`);
      if (SHOTS) await page.screenshot({ path: `/tmp/shots/break-${name}-${vp.height}.png` });
    }
    await page.setViewport(PORTRAIT);
    await sleep(300);
    return { fit, seen: seen.join(' ') };
  }
  const tapId = async (id) => { const r = byId((await hud()).panel, id); if (r) await tap(centre(r)); return !!r; };
  const inside = (r, p) => !!r && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

  // ---- to the first break ----
  await until(() => window.__game && window.__game.screen === 'intro', 15000);
  await tapButton(); // START SEASON
  await until(() => window.__game.screen === 'posting', 4000);
  await tapButton(); // PLAY BALL
  if (await until(() => window.__game.screen === 'play', 3000)) await ffwd(160);
  await until(() => window.__game.screen === 'report', 20000);
  const reportTrouble = await G(() => window.__game.troubleShown);
  await tapButton(); // TO THE BREAK
  const opened = await until(() => window.__game.screen === 'break' && !!window.__game.brk && window.__game.hud.slotRects?.length === 3, 4000);
  if (!opened) {
    need(false, `no break screen with three slots: screen ${await G(() => window.__game.screen)}, slotRects ${JSON.stringify(await G(() => window.__game.hud.slotRects ?? null))}`);
  } else {
    await sleep(600);
    // The finished game's trouble (smoke, gulls, geysers) is gone from the break.
    const brkTrouble = await G(() => window.__game.troubleShown);
    need(reportTrouble > 0 && brkTrouble === 0, `trouble effects: ${reportTrouble} behind the report, ${brkTrouble} at the break`);
    let h = await hud();
    const fresh = (await orders()).length === 0 && h.stands.length === 12 && h.tokens.length === 4 && await says('GAME 2 OF 8 NEXT', 'KICK OFF', 'HIRE', 'UPGRADES');
    // The stand targets: one for every stand that needs work, each 44x44 or bigger (onScreen), none overlapping another
    // or the slots, tokens and buttons.
    const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const standsFit = async (x) => {
      const worn = await G(() => window.__game.season.infra.wear.flatMap((w, i) => (w === 'good' ? [] : [i])));
      const ui = [...x.slots, ...x.tokens, x.button, ...x.panel];
      const ok = worn.every((f) => x.stands.some((t) => t.facility === f)) &&
        x.stands.every((a) => x.stands.every((b) => a === b || !overlap(a, b)) && ui.every((u) => !overlap(a, u)));
      return { ok, note: ` (${x.stands.length} stand targets, min ${Math.min(...x.stands.map((t) => Math.min(t.w, t.h)))}px)` };
    };
    const main = await bothSizes('main', (x) => [...x.slots, ...x.tokens, x.button, byId(x.panel, 'hire'), byId(x.panel, 'upgrades'), ...x.stands].filter(Boolean), standsFit);
    need(fresh && main.fit, `break opens empty: 3 slots, 12 stands, 4 tokens, HIRE/UPGRADES/KICK OFF; slots, bench, buttons and stand targets ${main.seen}`);

    // ---- double taps 250 ms apart where a card closes or opens under the finger (sent in the page: doubleTap) ----
    // CLOSE on a staff card, at 375x812 and 375x548, aimed where it covers a worn stand's badge if it covers one: the
    // card closes and no stand order is placed.
    await G(() => { window.__game.season.money = 20000; }); // enough for a stray patch to go in
    const meet = (a, b) => {
      const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
      return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
    };
    for (const vp of [PORTRAIT, SHORT]) {
      await page.setViewport(vp);
      await sleep(400);
      h = await hud();
      await tap(centre(h.tokens[0]));
      await settled();
      h = await hud();
      const close = byId(h.panel, 'close');
      const under = close && h.stands.find((s) => s.wear !== 'good' && !s.off && overlap(s, close));
      if (close) await doubleTap(centre(under ? meet(close, under) : close), 250);
      await settled();
      const panel = await G(() => window.__game.hud.brkView?.panel);
      const o = await orders();
      need(!!close && panel === 'none' && o.length === 0,
        `CLOSE double-tapped 250 ms apart at 375x${vp.height} (over stand ${under ? under.facility : 'none'}): card ${panel === 'none' ? 'closed' : panel}, orders [${o}]`);
    }
    // At 375x548 an open card's TRAIN / RELEASE row covers the tokens' names: a token double-tapped on its name opens
    // its card, and the second tap neither opens TRAIN's picker nor arms SURE?.
    await page.setViewport(SHORT);
    await sleep(400);
    h = await hud();
    const names = await G(() => window.__game.season.crew.map((m) => m.name));
    for (const i of [0, h.tokens.length - 1]) {
      const r = h.tokens[i];
      const spot = { x: r.x + r.w / 2, y: r.y + r.h + 22 }; // the token's name
      await doubleTap(spot, 250);
      await sleep(300);
      const v = await G(() => { const v = window.__game.hud.brkView; return { panel: v.panel, staff: v.staff?.name, picking: v.picking, sure: v.sure }; });
      const card = (await hud()).panel;
      const on = ['train', 'release'].find((id) => inside(byId(card, id), spot)); // what the second tap landed on
      need(v.panel === 'staff' && v.staff === names[i] && !v.picking && v.sure === 0 && !!on,
        `token ${i} double-tapped 250 ms apart on its name at 375x548 (under ${on ? on.toUpperCase() : 'neither TRAIN nor RELEASE'}): ` +
        `${v.panel === 'staff' ? `${v.staff}'s card` : `card ${v.panel}`}, picker ${v.picking ? 'OPEN' : 'shut'}, ${v.sure > 0 ? 'SURE? ARMED' : 'no SURE?'}`);
      await tapId('close');
      await settled();
    }
    const kept = await G(() => window.__game.season.crew.map((m) => m.name));
    need((await orders()).length === 0 && kept.join() === names.join(), `after the double taps: orders [${await orders()}], crew [${kept}]`);
    await page.setViewport(PORTRAIT);
    await sleep(300);

    // ---- the bank under zero: every order greyed NO CASH, a tap orders nothing ----
    await G(() => { window.__game.season.money = -500; });
    await sleep(200);
    h = await hud();
    const worn = h.stands.filter((s) => s.wear !== 'good');
    const greyStands = worn.length > 0 && worn.every((s) => s.off === 'NO CASH');
    await tap(centre(worn[0]));
    await settled();
    await tapId('hire');
    await settled();
    h = await hud();
    const greyCards = [0, 1, 2].every((i) => byId(h.panel, `cand:${i}`)?.off === 'NO CASH');
    await tap(centre(byId(h.panel, 'cand:0')));
    await settled();
    await tapId('upgrades');
    await settled();
    h = await hud();
    const greySys = ['plumbing', 'grills', 'taps', 'netting'].every((s) => byId(h.panel, `sys:${s}`)?.off === 'NO CASH');
    await tap(centre(byId(h.panel, 'sys:plumbing')));
    await settled();
    const brokeOrders = (await orders()).length;
    need(greyStands && greyCards && greySys && brokeOrders === 0 && (await avail()) === -500 && await says('NO CASH'),
      `bank -$500: ${worn.length} worn stands, hire cards and upgrades greyed NO CASH (${greyStands}/${greyCards}/${greySys}); taps ordered ${brokeOrders}, available ${await avail()}`);
    await tapId('upgrades'); // UPGRADES again closes the panel
    await settled();

    // ---- a patch: one order, money down by its cost ----
    const M = 20000;
    await G((m) => { window.__game.season.money = m; }, M);
    await sleep(200);
    h = await hud();
    const stand = h.stands.find((s) => s.wear !== 'good' && !s.off);
    await tap(centre(stand));
    await settled();
    const patchCost = await G((f) => window.__game.cost({ kind: 'patch', facility: f }), stand.facility);
    let o = await orders();
    h = await hud();
    const badge = !!h.stands.find((s) => s.facility === stand.facility)?.ordered;
    need(o.length === 1 && o[0] === `patch:${stand.facility}` && (await avail()) === M - patchCost && badge,
      `patch stand ${stand.facility} (${stand.wear}): orders [${o}], available $${M} -> $${await avail()} (cost $${patchCost}), check badge ${badge}`);
    await sleep(900); // the money counter counts down to the new amount
    need(await says(`$${(M - patchCost).toLocaleString('en-US')}`), `money shows $${(M - patchCost).toLocaleString('en-US')}`);

    // ---- HIRE: the cheapest candidate, double-tapped 250 ms apart: one hire order ----
    await tapId('hire');
    await settled();
    const board = await G(() => window.__game.brk.board.map((c) => ({ name: c.member.name, cost: c.cost })));
    const cheap = board.reduce((b, c, i) => (c.cost < board[b].cost ? i : b), 0);
    const hireFit = await bothSizes('hire', (x) => (x.panel ?? []).filter((r) => r.id.startsWith('cand:') || r.id === 'close'));
    h = await hud();
    await doubleTap(centre(byId(h.panel, `cand:${cheap}`)), 250);
    await settled();
    o = await orders();
    h = await hud();
    const hireCopy = await says('GENERALIST');
    need(o.length === 2 && o[1] === `hire:${cheap}` && (await avail()) === M - patchCost - board[cheap].cost && byId(h.panel, `cand:${cheap}`)?.ordered && hireCopy && hireFit.fit,
      `hire ${board[cheap].name} ($${board[cheap].cost}, double-tapped 250 ms apart): orders [${o}], available $${await avail()}; board ${hireFit.seen}`);
    await tapId('close');
    await settled();

    // ---- a staff card: TRAIN -> SERVICE ----
    const crew = await G(() => window.__game.season.crew.map((m) => m.name));
    const trainee = crew[1];
    h = await hud();
    await tap(centre(h.tokens[1]));
    await settled();
    const cardFit = await bothSizes('staff', (x) => (x.panel ?? []).filter((r) => ['train', 'release', 'close'].includes(r.id)));
    const cardCopy = await says(trainee.toUpperCase(), 'TRAIN', 'RELEASE', 'CLOSE');
    await tapId('train');
    await settled();
    const kinds = ['plumbing', 'grills', 'taps', 'netting', 'service'];
    const pickFit = await bothSizes('train', (x) => (x.panel ?? []).filter((r) => r.id.startsWith('kind:')));
    h = await hud();
    const picker = kinds.every((k) => byId(h.panel, `kind:${k}`)) && !byId(h.panel, 'kind:cannon');
    await tapId('kind:service');
    await settled();
    o = await orders();
    const trainCost = await G((n) => window.__game.cost({ kind: 'train', staff: window.__game.season.crew.find((m) => m.name === n), xp: 'service' }), trainee);
    need(cardCopy && picker && o.length === 3 && o[2] === `train:${trainee}/service` && (await avail()) === M - patchCost - board[cheap].cost - trainCost && cardFit.fit && pickFit.fit,
      `${trainee}'s card (${cardFit.seen}), TRAIN picker plumbing/grills/taps/netting/service (${pickFit.seen}) -> orders [${o}], available $${await avail()}`);
    await tapId('close');
    await settled();
    need(await says('SITS OUT'), `${trainee}'s token says SITS OUT`);

    // ---- a 4th order is refused and greyed FULL; a tap orders nothing ----
    h = await hud();
    const other = h.stands.find((s) => s.wear !== 'good' && !s.ordered);
    const standFull = other?.off === 'FULL';
    if (other) await tap(centre(other));
    await settled();
    const fullPop = await says('FULL');
    await tapId('upgrades');
    await settled();
    const upFit = await bothSizes('upgrades', (x) => (x.panel ?? []).filter((r) => r.id.startsWith('sys:') || r.id === 'close'));
    h = await hud();
    const sysFull = ['plumbing', 'grills', 'taps', 'netting'].every((s) => byId(h.panel, `sys:${s}`)?.off === 'FULL');
    await tap(centre(byId(h.panel, 'sys:taps')));
    await settled();
    o = await orders();
    const after3 = await avail();
    need(standFull && fullPop && sysFull && o.length === 3 && after3 === M - patchCost - board[cheap].cost - trainCost && upFit.fit,
      `4th order: stand ${other?.facility} greyed ${other?.off}, pop FULL ${fullPop}, upgrades greyed FULL ${sysFull} (${upFit.seen}); orders ${o.length}, available $${after3}`);
    await tapId('close');
    await settled();

    // ---- slot 1, double-tapped 250 ms apart: the patch is cancelled and refunded, and the hire that slides into slot 1
    // stays ----
    h = await hud();
    await doubleTap(centre(h.slots[0]), 250);
    await settled();
    o = await orders();
    need(o.length === 2 && o[0] === `hire:${cheap}` && o[1] === `train:${trainee}/service` && (await avail()) === after3 + patchCost,
      `slot 1 double-tapped 250 ms apart: orders [${o}], available $${after3} -> $${await avail()} (+$${patchCost})`);

    // ---- KICK OFF, double-tapped 80 ms apart: one transition to posting, the hire on the bench, the trainee sitting out ----
    await watchScreens();
    h = await hud();
    await doubleTap(centre(h.button), 80);
    const posting = await until(() => window.__game.screen === 'posting', 4000);
    const postTrouble = await G(() => window.__game.troubleShown);
    await sleep(800);
    const end = await G(() => ({
      screens: window.__screens, screen: window.__game.screen, game: window.__game.season.game, brk: window.__game.brk,
      staff: window.__game.sim.staff.map((m) => m.name), out: window.__game.season.sittingOut.map((m) => m.name),
    }));
    const hired = board[cheap].name;
    need(!!posting && end.screens.join('>') === 'break>posting' && end.screen === 'posting' && end.game === 1 && end.brk === null &&
      end.staff.includes(hired) && !end.staff.includes(trainee) && end.out.includes(trainee) && postTrouble === 0,
      `KICK OFF double-tapped 80 ms apart: screens ${end.screens.join(' > ')}, game ${end.game + 1} posting, crew [${end.staff}], sitting out [${end.out}], trouble effects ${postTrouble}`);
  }
  check('(m) the break screen: orders, staff card, hiring, upgrades, refusals and double taps', ok && errs.length === errsBefore, log.join('; ') + `; pageerrors=${errs.length - errsBefore}`);
}
console.log('INFO pageerrors (all pages):', errs);
console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
await browser.close();
