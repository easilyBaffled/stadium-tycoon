// Where a season card's parts go (the game report, the wrap-up): a fixed head, a stack of rows, then the button.
// The button always fits: when room runs out the card gives up rows from the end (the report's story lines, the
// wrap-up's crew), the way finalLayout gives up its crew.
export interface CardLayout {
  py: number; // card top
  ph: number; // card height
  rows: number[]; // top of each row the card keeps, in order; the rows after these are dropped
  buttonY: number; // button centre
}

export const ROW_GAP = 6;
const FOOT = { gap: 12, button: 58, margin: 16 }; // last row to card bottom

export function cardLayout(o: { h: number; top: number; safeBottom: number; head: number; rows: number[] }): CardLayout {
  const limit = o.h - o.safeBottom - 4; // lowest the card may reach
  const foot = FOOT.gap + FOOT.button + FOOT.margin;
  const height = (n: number) => o.head + o.rows.slice(0, n).reduce((a, r) => a + r, 0) + Math.max(0, n - 1) * ROW_GAP + foot;
  const place = (ph: number) => Math.max(o.top, o.h / 2 - ph / 2 - 20);
  let n = o.rows.length;
  while (n > 0 && place(height(n)) + height(n) > limit) n--;
  const ph = height(n);
  const py = place(ph);
  const rows: number[] = [];
  let y = py + o.head;
  for (let i = 0; i < n; i++) {
    rows.push(y);
    y += o.rows[i] + ROW_GAP;
  }
  const rowsBottom = n ? y - ROW_GAP : py + o.head;
  return { py, ph, rows, buttonY: rowsBottom + FOOT.gap + FOOT.button / 2 };
}
