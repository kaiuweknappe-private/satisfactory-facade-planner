// Regenerates data/game-data.js from a full SatisfactoryTools dump.
//
// Usage:
//   node scripts/trim-data.js
//
// To refresh after a game update, first replace data/sf-data-full.json with:
//   https://raw.githubusercontent.com/greeny/SatisfactoryTools/dev/data/data.json
// (that file is itself derived from the game's own CommunityResources/Docs/Docs.json)

const fs = require('fs');
const path = require('path');

const full = require(path.join(__dirname, '..', 'data', 'sf-data-full.json'));
const RAW = new Set(Object.keys(full.resources));
const out = { items: {}, recipes: {} };
const used = new Set();
const cleanMachine = m => (m || '').replace(/^Desc_/, '').replace(/_C$/, '').replace(/Mk1$/, '');

for (const [key, r] of Object.entries(full.recipes)) {
  if (!r.inMachine) continue;
  const machine = (r.producedIn || []).find(p => !/Workshop|Converter|Packager$/.test(p)) || (r.producedIn || [])[0];
  if (!machine) continue;
  out.recipes[key] = {
    n: r.name,                 // display name
    t: r.time,                 // cycle time, seconds
    a: r.alternate ? 1 : 0,    // alt recipe flag
    m: cleanMachine(machine),  // machine
    i: r.ingredients.map(x => [x.item, x.amount]),
    o: r.products.map(x => [x.item, x.amount]),
    p: Math.round(((r.minPower || 0) + (r.maxPower || 0)) / 2) || 0  // avg power, MW
  };
  [...r.ingredients, ...r.products].forEach(x => used.add(x.item));
}
for (const c of used) {
  const item = full.items[c];
  out.items[c] = {
    n: item ? item.name : c,
    l: (item && item.liquid) ? 1 : 0,  // fluid -> checked against pipe cap, not belt
    r: RAW.has(c) ? 1 : 0              // raw resource -> tagged RAW in imports
  };
}

const target = path.join(__dirname, '..', 'data', 'game-data.js');
fs.writeFileSync(target, 'const DATA = ' + JSON.stringify(out) + ';\n');
console.log('wrote', target, '—', Object.keys(out.recipes).length, 'recipes,', Object.keys(out.items).length, 'items');
