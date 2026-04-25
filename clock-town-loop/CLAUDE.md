# CLAUDE.md

Guidance for Claude Code when working in `clock-town-loop/`.

## Project

Web-based demo of "Clock Town Loop" — a co-op rogue-like where each "loop" is one
day in the walled town of Heimel. Reset at midnight when the Archon machine
sweeps the streets. Three travelers don't reset; they accumulate map knowledge
and a Memory Vault across loops. Design source of truth: `concept.txt`.

Part of the `game-demos` workspace; inherits the workspace mandate (rogue-like,
multi-player, co-op).

## v1 demo scope

The demo is **single-player** to keep the prototype small. The unique mechanics
the demo demonstrates:

1. **Bell-tick turns** — 24 ticks/day; move=1, search=2, mark/vault/tower=free.
2. **Loop reset** — at tick 24 (midnight), if you're not in a safe room
   (inn cellar, marked `I` on the layout), you die. Either way the town resets.
3. **Memory Vault** — Tower Key Fragments stashed at the vault tile (1,1)
   persist across loops. Inventory wipes on reset; vault doesn't.
4. **Coal Marks** — press `M` to mark/unmark the current tile. Persist across
   loops, NPC-invisible. Player's meta-map.
5. **Archon adaptation** — at end of loop, the most-visited NON-SAFE tile of
   that loop becomes Archon's patrol tile next loop. Stepping on it is instant
   death. Forces the player to vary their route.
6. **Win** — stash 3 fragments, then step on a tower tile (`T`) and press `E`.

Multiplayer (1-3 players) is in the roadmap but not implemented; see `../for-the-realm/net.js`
for the PeerJS pattern to copy when adding it.

## Stack

Vanilla HTML + Canvas 2D + JS, no build step, no dependencies. Classic scripts
attaching to `window.X`. Opens directly from `file://` or via the bundled
`serve.js`.

## Architecture

| File | Role |
|---|---|
| `index.html` | Entry — embedded CSS, canvas, side panel HUD, script load order. |
| `town.js` | Pure data: tile layout (string array), NPC defs + routines, exported on `window.Town`. |
| `sim.js` | Pure simulation: state shape, all action handlers, tick/loop/midnight logic, on `window.Sim`. |
| `main.js` | Canvas renderer, keyboard input, HUD/log/banner DOM updates, rAF loop for the patrol pulse. |
| `serve.js` | Tiny static server, default port 8786. |

Load order: `town.js` → `sim.js` → `main.js`. Each is a classic IIFE.

## `town.js`

`LAYOUT` is a 12×18 string array. Tile codes:

| Code | Meaning | Walkable | Safe |
|---|---|---|---|
| `#` | wall | no | — |
| `.` | street / floor | yes | no |
| `+` | door (cosmetic; just a walkable floor) | yes | no |
| `I` | inn cellar | yes | **yes** |
| `B` | bakery interior (NPC home) | yes | no |
| `W` | watchman post (NPC home) | yes | no |
| `M` | market square | yes | no |
| `D` | dock (flavor) | yes | no |
| `S` | search spot | yes | no |
| `T` | tower entrance | yes | no |

Things NOT in the layout but defined in `town.js`:

- `SPAWN = {x:2,y:2}` — inside the inn cellar (an `I` tile, so day starts safe).
- `VAULT_AT = {x:1,y:1}` — also an `I` tile. Player must stand here and press
  `V` to stash fragments.
- `SEARCH_SPOTS` — auto-collected from `S` tiles in the layout.
- `NPCS` — array of `{id, name, glyph, color, route(tick)->{x,y}}`. Routes are
  pure: same tick → same position. NPC branches (planned) would happen in
  `sim.js`, not in the route function.

If you change the layout, verify the spawn, vault, and tower remain reachable
without diagonals; in particular check that doors in walls have a passable tile
above AND below them (an early bug had row 3 col 5 as `#`, sealing the upper
section off from everything south of it).

## `sim.js` — pure simulation

