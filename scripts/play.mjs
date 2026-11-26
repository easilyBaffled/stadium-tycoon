// Real-input verification with touch events: pick a preset, post the crew, then five drop checks (PASS/FAIL),
// then play the round out dragging staff onto trouble. `--shots` saves @2x screenshots to /tmp/shots.
import puppeteer from 'puppeteer-core';
const SHOTS = process.argv.includes('--shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.setViewport({ width: 375, height: 812, deviceScaleFactor: SHOTS ? 2 : 1, isMobile: true, hasTouch: true });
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
  await G(() => { const s = window.__game.sim; s.__tick = s.tick; s.tick = () => {}; }); // freeze the sim for an exact compare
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
  await G(() => { const s = window.__game.sim; s.tick = s.__tick; delete s.__tick; });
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
if (endBtn) await tap(centre(endBtn));
const back = await until(() => window.__game.screen === 'presets', 4000);
console.log('INFO next game day -> presets:', !!back);
console.log('INFO assigned via touch:', assigned, 'pageerrors:', errs);
console.log(`${results.filter(Boolean).length}/${results.length} checks passed`);
await browser.close();
