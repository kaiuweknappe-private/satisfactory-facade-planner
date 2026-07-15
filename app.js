// DATA is provided by data/game-data.js, loaded before this file
const R = DATA.recipes, I = DATA.items;
const nm = c => (I[c] && I[c].n) || c;
const isLiquid = c => !!(I[c] && I[c].l);
const isRaw = c => !!(I[c] && I[c].r);

const BELTS = { 1: 60, 2: 120, 3: 270, 4: 480, 5: 780, 6: 1200 };
const PIPE = 600; // Pipeline Mk.2, m3/min

// Building power draw in MW (hand-typed — the data dump carries recipe power
// only for variable-power machines; for those, the recipe's own average wins).
const MACHINE_MW = {
  Smelter: 4, Constructor: 4, Assembler: 15, Foundry: 16, Packager: 10,
  OilRefinery: 30, Manufacturer: 55, Blender: 75,
  HadronCollider: 500, QuantumEncoder: 1000, Converter: 250
};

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
  // Phase-4-ish demand: the elevator-part slots are pinned; their output shows as excess (= exports)
  slots[44] = { recipe: SEED_SLOTS[44], mode: 'fixed', rate: 3 };  // Adaptive Control Unit
  slots[35] = { recipe: SEED_SLOTS[35], mode: 'fixed', rate: 3 };  // Versatile Framework
  slots[42] = { recipe: SEED_SLOTS[42], mode: 'fixed', rate: 2 };  // Modular Engine
  return { beltTier: 5, slots };
}

// pre-v2 configs had a targets panel; fold each target into a pinned producer slot
function migrate(c) {
  if (!c || !c.targets) return c;
  for (const t of c.targets) {
    const id = Object.keys(c.slots || {}).find(id => {
      const s = c.slots[id];
      return s && s.recipe && R[s.recipe] && R[s.recipe].o[0][0] === t.item;
    });
    if (id) {
      c.slots[id].mode = 'fixed';
      c.slots[id].rate = (+c.slots[id].rate || 0) + (+t.rate || 0);
    }
  }
  delete c.targets;
  return c;
}

let cfg = load() || seedConfig();
let sel = null;
let suggOpen = false;

