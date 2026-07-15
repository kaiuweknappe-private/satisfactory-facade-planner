# Facade Planner

Interactive planner for the Satisfactory giga-factory facade: the real slot grid
(8 slots × levels, L1 tall for refineries), live demand-driven rate propagation,
belt-load coloring per slot, and the up-only dataflow rule as an automatic check.

## Run

Open `index.html` in a browser. That's it — no build, no install, no server.
The browser is the runtime; F12 is the debugger.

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

Demand-driven: you set Space Elevator targets, demand propagates backward through
whichever slot produces each item (topologically sorted, cycle-guarded). Pinned
slots ("Max belt" / "Pin rate") supply first; the remainder splits across "From
demand" slots. It deliberately does **not** solve mixed constraint systems — an
unmeetable demand shows as a red deficit instead, which is how you actually
iterate in-game.

Config (slot assignments, targets, belt tier) autosaves to localStorage and can
be exported/imported as JSON.
