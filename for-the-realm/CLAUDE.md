# CLAUDE.md

Guidance for Claude Code when working in `for-the-realm/`.

## Project

Web-based demo for a "For the King"-like: turn-based co-op with a small overworld and roll-slot combat. Part of the `game-demos` workspace; inherits the mandate from `../CLAUDE.md`. Third demo in the workspace alongside `../spider-web/` (turn-based tactical) and `../deep-descent/` (real-time co-op).

A single run: start at Crown Road → traverse a 7-node overworld → survive combat at each stop → beat the Ogre Lord at the final node. Heroes and relics persist across combats within a run; HP doesn't reset between nodes. Rest nodes fully heal.

Game design is in `concept.txt`.

## Stack

Vanilla HTML + JS + DOM/CSS. No build step, no WebGL, no canvas (combat is UI-heavy; DOM is the right tool). One runtime dependency: PeerJS loaded from CDN. Opens directly from `file://`.

## Architecture

Three files plus entry point. Classic scripts (no ES modules). Each module attaches its public surface to `window`.

| File | Role |
|---|---|
| `index.html` | Lobby, intro, map screen, combat layout, CSS, script load order. |
| `combat.js` | Pure combat sim on `window.Combat`. Per-encounter (not wave-based). |
| `map.js` | Pure overworld — node graph, edges, traversal, on `window.Map`. |
| `net.js` | PeerJS wrapper + loopback mock on `window.Net`. Copied verbatim from `../deep-descent/net.js`. |
| `main.js` | Glue: lobby, input routing, top-level render dispatch, dice animations, enemy turn scheduling, impact anims, SVG map renderer. |

Load order: `peerjs.min.js` (CDN) → `combat.js` → `map.js` → `net.js` → `main.js`.

## `combat.js` — pure simulation

All mutation happens here. Host calls these functions on input; guests never mutate, only render.

State shape (shared with `map.js`):

```
state = {
  tick, phase: 'intro'|'map'|'combat'|'loot'|'won'|'lost',
  heroes:   [{idx, class, name, hp, maxHp, focus, alive,
              assignedTo: playerId|null, defendMul, shieldedBy}],
  enemies:  [{idx, type, name, hp, maxHp, alive}],      // populated only during combat
  relics:   [relicId, ...],                             // persists across combats
  map:      {nodes, edges, partyNodeId, startNodeId, bossNodeId},
  currentEncounter: null | {nodeId, type, def},         // while combat is active, and briefly after
  turnOrder, turnIndex, current,
  actionState, enemyActionState,
  lootPool, log, result,
}
```

Key public functions (`window.Combat`):

- `startRun(assignments)` — returns a fresh run state in `phase: 'intro'`. Caller adds `state.map = Map.makeMap()`.
- `startEncounter(state, nodeId, encType)` — called from the map layer when stepping on a combat/boss node. Spawns enemies, refills focus, builds turn order, sets `phase: 'combat'`.
- `restAtNode(state)` — called from the map layer for rest nodes. Full heal + focus bump; phase stays `'map'`.
- `pickAction`, `pickTarget`, `toggleLock`, `rerollUnlocked`, `confirmAction` — hero turn handlers.
- `enemyAct(state, enemyIdx, rng)` — enemy picks target per its rule, rolls, applies damage.
- `clearEnemyAction(state)`, `advanceTurn(state)` — host-only pacing helpers.
- `pickLoot(state, relicId)` — adds relic, applies immediate effect, calls `returnToMap`.
- `returnToMap(state)` — clears combat slice and sets `phase: 'map'`. Caller marks the node completed via `Map.markCompleted`.
- `snapshot(state)` — JSON-clean copy for broadcast.

Catalogs:

- `HERO_DEFS`, `ACTIONS`, `ENEMY_DEFS` — as before.
- `ENCOUNTERS` — `skirmish`, `ambush`, `patrol`, `mixed`, `bossOgre`. Each has `{name, spawn: [enemyType,...], loot, flavor}`. Referenced by map nodes via `encType`.
- `RELICS` — 5-relic draft pool, effects in `rollAllDice`, `startEncounter`, `confirmAction`, `pickLoot`.

Dice: d6, hit on `>= DICE_HIT_MIN` (4). No crits in v1.

## `map.js` — pure overworld

- `NODE_DEFS` / `EDGE_DEFS` — the 7-node graph: start → n1 (skirmish) → rest → fork (n3a Darkwood archers / n3b Millstone bandits) → n4 (mixed band) → boss (Ogre Keep).
- `makeMap()` → `{nodes:[{id,x,y,type,encType,label,flavor,visited,completed}], edges, partyNodeId, startNodeId, bossNodeId}`.
- `canMove(map, toId)` / `neighborsOf(map, id)` — traversal queries.
- `move(state, toId)` — updates `partyNodeId`, marks the arrival node visited. Does NOT trigger encounters — `main.js` observes the arrival node's `type` and calls `Combat.startEncounter` or `Combat.restAtNode`.
- `markCompleted(map, nodeId)` — called from `main.js` once a node's encounter resolves.

Node coords are normalised `[0..1]`; the SVG renderer in `main.js` scales them into a 1000×700 viewport.