State shape (kept minimal — no mid-loop invariants beyond what's listed):

```
state = {
  loop:            int,                                // 1-indexed
  tick:            int 0..24,                          // 24 = midnight transition
  phase:           'play' | 'won' | 'dead',           // (no 'vault' yet — kept for future)
  traveler:        {x, y, alive, inventory: [itemId]},
  coalMarks:       [{x, y, note}],                     // persist
  vault:           {fragments: int, item: itemId|null},// persist
  archon:          {patrolTile: {x,y}|null,            // computed at prev loop end, kills on contact
                    visits: {"x,y": count},            // heatmap for THIS loop
                    patrolDeath: bool},
  spawnedFragment: {x,y}|null,                         // per-loop hidden fragment location
  searchedTiles:   ["x,y", ...],                       // per-loop, prevents re-search
  log:             [string, ...],                      // capped at 40, newest first
  dead:            string|null,                        // cause of death (null otherwise)
}
```

What persists across loops: `loop`, `coalMarks`, `vault`, `archon.patrolTile`.
What resets: everything else. See `freshLoop()` for the exact reset.

Key public functions on `window.Sim`:

- `newRun()` → fresh state.
- `tryMove(state, dx, dy)` — one-tile cardinal move; respects walls. Bumps
  visit counter for archon adaptation.
- `trySearch(state)` — only on `S` tiles. 2 ticks. Reveals fragment if this
  spot is `spawnedFragment`. Each spot can be searched once per loop.
- `tryMark(state)` — toggles a coal mark on the current tile. Free (no tick).
- `tryVault(state)` — only at `VAULT_AT`. Moves all fragments from inventory
  into `state.vault.fragments`. Free.
- `tryEnterTower(state)` — only on `T` tile. Requires `vault.fragments >= 3`.
  Sets phase to `won`. Free.
- `tryWait(state)` — pass 1 tick.
- `tryReset(state)` — instant-die (forfeit the day).
- `continueAfterDeath(state)` — advances loop counter, computes patrol tile
  from the failed loop's heatmap, calls `freshLoop`. Called from main.js when
  the dead banner's Enter is pressed.

The tick advance happens inside each action via `advanceTick`. When tick
reaches `SWEEP_TICK` (24), `midnight()` fires:

- traveler on a safe tile → `endLoop` (advance loop, fresh day).
- traveler not on a safe tile → die; phase = `'dead'`.

`endLoop` computes `archon.patrolTile` BEFORE clearing visits. The most-visited
non-safe tile wins (ties broken by iteration order, which is fine for a demo —
it's deterministic given the action sequence).

## `main.js` — render + input

- Canvas is sized `T.W * 36` × `T.H * 36`. Each tile 36px.
- `render()` is called after every input. A separate rAF loop redraws map
  + traveler + NPCs (NOT HUD/log) only when there's a patrol tile to pulse,
  to avoid redrawing the DOM panels every frame.
- Inputs are simple key→fn dispatch (`KEYS` map). When phase is `'dead'`,
  Enter/Space calls `Sim.continueAfterDeath` and re-renders. When phase is
  `'won'`, the only path forward is a page reload (button in banner).

## Wire protocol

None. Single-player. When adding multiplayer, copy `../for-the-realm/net.js`
and add a host/guest split similar to that game: host owns the state, guests
send commands and render snapshots.

## Testing

No automated harness. Smoke tests via node:

```
global.window = global;
require('./town.js');
require('./sim.js');
const s = Sim.newRun();
Sim.tryMove(s, 1, 0); ...
```

Manual: `node serve.js` then http://127.0.0.1:8786, drive with keyboard.

A "good first run" is reachable in <14 ticks if the fragment lands at (10,3)
or (11,3): inn → market door → upper street → search → return → vault.

## Known limits (v1)

- Single-player only.
- One safe room (inn cellar). Concept lists three; map only realises the inn.
- No NPC branches yet — baker/watchman just walk their routes; no
  conditional events (poisoned bread, dropped key, etc.).
- Search spots reset every loop; no persistent "I searched here last time"
  marker beyond what the player draws via coal marks.
- Archon's adaptation is the most-visited tile only. Concept calls for one
  adaptation per loop accumulating, not replacing — patrols would be paths,
  not points. Deferred.
- No items beyond the Tower Key Fragment. No Stopwatch / Forged Letter /
  Sealed Note from the concept doc.
- Win banner offers only "reload page" — no proper post-game state.

## Directory

```
clock-town-loop/
├── CLAUDE.md      # this file
├── concept.txt    # design / fiction source of truth (Korean)
├── index.html     # entry point
├── town.js        # map data + NPC defs (window.Town)
├── sim.js         # pure simulation (window.Sim)
├── main.js        # canvas render + input + DOM glue
└── serve.js       # static dev server, port 8786
```
