// The break screen's frame on a portrait phone, and what its order slots say. Top: the title, the fan mood and the
// money, three order slots. Bottom: the bench and its buttons (HIRE, UPGRADES, KICK OFF). Between them the stage:
// the stadium in its cutaway, where an open card (staff card, hiring board, upgrades) also goes.
import { FACILITIES } from '../sim/layout.ts';
import type { Break, Order, Refusal } from '../sim/break.ts';
import type { StaffMember } from '../sim/staff.ts';

export interface Box { x: number; y: number; w: number; h: number }

export const BREAK = { title: 44, mood: 32, slot: 58, kick: 58, button: 48, gap: 8 } as const;

export interface BreakLayout {
  title: Box;
  mood: Box;
  money: Box;
  slots: Box[];
  stage: { top: number; bottom: number }; // the stadium's room
  bench: Box; // the bench panel's body; its STAFF tab straddles the top edge
  token: { y: number; w: number; h: number };
  hire: Box;
  upgrades: Box;
  kickoff: Box;
  card: { top: number; bottom: number }; // an open card's body; its tab and CLOSE straddle the top edge
}

export function breakLayout(o: { w: number; h: number; safeTop: number; safeBottom: number }): BreakLayout {
  const g = BREAK.gap;
  const W = Math.min(o.w - 16, 400);
  const x0 = (o.w - W) / 2;
  const y0 = o.safeTop + g;
  const title = { x: x0, y: y0, w: W, h: BREAK.title };
  const my = y0 + BREAK.title + g;
  const moneyW = Math.min(124, W * 0.32);
  const mood = { x: x0, y: my, w: W - moneyW - g, h: BREAK.mood };
  const money = { x: x0 + W - moneyW, y: my, w: moneyW, h: BREAK.mood };
  const sy = my + BREAK.mood + g;
  const sw = (W - 2 * g) / 3;
  const slots = [0, 1, 2].map((i) => ({ x: x0 + i * (sw + g), y: sy, w: sw, h: BREAK.slot }));
  // bottom up: the buttons, then the bench (its tokens sized like game day's)
  const ky = o.h - o.safeBottom - 12 - BREAK.kick;
  const kickW = Math.round(W * 0.39);
  const hireW = Math.round(W * 0.245);
  const kickoff = { x: x0 + W - kickW, y: ky, w: kickW, h: BREAK.kick };
  const by = ky + (BREAK.kick - BREAK.button) / 2;
  const hire = { x: x0, y: by, w: hireW, h: BREAK.button };
  const upgrades = { x: x0 + hireW + g, y: by, w: W - kickW - hireW - 2 * g, h: BREAK.button };
  const tw = Math.max(44, Math.min(56, (W - 7 * 8) / 6));
  const th = Math.max(44, tw - 6);
  const benchH = Math.ceil(16 + th + 44 + 8); // tab clearance, token, pips, two 14 px lines, padding
  const bench = { x: x0, y: ky - 10 - benchH, w: W, h: benchH };
  const stage = { top: sy + BREAK.slot + 10, bottom: bench.y - 18 };
  return {
    title, mood, money, slots, stage, bench, token: { y: bench.y + 16, w: tw, h: th }, hire, upgrades, kickoff,
    card: { top: stage.top + 22, bottom: ky - 10 },
  };
}

/** The one word shown on (or popped over) anything an order can't be placed on. */
export const REFUSAL_WORD: Record<Refusal, string> = {
  slots: 'FULL', money: 'NO CASH', bench: 'BENCH FULL', maxed: 'MAXED', good: 'GOOD', dup: 'ORDERED', lastActive: 'NEEDED',
};

/** What a staffer is called on a slot, in one word: his first name, without the nickname ("Big Sal" is SAL). */
export function callName(name: string): string {
  const w = name.toUpperCase().split(' ');
  const last = w[w.length - 1];
  return w.length === 1 || last.includes('-') ? w[0] : last;
}

// His call name, unless someone else on the crew or the board answers to it too: then his full name (the one whose
// whole name it is keeps it).
function nameOnSlot(b: Break, m: StaffMember): string {
  const n = callName(m.name);
  if (m.name.toUpperCase() === n) return n;
  const shared = [...b.season.crew, ...b.board.map((c) => c.member)].some((p) => p !== m && callName(p.name) === n);
  return shared ? m.name.toUpperCase() : n;
}

/** A slot's two-word label: PATCH 104, TRAIN DEE, HIRE SAL, PLUMBING 2 (the level the system goes to). */
export function slotLabel(b: Break, o: Order): string {
  switch (o.kind) {
    case 'patch': return `PATCH ${101 + FACILITIES[o.facility].sectionId}`;
    case 'train': return `TRAIN ${nameOnSlot(b, o.staff)}`;
    case 'hire': return `HIRE ${nameOnSlot(b, b.board[o.candidate].member)}`;
    case 'upgrade': return `${o.system.toUpperCase()} ${b.season.infra.systems[o.system] + 1}`;
  }
}
