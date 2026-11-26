import puppeteer from 'puppeteer-core';
const base = 'http://localhost:4173/';
const shots = JSON.parse(process.argv[2]);
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
for (const s of shots) {
  const page = await browser.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
  page.on('requestfailed', (r) => errs.push('reqfail: ' + r.url()));
  page.on('response', (r) => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await page.setViewport({ width: s.w || 375, height: s.h || 812, deviceScaleFactor: s.dpr || 2, isMobile: true, hasTouch: true });
  await page.goto(base + (s.q || ''), { waitUntil: 'load' });
  await new Promise((r) => setTimeout(r, s.wait || 2500));
  if (s.eval) await page.evaluate(s.eval);
  if (s.wait2) await new Promise((r) => setTimeout(r, s.wait2));
  const info = await page.evaluate(() => {
    const g = window.__game; if (!g) return null;
    const sim = g.sim;
    return { calls: g.info.calls, tris: g.info.tris, frames: g.frames, screen: g.screen, phase: sim.phase, t: sim.time.toFixed(1), mood: sim.mood.toFixed(0), score: sim.score, problems: sim.problems.map(p=>p.kind), rev: sim.revenue, scrollH: document.documentElement.scrollHeight, innerH: innerHeight };
  });
  await page.screenshot({ path: `/tmp/shots/${s.name}.png` });
  console.log(s.name, JSON.stringify(info), errs.slice(0, 6).join(' | '));
  await page.close();
}
await browser.close();
