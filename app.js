// DATA is provided by data/game-data.js, loaded before this file
const R = DATA.recipes, I = DATA.items;
const nm = c => (I[c] && I[c].n) || c;
const isLiquid = c => !!(I[c] && I[c].l);
const isRaw = c => !!(I[c] && I[c].r);

const BELTS = { 1: 60, 2: 120, 3: 270, 4: 480, 5: 780, 6: 1200 };
const PIPE = 600; // Pipeline Mk.2, m3/min

/* ---------- seed: KU's real facade (from brain/wiki facade-map, 2026-07-13) ---------- */
const SEED_SLOTS = {
  1:'Recipe_Alternate_PureIronIngot_C', 2:'Recipe_Alternate_PureIronIngot_C', 3:'Recipe_Alternate_PureIronIngot_C',
  4:'Recipe_Alternate_IngotSteel_1_C', 5:'Recipe_Alternate_PureCopperIngot_C', 6:'Recipe_Alternate_PureCopperIngot_C',
  7:'Recipe_Alternate_WetConcrete_C', 8:'Recipe_Alternate_PureCateriumIngot_C',
  9:'Recipe_IronRod_C', 10:'Recipe_IronPlate_C', 11:'Recipe_SteelBeam_C', 12:'Recipe_SteelPipe_C',
  13:'Recipe_CopperSheet_C', 14:'Recipe_Wire_C', 15:'Recipe_Quickwire_C', 16:'Recipe_QuartzCrystal_C',
  17:'Recipe_Screw_C', 18:'Recipe_Screw_C', 19:'Recipe_Alternate_EncasedIndustrialBeam_C', 20:'Recipe_Stator_C',
  21:'Recipe_CircuitBoard_C', 22:'Recipe_Cable_C', 23:'Recipe_AILimiter_C', 24:null,
  25:'Recipe_Rotor_C', 26:'Recipe_IronPlateReinforced_C', 27:'Recipe_Motor_C', 28:'Recipe_SpaceElevatorPart_3_C',
  29:'Recipe_Computer_C', 30:null, 31:null, 32:'Recipe_CrystalOscillator_C',
  33:'Recipe_SpaceElevatorPart_1_C', 34:'Recipe_ModularFrame_C', 35:'Recipe_SpaceElevatorPart_2_C',
  36:'Recipe_Alternate_ModularFrameHeavy_C', 37:null, 38:null, 39:null, 40:'Recipe_Alternate_RadioControlSystem_C',
  41:null, 42:'Recipe_SpaceElevatorPart_4_C', 43:null, 44:'Recipe_SpaceElevatorPart_5_C',
  45:null, 46:null, 47:null, 48:null,
  49:null, 50:null, 51:null, 52:null, 53:null, 54:null, 55:null, 56:null
};
const LEVELS = 7;              // L1..L6 existing + L7 = the new tall top layer
const TALL = new Set([1, 7]);  // L1 refineries, L7 blenders/accelerator

function seedConfig() {
  const slots = {};
  for (let i = 1; i <= LEVELS * 8; i++) slots[i] = { recipe: SEED_SLOTS[i] || null, mode: 'auto', rate: 0 };
  return {
    beltTier: 5,
    slots,
    targets: [
      { item: 'Desc_SpaceElevatorPart_5_C', rate: 3 },   // Adaptive Control Unit
      { item: 'Desc_SpaceElevatorPart_2_C', rate: 3 },   // Versatile Framework
      { item: 'Desc_SpaceElevatorPart_4_C', rate: 2 }    // Modular Engine
    ]
  };
}

let cfg = load() || seedConfig();
let sel = null;

/* ---------- engine ---------- */
function perMachine(rk, item) {
  const r = R[rk], p = r.o.find(x => x[0] === item);
  return p ? p[1] * 60 / r.t : 0;
}
function primary(rk) { return R[rk].o[0][0]; }
function levelOf(id) { return Math.floor((id - 1) / 8) + 1; }
function capOf(item) { return isLiquid(item) ? PIPE : BELTS[cfg.beltTier]; }

