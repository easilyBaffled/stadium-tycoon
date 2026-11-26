import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ToastQueue, TOAST_DUR, SHOW_GAP, MAX_VISIBLE, type ToastSpec } from './toastQueue.ts';

const five = (): ToastSpec[] => [1, 2, 3, 4, 5].map((n) => ({ text: `T${n}`, color: 0 }));

test('a burst of 5 at t = 0 shows 1 first, never more than 2, one new per 0.8 s', () => {
  const q = new ToastQueue();
  for (const t of five()) q.push(t);
  assert.equal(q.update(0).length, 1);
  for (let i = 0; i < 3; i++) assert.ok(q.update(0.8).length <= 2);
});

test('over 10 s every toast is shown exactly once, none dropped, gaps >= 0.8 s, never > 2 visible', () => {
  const q = new ToastQueue();
  const specs = five();
  for (const t of specs) q.push(t);
  const shows = new Map<ToastSpec, number>();
  const shownAt: number[] = [];
  let prev = new Set<ToastSpec>();
  const dt = 1 / 60;
  for (let time = 0; time <= 10; time += dt) {
    const vis = q.update(dt);
    assert.ok(vis.length <= MAX_VISIBLE, `visible ${vis.length} at ${time.toFixed(2)}`);
    for (const v of vis) {
      if (!prev.has(v)) {
        shows.set(v, (shows.get(v) ?? 0) + 1);
        shownAt.push(time);
      }
    }
    prev = new Set(vis);
  }
  for (const s of specs) assert.equal(shows.get(s), 1, `${s.text} shown ${shows.get(s) ?? 0} times`);
  for (let i = 1; i < shownAt.length; i++) assert.ok(shownAt[i] - shownAt[i - 1] >= SHOW_GAP - 1e-6, `gap ${i}`);
  assert.equal(q.update(0).length, 0);
});

test('a toast stays up for its dur (default 1.8 s)', () => {
  assert.equal(TOAST_DUR, 1.8);
  const q = new ToastQueue();
  const a: ToastSpec = { text: 'A', color: 0 };
  const b: ToastSpec = { text: 'B', color: 0, dur: 0.5 };
  q.push(b);
  q.update(0);
  assert.deepEqual(q.update(0.4), [b]);
  assert.deepEqual(q.update(0.2), []);
  q.push(a);
  q.update(0.3); // 0.9 s since the last show: a goes up now
  assert.deepEqual(q.update(1.7), [a]);
  assert.deepEqual(q.update(0.2), []);
});

test('clear empties the visible and the waiting toasts', () => {
  const q = new ToastQueue();
  for (const t of five()) q.push(t);
  q.update(0);
  q.clear();
  assert.equal(q.update(5).length, 0);
});