/* ---------- engine ---------- */
function perMachine(rk, item) {
  const r = R[rk], p = r.o.find(x => x[0] === item);
  return p ? p[1] * 60 / r.t : 0;
}
function primary(rk) { return R[rk].o[0][0]; }
function levelOf(id) { return Math.floor((id - 1) / 8) + 1; }
function capOf(item) { return isLiquid(item) ? PIPE : BELTS[cfg.beltTier]; }
function powerOf(rk, machines) {
  const r = R[rk];
  return machines * (r.p > 1 ? r.p : (MACHINE_MW[r.m] || 0));
}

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

  const demand = {};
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

  // balance: everything made vs everything used
  const prod = {}, used = {};
  const tally = id => {
    const s = cfg.slots[id], r = R[s.recipe];
    const machines = (out[id] || 0) / perMachine(s.recipe, primary(s.recipe));
    for (const [it, amt] of r.o) prod[it] = (prod[it] || 0) + machines * amt * 60 / r.t;
    for (const [ing, amt] of r.i) used[ing] = (used[ing] || 0) + machines * amt * 60 / r.t;
  };
  for (const [id, s] of Object.entries(cfg.slots))
    if (s.recipe && R[s.recipe] && s.mode !== 'supply') tally(+id);

  // forward pass: 'supply' slots run as fast as leftover input allows.
  // Demand-driven use is served first (it's already in `used`). When several
  // supply slots compete for the same leftover, it's split max-min fair:
  // equal shares, and whatever a slot can't use (belt-capped or bottlenecked
  // by another ingredient) is redistributed. Imports don't limit — the belt
  // cap does. Coupled shares need a few sweeps to settle.
  const sids = [];
  for (const item of order)
    for (const id of producer[item] || [])
      if (cfg.slots[id].mode === 'supply' && primary(cfg.slots[id].recipe) === item) sids.push(id);

  const perOut = (id, g) => {   // ingredient draw per unit of primary output
    const s = cfg.slots[id], r = R[s.recipe];
    const ing = r.i.find(x => x[0] === g);
    return ing ? (ing[1] * 60 / r.t) / perMachine(s.recipe, primary(s.recipe)) : 0;
  };
  const backed = g => (producer[g] || []).length > 0;

  const sRate = {}, allocPrev = {};
  sids.forEach(id => { sRate[id] = capOf(primary(cfg.slots[id].recipe)); allocPrev[id] = {}; });

  for (let sweep = 0; sweep < 12; sweep++) {
    // totals including the current supply rates
    const p2 = { ...prod }, u2 = { ...used };
    for (const id of sids) {
      const s = cfg.slots[id], r = R[s.recipe];
      const m = sRate[id] / perMachine(s.recipe, primary(s.recipe));
      for (const [it, amt] of r.o) p2[it] = (p2[it] || 0) + m * amt * 60 / r.t;
      for (const [g, amt] of r.i) u2[g] = (u2[g] || 0) + m * amt * 60 / r.t;
    }
    // a slot's honest ask for g: what it could use if g were free,
    // given last sweep's shares of its OTHER ingredients
    const rateIgnoring = (id, g0) => {
      let nr = capOf(primary(cfg.slots[id].recipe));
      for (const [g] of R[cfg.slots[id].recipe].i) {
        if (g === g0 || !backed(g)) continue;
        const a = allocPrev[id][g];
        if (a !== undefined) nr = Math.min(nr, a / perOut(id, g));
      }
      return nr;
    };
    // max-min allocation of each contested leftover
    const consumers = {};
    for (const id of sids)
      for (const [g] of R[cfg.slots[id].recipe].i)
        if (backed(g)) (consumers[g] ||= []).push(id);
    const alloc = {};
    sids.forEach(id => alloc[id] = {});
    for (const [g, cons] of Object.entries(consumers)) {
      const curDraws = cons.reduce((a, id) => a + sRate[id] * perOut(id, g), 0);
      let avail = Math.max(0, (p2[g] || 0) - (u2[g] || 0) + curDraws);
      const asks = cons.map(id => ({ id, want: rateIgnoring(id, g) * perOut(id, g) }))
        .sort((a, b) => a.want - b.want);
      let left = asks.length;
      for (const a of asks) {
        const share = Math.min(a.want, avail / left);
        alloc[a.id][g] = share; avail -= share; left--;
      }
    }
    // new rates from the allocations
    let maxDelta = 0;
    for (const id of sids) {
      let nr = capOf(primary(cfg.slots[id].recipe));
      for (const [g] of R[cfg.slots[id].recipe].i)
        if (backed(g)) nr = Math.min(nr, (alloc[id][g] || 0) / perOut(id, g));
      maxDelta = Math.max(maxDelta, Math.abs(nr - sRate[id]));
      sRate[id] = nr;
      allocPrev[id] = alloc[id];
    }
    if (maxDelta < 0.01) break;
  }

  // feasibility clamp in topo order: fairness came from the iteration above,
  // this guarantees no slot draws more than is actually there
  for (const id of sids) {
    const r = R[cfg.slots[id].recipe];
    let nr = sRate[id];
    for (const [g] of r.i) {
      if (!backed(g)) continue;
      const surplus = Math.max(0, (prod[g] || 0) - (used[g] || 0));
      nr = Math.min(nr, surplus / perOut(id, g));
    }
    out[id] = nr;
    tally(+id);
  }

  // imports (no facade producer) and deficits (facade producers can't cover use)
  const imports = {}, deficit = {};
  for (const [item, u] of Object.entries(used)) {
    const p = prod[item] || 0;
    if (!(producer[item] || []).length) { if (u > 0.0001) imports[item] = u; }
    else if (u - p > 0.0001) deficit[item] = u - p;
  }

  // per-slot report + total power
  const slots = {};
  let powerMW = 0;
  for (const [id, s] of Object.entries(cfg.slots)) {
    if (!s.recipe || !R[s.recipe]) { slots[id] = null; continue; }
    const item = primary(s.recipe);
    const rate = out[id] || 0;
    const cap = capOf(item);
    const machines = rate / perMachine(s.recipe, item);
    const mw = powerOf(s.recipe, machines);
    powerMW += mw;
    slots[id] = { item, rate, cap, machines, mw, belts: cap ? rate / cap : 0, fluid: isLiquid(item) };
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

  return { slots, imports, deficit, violations, cycles: cyc, balance, producer, powerMW };
}