function solve() {
  const producer = {};
  for (const [id, s] of Object.entries(cfg.slots)) {
    if (!s.recipe || !R[s.recipe]) continue;
    for (const [item] of R[s.recipe].o) (producer[item] ||= []).push(+id);
  }

  // topological order over items (ingredients first), cycle-guarded
  const order = [], mark = {}, cyc = new Set();
  const visit = item => {
    if (mark[item] === 2) return;
    if (mark[item] === 1) { cyc.add(item); return; }
    mark[item] = 1;
    for (const id of producer[item] || [])
      for (const [ing] of R[cfg.slots[id].recipe].i) visit(ing);
    mark[item] = 2; order.push(item);
  };
  Object.keys(producer).forEach(visit);
  for (const t of cfg.targets) visit(t.item);

  const demand = {};
  for (const t of cfg.targets) demand[t.item] = (demand[t.item] || 0) + (+t.rate || 0);

  const out = {};   // id -> actual output rate of primary product

  // backward pass, consumers before producers: demand pulls the 'auto' slots
  for (const item of order.slice().reverse()) {
    const need = demand[item] || 0;
    const ps = producer[item] || [];
    if (!ps.length) continue;   // no facade producer -> import, settled from the balance
    const pinned = ps.filter(id => ['belt', 'fixed', 'off'].includes(cfg.slots[id].mode));
    const autos = ps.filter(id => cfg.slots[id].mode === 'auto');
    let supplied = 0;
    for (const id of pinned) {
      const s = cfg.slots[id];
      out[id] = s.mode === 'belt' ? capOf(primary(s.recipe)) : s.mode === 'off' ? 0 : (+s.rate || 0);
      supplied += out[id] * (perMachine(s.recipe, item) / perMachine(s.recipe, primary(s.recipe)));
    }
    const rest = Math.max(0, need - supplied);
    for (const id of autos) {
      const s = cfg.slots[id];
      out[id] = (rest / autos.length) * (perMachine(s.recipe, primary(s.recipe)) / perMachine(s.recipe, item));
    }
    // push ingredient demand from ACTUAL output ('supply' slots pull nothing — they eat leftovers)
    for (const id of ps) {
      if (cfg.slots[id].mode === 'supply') continue;
      const s = cfg.slots[id], r = R[s.recipe];
      const machines = (out[id] || 0) / perMachine(s.recipe, primary(s.recipe));
      for (const [ing, amt] of r.i) demand[ing] = (demand[ing] || 0) + machines * amt * 60 / r.t;
    }
  }

  // balance: everything made vs everything used (targets count as used)
  const prod = {}, used = {};
  for (const t of cfg.targets) used[t.item] = (used[t.item] || 0) + (+t.rate || 0);
  const tally = id => {
    const s = cfg.slots[id], r = R[s.recipe];
    const machines = (out[id] || 0) / perMachine(s.recipe, primary(s.recipe));
    for (const [it, amt] of r.o) prod[it] = (prod[it] || 0) + machines * amt * 60 / r.t;
    for (const [ing, amt] of r.i) used[ing] = (used[ing] || 0) + machines * amt * 60 / r.t;
  };
  for (const [id, s] of Object.entries(cfg.slots))
    if (s.recipe && R[s.recipe] && s.mode !== 'supply') tally(+id);

  // forward pass, ingredients first: 'supply' slots run as fast as leftover input allows.
  // Inputs with no facade producer are imports and don't limit — the belt cap does.
  for (const item of order) {
    for (const id of producer[item] || []) {
      const s = cfg.slots[id];
      if (s.mode !== 'supply' || primary(s.recipe) !== item) continue;
      const r = R[s.recipe];
      let machines = Infinity;
      for (const [ing, amt] of r.i) {
        if (!(producer[ing] || []).length) continue;
        const surplus = Math.max(0, (prod[ing] || 0) - (used[ing] || 0));
        machines = Math.min(machines, surplus / (amt * 60 / r.t));
      }
      const rate = Math.min(machines * perMachine(s.recipe, item), capOf(item));
      out[id] = isFinite(rate) ? rate : capOf(item);
      tally(+id);
    }
  }

  // imports (no facade producer) and deficits (facade producers can't cover use)
  const imports = {}, deficit = {};
  for (const [item, u] of Object.entries(used)) {
    const p = prod[item] || 0;
    if (!(producer[item] || []).length) { if (u > 0.0001) imports[item] = u; }
    else if (u - p > 0.0001) deficit[item] = u - p;
  }

  // per-slot report
  const slots = {};
  for (const [id, s] of Object.entries(cfg.slots)) {
    if (!s.recipe || !R[s.recipe]) { slots[id] = null; continue; }
    const item = primary(s.recipe);
    const rate = out[id] || 0;
    const cap = capOf(item);
    slots[id] = {
      item, rate, cap,
      machines: rate / perMachine(s.recipe, item),
      belts: cap ? rate / cap : 0,
      fluid: isLiquid(item)
    };
  }

  // up-only rule: a producer must not sit ABOVE its consumer
  const violations = [];
  for (const [id, s] of Object.entries(cfg.slots)) {
    if (!s.recipe || !R[s.recipe] || !((out[id] || 0) > 0.0001)) continue;
    for (const [ing] of R[s.recipe].i) {
      for (const pid of producer[ing] || []) {
        if (!((out[pid] || 0) > 0.0001)) continue;
        if (levelOf(pid) > levelOf(+id))
          violations.push({ from: pid, to: +id, item: ing });
      }
    }
  }

  const balance = {};
  for (const item of new Set([...Object.keys(prod), ...Object.keys(used)]))
    balance[item] = { p: prod[item] || 0, u: used[item] || 0 };

  return { slots, imports, deficit, violations, cycles: cyc, balance, producer };
}

