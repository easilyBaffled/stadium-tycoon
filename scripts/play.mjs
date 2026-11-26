// Real-input verification: tap the start button, then drag staff onto trouble with touch events.
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.setViewport({ width: 375, height: 812, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await page.goto('http://localhost:4173/?seed=21&speed=6', { waitUntil: 'load' });
await new Promise((r) => setTimeout(r, 2500));
const btn = await page.evaluate(() => window.__game.hud.button || null);
console.log('title button', btn);
await page.touchscreen.tap(btn.x + btn.w / 2, btn.y + btn.h / 2);
await new Promise((r) => setTimeout(r, 1500));
console.log('after tap', await page.evaluate(() => window.__game.screen + ' ' + window.__game.sim.phase));
let assigned = 0, tries = 0;
const kindOf = { geyser: 'plumbing', foam: 'taps', fire: 'grills', gulls: 'netting', cannon: 'cannon', line: 'service' };
const idle = (s) => s.state === 'posted' || s.state === 'move';
while (tries++ < 60) {
  const st = await page.evaluate(() => {
    const g = window.__game;
    return { phase: g.sim.phase, screen: g.screen, tags: g.tags, tokens: g.hud.tokens,
      staff: g.sim.staff.map((s) => ({ name: s.name, specialties: s.specialties, state: s.state })), mood: g.sim.mood, t: g.sim.time };
  });
  if (st.screen === 'final' || st.screen === 'relocated' || st.phase === 'final') { console.log('ended', st.screen, st.phase, 'mood', st.mood.toFixed(0)); break; }
  const tag = st.tags.find((t) => !t.assigned);
  if (tag) {
    let idx = st.staff.findIndex((s) => s.specialties.includes(kindOf[tag.kind]) && idle(s));
    if (idx < 0) idx = st.staff.findIndex(idle);
    if (idx >= 0) {
      const tk = st.tokens[idx];
      const sx = tk.x + tk.w / 2, sy = tk.y + tk.h / 2;
      const tx = tag.x, ty = tag.y - 30 + 70; // finger sits 70px below the ghost
      await page.touchscreen.touchStart(sx, sy);
      for (let k = 1; k <= 4; k++) await page.touchscreen.touchMove(sx + (tx - sx) * k / 4, sy + (ty - sy) * k / 4);
      if (tries === 1) await page.screenshot({ path: '/tmp/shots/dragging.png' });
      await page.touchscreen.touchEnd();
      const after = await page.evaluate((id) => window.__game.sim.problems.find((p) => p.id === id)?.staffId ?? 'gone', tag.id);
      if (after !== null) assigned++;
      console.log('t', st.t.toFixed(0), 'drag', st.staff[idx].name, '->', tag.kind, 'result staff', after);
    }
  }
  await new Promise((r) => setTimeout(r, 1200));
}
console.log('assigned via touch:', assigned, 'errors:', errs);
await browser.close();
