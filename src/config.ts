// Palette from STYLE-BIBLE.markdown. TROUBLE is reserved for trouble only.
export const C = {
  ink: 0x1b1a2e,
  field: 0x3fae4a,
  fieldStripe: 0x4cbf57,
  cream: 0xf6f1e4,
  seat: 0xe9dfcc,
  concrete: 0xcfc6d6,
  asphalt: 0x4a4f63,
  grassOut: 0x5a9e58,
  skyDay: 0x9fd3ef,
  skyNight: 0x1e2350,
  home: 0x2f6fd6,
  away: 0xa8326e,
  water: 0x6fd0f5,
  skinA: 0xe8b08e,
  skinB: 0x8d5a3b,
  gold: 0xf7d34a,
  good: 0x5fd38a,
  bad: 0xe8486b,
  trouble: 0xff7a1a,
} as const;

export const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

export const TEAM = {
  home: { name: 'POSSUMS', short: 'POS' },
  away: { name: 'MOOSE', short: 'MOO' },
};

export const RELOCATION_CITIES = [
  'BOISE', 'OMAHA', 'TULSA', 'A PARKING LOT IN RENO', 'DULUTH', 'FARGO', 'SPOKANE', 'ALBUQUERQUE',
];