/* ---------- render ---------- */
const el = id => document.getElementById(id);
const fmt = n => n >= 100 ? Math.round(n).toLocaleString() : n >= 10 ? n.toFixed(1) : n.toFixed(2);

function sevOf(belts) { return belts > 1.0001 ? 'bad' : 'ok'; }

function render() {
  const res = solve();
  el('belt').value = cfg.beltTier;
  el('beltName').textContent = 'Mk.' + cfg.beltTier + ' (' + BELTS[cfg.beltTier] + '/min)';

  // slots feeding the selected slot get a dashed highlight
  const srcs = new Set();
  if (sel && cfg.slots[sel] && cfg.slots[sel].recipe) {
    for (const [ing] of R[cfg.slots[sel].recipe].i)
      for (const pid of res.producer[ing] || []) srcs.add(pid);
  }

  // grid, L7 at top down to L1
  let h = '';
  for (let lv = LEVELS; lv >= 1; lv--) {
    h += '<div class="level' + (TALL.has(lv) ? ' tall' : '') + '">';
    h += '<div class="lvl-tag"><b>L' + lv + '</b>' + (TALL.has(lv) ? '<span>tall</span>' : '') + '</div>';
    for (let i = 1; i <= 8; i++) {
      const id = (lv - 1) * 8 + i, s = cfg.slots[id], r = res.slots[id];
      const cls = (sel === id ? ' sel' : '') + (srcs.has(id) && sel !== id ? ' src' : '');
      if (!s.recipe || !r) {
        h += '<button class="slot empty' + cls + '" data-id="' + id + '">'
           + '<span class="slot-n">' + id + '</span><span class="slot-r">empty</span></button>';
        continue;
      }
      const rec = R[s.recipe], sev = sevOf(r.belts);
      const pct = Math.min(100, r.belts * 100);
      h += '<button class="slot' + cls + '" data-id="' + id + '">'
        + '<span class="slot-n">' + id + '</span>'
        + (r.rate > 0.0001 && r.belts > 1.0001 ? '<span class="pill bad">' + (r.fluid ? 'pipe ' : '') + Math.ceil(r.belts - 0.0001) + '&times;</span>' : '')
        + '<span class="slot-r' + (rec.a ? ' slot-alt' : '') + '">' + rec.n.replace('Alternate: ', '') + '</span>'
        + '<span class="slot-m">' + (r.rate > 0.0001 ? fmt(r.rate) + '/min &middot; ' + (r.machines < 0.05 ? '0' : r.machines.toFixed(1)) + '&times;' : '&mdash;') + '</span>'
        + '<span class="bar"><i class="' + sev + '" style="width:' + pct + '%"></i></span>'
        + '</button>';
    }
    h += '</div>';
  }
  el('grid').innerHTML = h;
  el('grid').querySelectorAll('.slot').forEach(b =>
    b.onclick = () => { sel = +b.dataset.id; render(); });

  const active = Object.values(res.slots).filter(r => r && r.rate > 0.0001).length;
  el('sub').textContent = active + ' slots running · ' + Object.keys(res.imports).length + ' imports';
  el('elevNote').textContent = 'L1 bottom → L' + LEVELS + ' top';

  renderInspector(res);
  renderTargets();
  renderWarnings(res);
  renderProduction(res);
  renderPorts(res);
  save();
}

