# Monster Gourmet — Demo Design Notes

Companion to `concept.txt`. Covers system-level choices for the demo build
so the implementation stays coherent as we iterate.

## Scope of this demo

Single floor, 1–3 player co-op, one dungeon run, no meta-progression yet.
Goal: validate the core loop — move through randomly generated rooms,
hunt monsters, pick up dropped ingredients, manage freshness in a
private inventory, see another peer's character moving in the same world.

Not in scope yet: cooking pots, recipes, buffs/debuffs, boss, pets,
meta recipe book, character stats influencing gameplay.

## High-level architecture

```
+----------------+          PeerJS (WebRTC DataChannel)         +----------------+
|  Host (peer A) |<-------------------------------------------->|  Guest (peer B)|
|                |                                               |                |
|  World state   |       INPUT   : {seq, move, jump, attack...}  |  Local player  |
|  (authoritative|       STATE   : {t, players[], monsters[],    |  Camera/render |
|   tick)        |                  drops[]}                     |  Inventory     |
|  Dungeon gen   |       EVENT   : {pickup, drop, hit}           |  Context menus |
|  Inventory gate|                                               |                |
+----------------+                                               +----------------+
```

The host runs the simulation. Guests send input at ~30 Hz; host broadcasts
a state snapshot at ~20 Hz. Inventories are local — only `pickup` /
`drop` events cross the wire.

## Modules (under `src/`)

| file           | responsibility                                         |
|----------------|--------------------------------------------------------|
| `main.js`      | bootstrap, game loop, lobby glue                       |
| `rng.js`       | seeded PRNG (mulberry32) for shared dungeon gen        |
| `dungeon.js`   | room layout, tile map, spawn points                    |
| `player.js`    | player entity, input-driven motion, attack swing       |
| `monsters.js`  | monster defs + simple patrol AI, drop table            |
| `items.js`     | item definitions, freshness math, efficiency buckets   |
| `inventory.js` | per-player inventory + UI binding                      |
| `contextmenu.js` | right-click menu for world items and inventory slots |
| `input.js`     | keyboard/mouse state, click routing                    |
| `renderer.js`  | canvas rendering, camera, HUD overlay                  |
| `network.js`   | PeerJS host/join, input/state/event protocol           |
| `ui.js`        | lobby, inventory panel DOM, status modal               |

## Dungeon generation

Linear left-to-right sequence of rooms; each room is a rectangle of
32px tiles with a floor row, some internal platforms, and left/right
openings. Generation uses a seeded PRNG so host and guests produce the
same map from the same seed.

1. Pick `roomCount` in [4..8].
2. For each room:
   - `w` in [12..24], `h = 14` tiles.
   - Carve floor on row `h-1`.
   - Place 1–3 platforms at random heights and widths.
   - Carve left/right door opening (2 tiles tall) on the floor row.
3. Concatenate rooms horizontally. Global `worldWidth = Σw`.
4. Spawn monsters per room (0–3), weighted to match the room's
   "biome" tag (slime/mushroom/meat).
5. Pick player spawn = top-left of room 0.

## Entities

### Player
- `pos, vel, size(28×40), grounded, facing, hp, inventory, peerId, name`
- Gravity `g = 2000 px/s²`. Move speed 220 px/s. Jump velocity 650 px/s.
- Attack: spawns a short-lived hitbox in front (cursor direction) for 120 ms.

### Monster
- Patrols between two x-targets; drops a food item from its `dropTable`
  when hp hits 0. Drop freshness starts at 100.

### Drop (world item)
- `{id, defId, pos, freshness, decayPerSec, createdAt}`
- Freshness ticks down every frame. World despawns at freshness ≤ -20
  (gives a small grace period for "rotten" items).

## Context menu protocol

Right-click anywhere triggers a DOM lookup:
1. If the click overlaps a world drop → world item menu.
2. Else if the click lands on an inventory slot → slot menu.
3. Else → no menu.

Menus are absolutely-positioned `<div>`s with three entries:
- World: `[label: name] [status] [acquire]`
- Slot:  `[label: name] [status] [drop]`

Left-click on a menu item fires the action then closes the menu.
Any outside click or Escape also closes it.

## Status modal

Single shared `<div>` re-used for any item. Fields:
- name, kind (food/tool)
- freshness bar + numeric value, efficiency label (신선함/보통/시듦/상함)
- base effect description (from item def)
- estimated seconds until "Rotten"

## Freshness math

```
efficiency(freshness) =
  freshness >= 80 → 1.00
  freshness >= 50 → 0.75
  freshness >= 20 → 0.40
  else            → 0.10

tickFreshness(item, dt, inInventory, hasWarmLunchbox):
  if item.kind != 'food': return
  rate = item.def.decayPerSec
  if inInventory && hasWarmLunchbox: rate *= 0.3
  item.freshness -= rate * dt
```

Efficiency is what a future cooking system will multiply into buffs;
for the demo we just surface it in the status modal.

## P2P protocol

Channel: single PeerJS DataConnection per peer pair. Messages are JSON.

```
// host → guests (broadcast)
{ t: 'state', tick, players: [{id, x, y, vx, vy, facing, hp}], 
              monsters: [{id, x, y, hp}], 
              drops: [{id, defId, x, y, freshness}] }

// host → guests
{ t: 'event', kind: 'pickup'|'drop'|'hit', ... }

// guest → host
{ t: 'input', seq, left, right, jump, attack, mouseX, mouseY }

// guest → host  (requested action on a world item)
{ t: 'req_pickup', dropId }
{ t: 'req_drop', item }     // full item payload; host creates a world drop
```

The host never trusts client positions — input-only. Pickups only succeed
if the drop still exists on the host and the player is within range.

## Open questions / follow-ups

- Combat feel: attack currently is a single hitbox. Replace with arc
  swing + hit frames once monster variety grows.
- Cooking: out of scope for this demo; pots and recipes land next.
- Reconciliation: guests just snap to host state; no client-side
  prediction yet. Fine at LAN/low-latency; revisit if it feels laggy.
- Character classes: stat table exists in `concept.txt` but the demo
  uses a single neutral character. Wire stats after cooking lands.
