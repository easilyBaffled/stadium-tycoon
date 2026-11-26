// Pull only the icons we use out of the 4k-icon set (keeps the bundle small).
import fs from 'node:fs';
const all = JSON.parse(fs.readFileSync('node_modules/@iconify-json/game-icons/icons.json', 'utf8'));
const src = fs.readFileSync('src/ui/icons.ts', 'utf8');
const names = [...src.match(/ICON_NAMES = \[([\s\S]*?)\]/)[1].matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
const out = { icons: {} };
for (const n of names) {
  if (!all.icons[n]) throw new Error('missing icon ' + n);
  out.icons[n] = { body: all.icons[n].body };
}
fs.writeFileSync('src/ui/iconData.json', JSON.stringify(out));
console.log('extracted', names.length, 'icons', fs.statSync('src/ui/iconData.json').size, 'bytes');
