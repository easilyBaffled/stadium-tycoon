import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardLayout, ROW_GAP } from './cardLayout.ts';

// The game report sits under the top HUD; the wrap-up has the screen to itself (only the safe area and its tab above).
const report = { top: 138, safeBottom: 0, head: 222 };
const notchReport = { top: 185, safeBottom: 34, head: 222 };
const wrapUp = { top: 30, safeBottom: 0, head: 134 };
const STORIES = [36, 18, 36, 18]; // two of the four story lines wrap
const CREW = [60, 43, 60, 60, 43, 60]; // six staff, most stories wrapping
const buttonBottom = (L: ReturnType<typeof cardLayout>) => L.buttonY + 29; // the button is 58 tall

test('a tall phone keeps every story line and every staffer', () => {
  assert.equal(cardLayout({ ...report, h: 812, rows: STORIES }).rows.length, 4);
  assert.equal(cardLayout({ ...wrapUp, h: 812, rows: CREW }).rows.length, 6);
});

test('rows stack in order under the head, ROW_GAP apart', () => {
  const L = cardLayout({ ...report, h: 812, rows: STORIES });
  assert.equal(L.rows[0], L.py + report.head);
  for (let i = 1; i < L.rows.length; i++) assert.equal(L.rows[i], L.rows[i - 1] + STORIES[i - 1] + ROW_GAP);
});

test('375x548: the report gives up story lines, the wrap-up gives up staff, the buttons stay', () => {
  const r = cardLayout({ ...report, h: 548, rows: STORIES });
  assert.ok(r.rows.length < 4 && r.rows.length >= 1, `report keeps ${r.rows.length}`);
  assert.ok(buttonBottom(r) <= 548 - 8);
  const w = cardLayout({ ...wrapUp, h: 548, rows: CREW });
  assert.ok(w.rows.length < 6 && w.rows.length >= 3, `wrap-up keeps ${w.rows.length}`);
  assert.ok(buttonBottom(w) <= 548 - 8);
});

test('no rows at all: the head and the button', () => {
  const L = cardLayout({ ...report, h: 812, rows: [] });
  assert.deepEqual(L.rows, []);
  assert.ok(L.buttonY - 29 >= L.py + report.head, 'button under the head');
  assert.equal(L.py + L.ph, L.buttonY + 29 + 16, 'card ends 16 px under the button');
});

test('the button stays on screen and clear of the rows, and the card stays under its top, down to 548 (640 with a notch)', () => {
  for (const [frame, from, sets] of [[report, 548, [STORIES, [18, 18, 18, 18], []]], [notchReport, 640, [STORIES]], [wrapUp, 548, [CREW, CREW.slice(0, 4), [43]]]] as const) {
    for (const rows of sets) {
      for (let h = from; h <= 1000; h += 2) {
        const L = cardLayout({ ...frame, h, rows: [...rows] });
        assert.ok(buttonBottom(L) <= h - frame.safeBottom - 8, `${rows.length} rows at ${h}: button bottom ${buttonBottom(L)}`);
        assert.ok(L.py >= frame.top, `${rows.length} rows at ${h}: card top ${L.py}`);
        assert.ok(L.py + L.ph <= h - frame.safeBottom - 4, `${rows.length} rows at ${h}: card bottom ${L.py + L.ph}`);
        const last = L.rows.length ? L.rows[L.rows.length - 1] + rows[L.rows.length - 1] : L.py + frame.head;
        assert.ok(last + 12 <= L.buttonY - 29, `${rows.length} rows at ${h}: last row ends ${last}, button top ${L.buttonY - 29}`);
      }
    }
  }
});

test('a taller screen never keeps fewer rows', () => {
  for (const [frame, rows] of [[report, STORIES], [wrapUp, CREW]] as const) {
    for (let h = 400; h < 1000; h += 2) {
      const a = cardLayout({ ...frame, h, rows: [...rows] }).rows.length;
      const b = cardLayout({ ...frame, h: h + 2, rows: [...rows] }).rows.length;
      assert.ok(b >= a, `${a} rows at ${h} but ${b} at ${h + 2}`);
    }
  }
});