/* ---------- "relieve this line": try every recipe swap elsewhere, keep what lowers this slot ---------- */
function suggest(selId, base) {
  const baseRate = base.slots[selId] ? base.slots[selId].rate : 0;
  const baseBusts = new Set(Object.entries(base.slots)
    .filter(([, r]) => r && r.belts > 1.0001).map(([id]) => +id));
  const results = [];
  for (const [jid, s] of Object.entries(cfg.slots)) {
    const j = +jid;
    if (j === selId || !s.recipe || !R[s.recipe]) continue;
    const cur = s.recipe, prim = primary(cur);
    for (const [rk, r] of Object.entries(R)) {
      if (rk === cur || r.o[0][0] !== prim) continue;
      s.recipe = rk;                 // try the swap in place, then restore
      const res = solve();
      s.recipe = cur;
      const nr = res.slots[selId] ? res.slots[selId].rate : 0;
      if (nr >= baseRate - 0.5) continue;
      const newBusts = Object.entries(res.slots)
        .filter(([id, r2]) => r2 && r2.belts > 1.0001 && !baseBusts.has(+id))
        .map(([, r2]) => nm(r2.item));
      results.push({ slot: j, from: R[cur].n, to: r.n, rate: nr, newBusts });
    }
  }
  results.sort((a, b) => a.rate - b.rate);
  return results.slice(0, 8);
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
  el('sub').textContent = active + ' slots running · ' + Object.keys(res.imports).length + ' imports · ~' + Math.round(res.powerMW).toLocaleString() + ' MW';
  el('elevNote').textContent = 'L1 bottom → L' + LEVELS + ' top';

  renderInspector(res);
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
    + '<div class="fld"><label for="rsel">Recipe</label><div class="hrow">'
    + '<select id="rsel"><option value="">&mdash; empty &mdash;</option>' + opts + '</select>'
    + (s.recipe ? '<button class="btn" id="rclear" title="Empty this slot">&times;</button>' : '')
    + '</div></div>'
    + (s.recipe ? '<div class="fld"><label>Rate mode</label><div class="modes">'
        + modes.map(([m, lbl]) => '<button data-m="' + m + '" aria-pressed="' + (s.mode === m) + '">' + lbl + '</button>').join('')
        + '</div></div>' : '')
    + (s.mode === 'supply' ? '<span class="muted">Runs as fast as leftover input on the belts allows. Leftovers contested by several supply slots are split fairly. Imported inputs don&rsquo;t limit it &mdash; the belt cap does.</span>' : '')
    + (s.mode === 'fixed' ? '<div class="fld"><label for="rin">Pinned rate /min</label><input type="number" id="rin" min="0" step="0.5" value="' + s.rate + '"></div>' : '')
    + (r ? '<div class="row"><span class="k">Machines</span><span>' + R[s.recipe].m + ' &times; ' + r.machines.toFixed(2) + '</span></div>'
         + '<div class="row"><span class="k">' + (r.fluid ? 'Pipe' : 'Belt') + ' load</span><span>' + fmt(r.rate) + ' / ' + r.cap + ' /min = <b>' + (r.belts).toFixed(2) + '</b></span></div>'
         + '<div class="row"><span class="k">Power</span><span>~' + fmt(r.mw) + ' MW</span></div>' : '')
    + io
    + (s.recipe && r && r.rate > 0.0001
        ? '<details id="sugg"' + (suggOpen ? ' open' : '') + '><summary>Relieve this line</summary><div id="suggBody">'
          + (suggOpen ? suggHtml(res) : '') + '</div></details>'
        : '')
    + '</div>';

  const rs = el('rsel');
  if (rs) rs.onchange = e => {
    s.recipe = e.target.value || null;
    if (s.recipe && s.mode === 'fixed') s.rate = 0;
    render();
  };
  const rc = el('rclear');
  if (rc) rc.onclick = () => { s.recipe = null; s.mode = 'auto'; s.rate = 0; render(); };
  p.querySelectorAll('.modes button').forEach(b => b.onclick = () => {
    s.mode = b.dataset.m;
    if (s.mode === 'off') s.rate = 0;
    if (s.mode === 'fixed' && !s.rate) s.rate = Math.round((res.slots[sel] ? res.slots[sel].rate : 0) * 10) / 10;
    render();
  });
  const ri = el('rin');
  if (ri) ri.onchange = e => { s.rate = +e.target.value || 0; render(); };
  const dg = el('sugg');
  if (dg) dg.ontoggle = () => {
    suggOpen = dg.open;
    if (dg.open) el('suggBody').innerHTML = suggHtml(res);
  };
}

function suggHtml(res) {
  const list = suggest(sel, res);
  if (!list.length) return '<span class="muted">No single recipe swap elsewhere lowers this line.</span>';
  const cur = res.slots[sel].rate;
  return '<table>' + list.map(x =>
    '<tr><td>s' + x.slot + ' &middot; ' + x.to.replace('Alternate: ', '') + '</td>'
    + '<td class="n">' + fmt(cur) + ' &rarr; <b>' + fmt(x.rate) + '</b>'
    + (x.newBusts.length ? ' <span class="tag" style="background:var(--bad-bg);color:var(--bad)">new bust: ' + x.newBusts.join(', ') + '</span>' : '')
    + '</td></tr>').join('') + '</table>'
    + '<span class="muted">Each row = one swap in another slot; the number is what this line would drop to. Offered info, not a promise it&rsquo;s globally better.</span>';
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
    .filter(([, b]) => b.p > 0.0001)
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
function load() { try { return migrate(JSON.parse(localStorage.getItem('facade-v1'))); } catch (e) { return null; } }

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
  rd.onload = () => { try { cfg = migrate(JSON.parse(rd.result)); sel = null; render(); } catch (err) { alert('That file is not valid planner JSON.'); } };
  rd.readAsText(f);
};
el('reset').onclick = () => {
  if (!confirm('Reset to the built-in facade seed? Unsaved changes are lost.')) return;
  cfg = seedConfig(); sel = null; render();
};
el('clear').onclick = () => {
  if (!confirm('Empty every slot?')) return;
  for (const s of Object.values(cfg.slots)) { s.recipe = null; s.mode = 'auto'; s.rate = 0; }
  sel = null; render();
};

render();
