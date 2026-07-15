# Facade Planner

Interactive planner for the Satisfactory giga-factory facade: the real slot grid
(8 slots × levels, L1 tall for refineries), live demand-driven rate propagation,
belt-load coloring per slot, and the up-only dataflow rule as an automatic check.

**Live version:** https://kaiuweknappe-private.github.io/satisfactory-facade-planner/

## Run

Use the live link above, or open `index.html` in a browser — no build, no
install, no server. The browser is the runtime; F12 is the debugger.

The live version is served by GitHub Pages from this repo's `main` branch:
every push redeploys it automatically (takes ~1 minute; check the repo's
Actions tab for the "pages build and deployment" run).

## State & saving

Two layers, easy to confuse:

- **Autosave (invisible):** after every change the config is written to the
  browser's localStorage. Close the tab, come back, everything's still there —
  no file involved. But localStorage is **per site and per browser**: the live
  URL, a locally opened `index.html`, and another machine each have their own
  independent autosave. They never sync.
- **Save / Load JSON (explicit):** exports the config as a real file and reads
  it back. This is the way to back up a state, move it between the live URL
  and the local copy, or share it.

Rule of thumb: autosave keeps you from losing work; the JSON file is how a
state travels.

## Files

| File | What |
|---|---|
| `index.html` | markup + script wiring |
| `style.css` | all styling (light + dark theme via CSS custom properties) |
| `app.js` | the whole program: solver, checks, rendering, JSON save/load |
| `data/game-data.js` | trimmed recipe DB (276 machine recipes, 152 items) — **generated, don't hand-edit** |
| `data/sf-data-full.json` | full SatisfactoryTools dump the trim is derived from |
| `scripts/trim-data.js` | regenerates `game-data.js` from the full dump (`node scripts/trim-data.js`) |

## Data

Recipes come verbatim from [greeny/SatisfactoryTools](https://github.com/greeny/SatisfactoryTools)
(`data/data.json`, itself parsed from the game's own `CommunityResources/Docs/Docs.json`).
The **only hand-typed numbers** are belt/pipe throughputs in `app.js`
(`BELTS`: Mk.1 60 → Mk.6 1200/min; `PIPE`: 600 m³/min) — the dump doesn't carry them.

## How the solver works

Demand-driven: pin the end-product slots at a rate ("Pin rate"), and demand
propagates backward through whichever slot produces each item (topologically
sorted, cycle-guarded). Pinned slots supply first; the remainder splits across
"From demand" slots. Pinned end-product output shows as **excess** in the
Production panel — that's what leaves the factory.

Slot rate modes:

- **From demand** — makes exactly what the slots above ask for (default)
- **From supply** — bottom-up: runs as fast as leftover input on the belts
  allows (imported inputs don't limit it; the belt cap does). Demand-driven
  consumers are served first; leftovers contested by several supply slots
  are split max-min fair (equal shares, unused share redistributed)
- **Max belt** — pegged at one full belt/pipe
- **Pin rate** — fixed output; this is also how you set factory targets
- **Off** — 0/min without unassigning the recipe

It deliberately does **not** solve mixed constraint systems — an unmeetable
demand shows as a deficit warning instead, which is how you actually iterate
in-game.

**"Relieve this line"** (in the slot inspector): tries every recipe swap in
every other slot and lists the ones that would lower the selected line, with
the resulting rate and a flag if the swap creates a new belt-bust elsewhere.
Offered info, not a promise it's globally better.

Power is estimated from a hand-typed machine-MW table (`MACHINE_MW` in
`app.js`); variable-power machines (Particle Accelerator etc.) use the
recipe's own average instead.

Config (slot assignments, modes, belt tier) autosaves to localStorage and can
be exported/imported as JSON.
