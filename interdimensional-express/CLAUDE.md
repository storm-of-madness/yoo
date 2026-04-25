# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Web-based demo for the "Interdimensional Express" defense-game pitch. Part of the `game-demos` workspace; inherits the mandate from `../CLAUDE.md`: prototype game ideas as working web demos.

Game design is described in `concept.txt`. The original pitch was a card-by-car roguelike; it was pivoted to a side-scrolling two-role co-op defense game — that redesign is what `concept.txt` and the code now reflect.

## Stack

Vanilla HTML + JS + Canvas 2D, no build step, no dependencies. Opens directly from `file://` — double-click `index.html` or serve the folder with any static server (`python -m http.server`, etc.).

## Architecture

- `index.html` — full-viewport `<canvas id="game">` plus four fixed `.panel` HUD overlays (top-left run info, top-right train/engine, bottom-left commander controls, bottom-right engineer controls) and a centered `#banner` + `#toast`. Loads `main.js` as a classic (non-module) script so it works without a dev server.
- `main.js` — single IIFE. Organized top-to-bottom as: canvas setup → constants → data tables (`MAPS`, `UNIT_TYPES`, `ENEMY_TYPES`) → `state` object → geometry helpers → init (`newGame` / `loadMap`) → input binding → spawning → update subsystems → render subsystems → HUD → `start()`.

### Scene / coordinate model

All entity positions (train cars, units, engineer, enemies, traps, projectiles, FX) are **world-space** x-coords; the train is pinned at a fixed world position via `engineCenterX() = W * (1 - TRAIN_RIGHT_PAD) - ENGINE_W/2`. Non-engine cars extend leftward at `firstCarCx - (idx-1) * (CAR_W + COUPLER_GAP)`; `carBounds(idx)` is the single source of truth for per-car rect. `GROUND = 0.74 * H` is the wheels line.

`state.camX` tracks the engineer — each frame `updateCamera` smooth-lerps toward `engineer.x - W/2` (factor `dt*14`, roughly 150ms catch-up). `render()` applies `ctx.translate(-state.camX, 0)` once, so all world-space draws automatically project to screen. Mouse-based code (click handlers, `drawSlotHover`) converts screen → world via `mouseX + state.camX`. Enemy spawn positions and off-screen removal use `state.camX ± W` bounds so they always appear just outside the visible area regardless of camera pan.

### Parallax / backdrop

Two motion sources stack: **train forward motion** (`state.parallax` grows by `trainSpeed * dt` each frame) and **camera pan** (`state.camX`). Both contribute to the scrolling backdrop. Silhouettes use `offset = (state.parallax + state.camX) * factor`, so far layers respond slowly and near layers move in lockstep. Track ties shift by `((parallax + camX) % tieSpacing)`. A `state.dust` pool of 70 world-space particles has its own inward velocity equal to `trainSpeed * particle.factor` (speed lines); they wrap around `[camX-20, camX+W+80]` so they always streak across the visible area.

Net effect: when the train rolls and the engineer stands still, the whole world slides left past a fixed train. When the engineer walks, the camera pans and the backdrop slides with it (parallaxed), keeping the engineer centered.

### Train / cars / slots

`state.train.cars[0]` is always the engine (HP matters for defeat/speed), indices 1..N are flat cars with `SLOTS_PER_CAR` (2) roof slots each. `slotPosition(carIdx, slotIdx)` computes a screen point; `findSlotAt(sx, sy)` is the picker for mouse clicks. When a non-engine car is destroyed (`destroyCar`), units on it are removed and every unit/enemy with a higher `carIdx` / `targetCar` is shifted down by one so indices stay contiguous.

### Roles / input split

Local co-op on one keyboard. Commander is mouse + `1`/`2`/`3` (select unit type); left-click deploys on a slot, right-click dismisses with 50% refund. Engineer is `A`/`D` to walk (clamped between `trainLeftEdge()` and `trainRightEdge()`), hold `E` for the context action, and `B` to build a new car at the back coupling. The `keydown` handler uses a `wasDown` check to ignore OS auto-repeat for one-shot keys (`1/2/3/b/r`).

### Engineer action priority

`updateEngineer` picks one action per frame while `E` is held, in order: (1) nearest trap within 70px → disarm (progress bar, 2.4s); (2) at engine and stalled/damaged → restart/repair (progress only for stall); (3) on a damaged non-engine car → passive repair. Releasing `E` clears `action` and resets `progress`.

### Enemy state machines

`updateEnemyAI` branches on `e.kind` (`ground`/`sab`/`air`). Ground: `approach` → `climb` → `onboard` (attack nearest same-car unit, else the car itself). Sab: `approach` → `plant` → `retreat` (plants a `traps[]` entry with a fuse; on detonation, damages engine and sets `stalled + stallTimer`). Air: `approach` with 2D vector steering onto the target roof; on landing it mutates `e.kind = 'ground'` and enters the `onboard` branch next frame — this is deliberate so air enemies share all onboard logic without duplicating it. Draw order keys off both `state` and `kind` so climbers/onboards render in front of cars.

### Units / projectiles

Ranged units (`rifle`, `cannon`) fire straight-line projectiles that pick the nearest enemy within a tolerance at impact (cannons add splash). Melee units (`guard`) only target onboard enemies on the same car and apply damage instantly with a `slash` FX. Unit HP is damaged by adjacent onboard enemies; `u.flashT` drives a white-flash render pulse.

### Progression

`checkMapComplete` requires **all three** of: `distance >= map.length`, `bossSpawned`, and no remaining enemies. Distance stops accruing at map length, so the train visually parks at a "station" while the guardian fight resolves. Map 3 complete → `status: 'victory'`. Engine HP ≤ 0 → `status: 'defeat'`. Both show a persistent `#banner`; `R` calls `newGame()` which wipes train/units and reloads map 0.

## Directory Structure

```
interdimensional-express/
├── CLAUDE.md      # this file
├── concept.txt    # design / fiction source of truth (post-pivot defense pitch)
├── index.html     # entry point — opens from file:// or static server
└── main.js        # game logic (vanilla, no build step)
```