## `main.js` — glue

**Lobby** mirrors `../deep-descent/` with three hero-claim tiles. Lobby state is a thin `{players:[{id,name,hero}]}` payload broadcast as `{type:'lobby'}` snapshots. Claim commands travel as `{cmd:'claim', hero}` inputs.

**Combat flow** (host-driven):

1. Host clicks `Begin Run` (`{cmd:'startRun'}`) — only host can start, even via input channel.
2. Host calls `Combat.startRun(assignments)`, broadcasts `{type:'combat', state}`.
3. On each input (`pickAction`, `pickTarget`, `toggleLock`, `reroll`, `confirm`), host validates ownership + turn, calls the matching `Combat.*` function, broadcasts new snapshot.
4. If `state.current.kind === 'enemy'`, host schedules `setTimeout(Combat.enemyAct, 700ms)`. When it fires, it broadcasts the "damage applied" snapshot; a second timer after `1100ms` clears the enemy action state and calls `advanceTurn`.
5. Transitions to `loot` pause combat; any player in the party may click a relic card (`{cmd:'pickLoot'}`).
6. Phase `won`/`lost` shows the end banner; only host sees the "Back to lobby" button (`{cmd:'backToLobby'}`).

**Ownership rule**: the player whose Net.myId matches `hero.assignedTo` is the only one whose inputs advance that hero's turn. Unassigned heroes are controlled by the host (so 1-2 player games always work — the host bots the empty slots). Rule enforced in `handleHostInput`.

**Dice animation** is purely client-side. Each combatant's dice have a fingerprint (`H{idx}:{values}/{focusSpent}|E{idx}:{values}`). When the fingerprint changes after a snapshot, the client stamps `animsByKey[fp] = now + 550ms`; `renderDice` draws a shaking `?` during that window, then the final values. Because the fingerprint is deterministic, host and guests animate at the right time without a synchronized clock.

## Wire protocol (over `net.js`)

Same host-authoritative snapshot model as `../deep-descent/`. Inputs carry a `cmd` field:

- Lobby: `{cmd:'claim', hero:'hunter'|...|null}`, `{cmd:'startRun'}`, `{cmd:'backToLobby'}`
- Combat: `{cmd:'pickAction', action}`, `{cmd:'pickTarget', targetIdx}`, `{cmd:'toggleLock', slot}`, `{cmd:'reroll'}`, `{cmd:'confirm'}`, `{cmd:'cancelAction'}`
- Loot: `{cmd:'pickLoot', relicId}`

Snapshots: `{type:'lobby', players, phase}` or `{type:'combat', state}`.

## UI layout

```
┌──────────────────────────────────────────────────────┐
│  Wave 1/3 · Hunter's turn (YOU)          [relics]    │
├──────────────────────────────────────────────────────┤
│  PARTY                         FOES                   │
│  [Hunter   HP=== focus●●]      [Bandit HP===]         │
│  [Blacksmith HP=====]          [Bandit HP===]         │
│  [Scholar HP==]                [Bandit HP===]         │
├──────────────────────────────────────────────────────┤
│  Hunter — choose an action.                           │
│  [BOW SHOT] [QUICK STEP]                              │
└──────────────────────────────────────────────────────┘
                                          [combat log]
```

When picking target: the prompt says "click an enemy" and those combatants get `.target-pick` class (crosshair cursor + hover glow).

When rolling: the action bar swaps to `[die1] [die2] [die3] focus●● [Reroll (2)] [Confirm]`. Clicking a die toggles its lock.

## Testing

Same escalating surfaces as `../deep-descent/`:

1. **Loopback, single tab**: open `index.html`, tick Loopback, Create Party. Host bots all three heroes, plays solo. Fastest smoke test; catches state/flow bugs.
2. **Multi-tab, same machine**: 2-3 tabs. One hosts, others join. Host claims a hero, guests claim theirs. Host starts run. Keep tabs visible — background throttling breaks timing.
3. **Cross-network**: PeerJS default has STUN but no TURN. Expect 10-20% of real-world connections to fail silently on symmetric NAT.

Smoke test recipe in node:

```
global.window = global;
require('./combat.js');
const s = Combat.startRun({hunter:'p1', blacksmith:'p2', scholar:'p3'});
// drive turns manually, see concept.txt / combat.js for the handlers.
```

## Known limits (v1)

- No mid-run join (lobby only).
- No host migration — host leaving ends the run.
- Dice shake duration is fixed 550ms; not synchronised across clients beyond eventual consistency.
- Enemy AI is minimal: random or lowest-HP target.
- Relic effects are hand-coded in combat.js — no data-driven hooks yet.
- 1-player mode works but the host bots all unclaimed heroes (no meaningful solo design).

## Directory

```
for-the-realm/
├── CLAUDE.md              # this file
├── concept.txt            # design / fiction source of truth
├── index.html             # entry point
├── combat.js              # pure sim (host ticks; guest only reads snapshots)
├── net.js                 # PeerJS wrapper + loopback mock (copied from ../deep-descent/)
└── main.js                # lobby, input routing, DOM render, dice anim, enemy scheduling
```
