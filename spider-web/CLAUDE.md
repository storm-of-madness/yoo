# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Web-based demo for a "spider web" game idea. Part of the `game-demos` workspace; inherits the mandate from `../CLAUDE.md`: prototype game ideas as working web demos.

Game design is described in `../concept.txt` (adventurers traverse a giant spider's web, vibrations attract the spider, treasure in the spider's belly).

## Stack

Vanilla HTML + JS + WebGL2, no build step, no dependencies. Opens directly from `file://` — double-click `index.html` or serve the folder with any static server (`python -m http.server`, etc.).

## Architecture

- `index.html` — full-viewport `<canvas id="gl">` plus a tiny `#hint` overlay listing controls; loads `main.js` as a classic (non-module) script so it works without a dev server.
- `main.js` — WebGL2 setup + GLSL ES 3.00 shaders as inline template strings, orbit-camera state, mouse/wheel handlers, and the render loop.

Scene: the fragment shader ray-marches a 3D orb web as an SDF. `mapWeb(p)` treats the web as a thin disc in the XY plane — for each fragment it uses the ray's angle to pick the bounding sector (two spokes), then takes the min distance to those two spokes and the 12 ring chords within that sector, giving an O(RINGS) SDF regardless of spoke count. A hub sphere at origin uses a separate material id for the spider's lair. `map(p, out matId)` returns both.

Camera: always targets the player (`cam.target` derived from `PLAYER.pos` inside `camBasis()`), so the view is locked to Ivor. Left-drag orbits (yaw/pitch around the player), wheel exponentially zooms distance. Pitch is clamped shy of the poles; near-vertical views swap to Z as reference up to avoid gimbal flip. Right-click and pan are intentionally not wired.

Party & intersections: `spokePos(ring, spoke)` is the single source of truth for every lattice point — characters, pick targets, and the shader's math all agree on the same formula. `CHARACTERS[]` pins three adventurers to adjacent outermost spokes (`RINGS` / spokes 15, 0, 1) with Ivor flagged `isPlayer`. `INTERSECTIONS[]` pre-enumerates every ring × spoke crossing for picking. The HTML `#roster` panel highlights the player with a `YOU` tag.

Click-to-move: drag threshold distinguishes click from orbit. On a true click, `pickIntersection(sx, sy)` projects every intersection into screen space and returns the nearest within ~26 px; the menu only shows if the hit is adjacent to the active character. Selecting "Move to here" calls `doPlayerMove()`. While the menu is open, `uPickPos` parks a pulsing cyan marker on the selected intersection (matId 5).

Turn system (in `main.js`):
- `state.globalTurn` advances by 1 every time a character moves. `state.activeIdx` cycles Ivor → Lira → Orren; only the active character can move, and only to an `isAdjacent` intersection.
- Each move drops a vibration at the destination with `ttl = VIBRATION_TTL` (3). After every turn all vibrations decrement and expired ones are pruned. Active vibrations render as yellow pulsing halos (matId 7) floating just in front of the web.
- Every `SPIDER_EVERY` (10) global turns the big spider acts via `doSpiderTurn()`: two BFS passes (from spider, then from the chosen vibration) pick the closest vibration and the spider-adjacent node that minimises graph distance to it. The spider moves one step.
- `checkBattle()` fires after every move (player or spider): if any character sits on the spider's node or on an adjacent node, `state.battle` is set and a red HUD banner appears.

Scene entities: the shader receives `uChar[3]`, `uCharCol[3]`, `uSpider`, `uAdj[16]`, `uVib[6]`, `uPickPos`, and `uActiveIdx`. Material ids 0–7 are silk / spider / char₀ / char₁ / char₂ / pick / adjacency / vibration; the active character gets an extra pulsing glow driven by `uActiveIdx` inside the shader. `mapSpider()` adds eight radial leg capsules around the body sphere.

Animation: `anim.chars[i]` and `anim.spider` each hold `{from,to,t0,duration,onDone}`; `tickAnim()` smoothsteps positions per-frame. `busy()` blocks clicks + hides adjacency markers while any animation is running. Callbacks chain the player move → optional spider move → battle check so everything resolves in sequence.

## Directory Structure

```
game-demos/
├── CLAUDE.md                        # workspace mandate (genre: rogue-like, multi-player, co-op)
├── .claude/
│   └── agents/                      # shared sub-agents (inherited by all demos)
│       ├── game-director.md         # content design: maps, monsters, characters, items
│       ├── game-architect.md        # entity/state/invariant review — use before new systems
│       └── game-play-implementer.md # rules, turn logic, AI behavior (no graphics/network)
└── spider-web/                      # this demo
    ├── CLAUDE.md                    # this file — demo-specific architecture notes
    ├── concept.txt                  # game design / fiction source of truth
    ├── index.html                   # entry point — opens from file:// or static server
    └── main.js                      # game logic (vanilla, no build step)
```

Each demo is self-contained — no build step, no dependencies. Workspace-level sub-agents are available to every demo.
