import { test } from 'node:test';
import assert from 'node:assert/strict';
import { finalLayout } from './finalLayout.ts';

const phone = { topBottom: 114, safeBottom: 0 }; // no notch
const notch = { topBottom: 161, safeBottom: 34 }; // notch + home indicator
const altBottom = (L: ReturnType<typeof finalLayout>) => L.altY + 24; // SAME GAME button is 48 tall

test('a tall phone gets the full card with roomy chips', () => {
  const L = finalLayout({ ...phone, h: 812, staff: 6 });
  assert.equal(L.tier, 'full'); assert.equal(L.chipH, 42);
});
test('375x667 with 6 staff: full card, chips shrink to fit', () => {
  const L = finalLayout({ ...phone, h: 667, staff: 6 });
  assert.equal(L.tier, 'full'); assert.equal(L.chipH, 35);
});
test('Safari-short 548 with 6 staff: drops the stat lines, keeps the crew', () => {
  const L = finalLayout({ ...phone, h: 548, staff: 6 });
  assert.equal(L.tier, 'compact'); assert.ok(L.chipH >= 34);
  assert.ok(altBottom(L) <= 548 - 8);
});
test('Safari-short 548 with 4 staff: compact too', () => {
  assert.equal(finalLayout({ ...phone, h: 548, staff: 4 }).tier, 'compact');
});
test('530 with 6 staff: drops the crew, keeps the buttons (the pre-crew card, which needs 522)', () => {
  const L = finalLayout({ ...phone, h: 530, staff: 6 });
  assert.equal(L.tier, 'bare'); assert.ok(altBottom(L) <= 530 - 8);
});
test('both buttons stay on screen for every crew size, down to 530 px (640 with a notch)', () => {
  for (const [frame, from] of [[phone, 530], [notch, 640]] as const) {
    for (let staff = 1; staff <= 6; staff++) {
      for (let h = from; h <= 1000; h += 2) {
        const L = finalLayout({ ...frame, h, staff });
        assert.ok(altBottom(L) <= h - frame.safeBottom - 8, `${staff} staff at ${h}: SAME GAME bottom ${altBottom(L)}`);
        assert.ok(L.py >= frame.topBottom + 10, `${staff} staff at ${h}: card top under the top HUD`);
        if (L.tier !== 'bare') assert.ok(L.chipH >= 34 && L.chipH <= 42, `${staff} staff at ${h}: chip ${L.chipH}`);
      }
    }
  }
});
test('a taller screen never gets a sparser card (full > compact > bare)', () => {
  const rank = { bare: 0, compact: 1, full: 2 } as const;
  for (let staff = 1; staff <= 6; staff++) {
    for (let h = 400; h < 1000; h += 2) {
      const a = finalLayout({ ...phone, h, staff }).tier;
      const b = finalLayout({ ...phone, h: h + 2, staff }).tier;
      assert.ok(rank[b] >= rank[a], `${staff} staff: ${a} at ${h} but ${b} at ${h + 2}`);
    }
  }
});