function renderInspector(res) {
  const p = el('inspector');
  if (!sel) { p.innerHTML = '<h2>Slot</h2><div class="body"><span class="muted">Click a slot in the elevation to inspect or change it.</span></div>'; return; }
  const s = cfg.slots[sel], r = res.slots[sel], lv = levelOf(sel);

  const opts = Object.entries(R).sort((a, b) => a[1].n.localeCompare(b[1].n))
    .map(([k, v]) => '<option value="' + k + '"' + (k === s.recipe ? ' selected' : '') + '>' + v.n + '</option>').join('');

  let io = '';
  if (s.recipe && r) {
    const rec = R[s.recipe], cyc = r.machines;
    io = '<table><tr><td colspan="2" class="muted" style="padding-top:6px">/min at current rate</td></tr>'
      + rec.i.map(([it, amt]) => {
          const imp = !(res.producer[it] || []).length;
          return '<tr><td>&#8595; ' + nm(it) + (imp ? ' <span class="tag">import</span>' : '') + '</td><td class="n">' + fmt(cyc * amt * 60 / rec.t) + '</td></tr>';
        }).join('')
      + rec.o.map(([it, amt]) => '<tr><td>&#8593; <b>' + nm(it) + '</b></td><td class="n"><b>' + fmt(cyc * amt * 60 / rec.t) + '</b></td></tr>').join('')
      + '</table>';
  }

  const modes = [
    ['auto', 'From demand'], ['supply', 'From supply'],
    ['belt', 'Max belt'], ['fixed', 'Pin rate'], ['off', 'Off (0)']
  ];

  p.innerHTML = '<h2><span>Slot ' + sel + ' &middot; L' + lv + '</span>'
    + (s.recipe && R[s.recipe].a ? '<span class="tag">ALT</span>' : '') + '</h2>'
    + '<div class="body">'
    + '<div class="fld"><label for="rsel">Recipe</label><select id="rsel"><option value="">&mdash; empty &mdash;</option>' + opts + '</select></div>'
    + (s.recipe ? '<div class="fld"><label>Rate mode</label><div class="modes">'
        + modes.map(([m, lbl]) => '<button data-m="' + m + '" aria-pressed="' + (s.mode === m) + '">' + lbl + '</button>').join('')
        + '</div></div>' : '')
    + (s.mode === 'supply' ? '<span class="muted">Runs as fast as leftover input on the belts allows. Imported inputs don&rsquo;t limit it &mdash; the belt cap does.</span>' : '')
    + (s.mode === 'fixed' ? '<div class="fld"><label for="rin">Pinned rate /min</label><input type="number" id="rin" min="0" step="0.5" value="' + s.rate + '"></div>' : '')
    + (r ? '<div class="row"><span class="k">Machines</span><span>' + (R[s.recipe] ? R[s.recipe].m : '') + ' &times; ' + r.machines.toFixed(2) + '</span></div>'
         + '<div class="row"><span class="k">' + (r.fluid ? 'Pipe' : 'Belt') + ' load</span><span>' + fmt(r.rate) + ' / ' + r.cap + ' /min = <b>' + (r.belts).toFixed(2) + '</b></span></div>' : '')
    + io + '</div>';

  const rs = el('rsel');
  if (rs) rs.onchange = e => {
    s.recipe = e.target.value || null;
    if (s.recipe && s.mode === 'fixed') s.rate = 0;
    render();
  };
  p.querySelectorAll('.modes button').forEach(b => b.onclick = () => {
    s.mode = b.dataset.m;
    if (s.mode === 'off') s.rate = 0;
    if (s.mode === 'fixed' && !s.rate) s.rate = Math.round((res.slots[sel] ? res.slots[sel].rate : 0) * 10) / 10;
    render();
  });
  const ri = el('rin');
  if (ri) ri.onchange = e => { s.rate = +e.target.value || 0; render(); };
}

function renderTargets() {
  const finals = Object.keys(I).filter(c => Object.values(R).some(r => r.o.some(o => o[0] === c)))
    .sort((a, b) => nm(a).localeCompare(nm(b)));
  el('targets').innerHTML = cfg.targets.map((t, i) =>
    '<div class="row"><select data-i="' + i + '" class="tsel">'
    + finals.map(c => '<option value="' + c + '"' + (c === t.item ? ' selected' : '') + '>' + nm(c) + '</option>').join('')
    + '</select><input type="number" class="tin" data-i="' + i + '" value="' + t.rate + '" min="0" step="0.5" title="/min">'
    + '<button class="btn tdel" data-i="' + i + '">&times;</button></div>').join('')
    + '<button class="btn" id="tadd">+ Add target</button>';
  el('targets').querySelectorAll('.tsel').forEach(s => s.onchange = e => { cfg.targets[+e.target.dataset.i].item = e.target.value; render(); });
  el('targets').querySelectorAll('.tin').forEach(s => s.onchange = e => { cfg.targets[+e.target.dataset.i].rate = +e.target.value || 0; render(); });
  el('targets').querySelectorAll('.tdel').forEach(s => s.onclick = e => { cfg.targets.splice(+e.target.dataset.i, 1); render(); });
  el('tadd').onclick = () => { cfg.targets.push({ item: 'Desc_SpaceElevatorPart_1_C', rate: 1 }); render(); };
}

