// game-icons.net icons (CC BY 3.0), vendored through @iconify-json/game-icons.
// Only the icons we use are pulled in, so the bundle stays small.
import data from './iconData.json';

export const ICON_NAMES = [
  'monkey-wrench', 'chef-toque', 'whistle', 'running-shoe',
  'water-splash', 'flame', 'seagull', 'beer-stein', 'cannon', 'hot-dog', 'plunger', 't-shirt',
  'round-star', 'american-football-ball', 'sound-on', 'stopwatch', 'two-coins', 'water-drop', 'trophy',
  'toolbox', 'tap', 'fishing-net', 'musical-notes', 'position-marker',
] as const;
export type IconName = (typeof ICON_NAMES)[number];

const cache = new Map<string, Path2D>();
const icons = (data as unknown as { icons: Record<string, { body: string }> }).icons;

export function iconPath(name: IconName): Path2D {
  let p = cache.get(name);
  if (p) return p;
  const body = icons[name]?.body ?? '';
  p = new Path2D();
  for (const m of body.matchAll(/ d="([^"]+)"/g)) p.addPath(new Path2D(m[1]));
  cache.set(name, p);
  return p;
}

// Draw centered at (x, y) with a given box size. Optional ink outline for the cel look.
export function drawIcon(ctx: CanvasRenderingContext2D, name: IconName, x: number, y: number, size: number, fill: string, stroke?: string, strokePx = 0) {
  const s = size / 512;
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(s, s);
  const p = iconPath(name);
  if (stroke && strokePx) {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = stroke;
    ctx.lineWidth = (strokePx * 2) / s;
    ctx.stroke(p);
  }
  ctx.fillStyle = fill;
  ctx.fill(p);
  ctx.restore();
}
