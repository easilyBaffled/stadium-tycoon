// Break prices and limits: the spec's prices x4, since a game banks about $30k. Checked by scripts/season.ts (S4: money binds after game 1).
export const COST = {
  hireGeneralist: 2400,
  hireSpecialist: { 2: 10000, 3: 16000 },
  train: 3200,
  patch: { worn: 2000, failing: 3600 },
  upgrade: { 2: 16000, 3: 32000 },
} as const;

export const TRAIN_XP = 4; // two thirds of a specialty: training nudges, the work finishes it
export const ORDER_SLOTS = 3;
export const BENCH_MAX = 6;