function renderWarnings(res) {
  const w = [];
  for (const [id, r] of Object.entries(res.slots)) {
    if (!r || r.rate < 0.0001) continue;
    if (r.belts > 1.0001) {
      const n = Math.ceil(r.belts - 0.0001);
      w.push({ sev: 'bad', t: 'Slot ' + id, d: nm(r.item) + ' ' + fmt(r.rate) + '/min needs <b>' + n + ' ' + (r.fluid ? 'pipes' : 'belts') + '</b> — busts one-per-slot.' });
    }
  }
  for (const v of res.violations)
    w.push({ sev: 'bad', t: 'Up-rule', d: nm(v.item) + ' flows <b>down</b> from slot ' + v.from + ' (L' + levelOf(v.from) + ') to slot ' + v.to + ' (L' + levelOf(v.to) + ').' });
  for (const [it, d] of Object.entries(res.deficit))
    w.push({ sev: 'warn', t: 'Short', d: nm(it) + ' — the facade makes <b>' + fmt(d) + '/min less</b> than is being used.' });
  for (const c of res.cycles)
    w.push({ sev: 'warn', t: 'Loop', d: nm(c) + ' feeds itself — rates here are approximate.' });

  w.sort((a, b) => (a.sev === 'bad' ? -1 : 1) - (b.sev === 'bad' ? -1 : 1));
  el('warnCount').textContent = w.length ? w.length : 'all clear';
  el('warnings').innerHTML = w.length
    ? w.map(x => '<div class="warn-item ' + x.sev + '"><b>' + x.t + '</b><span>' + x.d + '</span></div>').join('')
    : '<span class="muted">Every running slot fits one belt, and nothing flows downward.</span>';
}

function renderProduction(res) {
  const rows = Object.entries(res.balance)
    .filter(([c, b]) => b.p > 0.0001)
    .sort((a, b) => b[1].p - a[1].p);
  el('prod').innerHTML = rows.length
    ? '<tr class="muted"><td>item</td><td class="n">made</td><td class="n">excess</td></tr>'
      + rows.map(([c, b]) => {
          const ex = b.p - b.u;
          return '<tr><td>' + nm(c) + '</td><td class="n">' + fmt(b.p) + '</td>'
            + '<td class="n" style="color:var(' + (ex > 0.0001 ? '--warn' : '--faint') + ')">'
            + (ex > 0.0001 ? fmt(ex) : '&middot;') + '</td></tr>';
        }).join('')
    : '<tr><td class="muted">Nothing running.</td></tr>';
}

function renderPorts(res) {
  const rows = Object.entries(res.imports).sort((a, b) => b[1] - a[1]);
  el('ports').innerHTML = rows.length
    ? rows.map(([c, v]) => '<tr><td>' + (isRaw(c) ? '<span class="tag">RAW</span> ' : '') + nm(c) + '</td><td class="n">' + fmt(v) + '</td></tr>').join('')
    : '<tr><td class="muted">Nothing to import.</td></tr>';
}

/* ---------- io ---------- */
function save() { try { localStorage.setItem('facade-v1', JSON.stringify(cfg)); } catch (e) {} }
function load() { try { return JSON.parse(localStorage.getItem('facade-v1')); } catch (e) { return null; } }

el('belt').innerHTML = Object.keys(BELTS).map(k => '<option value="' + k + '">Mk.' + k + ' — ' + BELTS[k] + '/min</option>').join('');
el('belt').onchange = e => { cfg.beltTier = +e.target.value; render(); };
el('save').onclick = () => {
  const b = new Blob([JSON.stringify(cfg, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(b); a.download = 'facade.json'; a.click();
};
el('loadBtn').onclick = () => el('loadFile').click();
el('loadFile').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const rd = new FileReader();
  rd.onload = () => { try { cfg = JSON.parse(rd.result); sel = null; render(); } catch (err) { alert('That file is not valid planner JSON.'); } };
  rd.readAsText(f);
};
el('reset').onclick = () => {
  if (!confirm('Reset to the built-in facade seed? Unsaved changes are lost.')) return;
  cfg = seedConfig(); sel = null; render();
};
el('clear').onclick = () => {
  if (!confirm('Empty every slot and remove all targets?')) return;
  for (const s of Object.values(cfg.slots)) { s.recipe = null; s.mode = 'auto'; s.rate = 0; }
  cfg.targets = []; sel = null; render();
};

render();
