# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Web-based demo for the "Shadow Circus" game idea. Part of the `game-demos` workspace; inherits the mandate from `../CLAUDE.md` (rogue-like, multi-player, co-op prototypes on the web).

Design source of truth is `concept.txt` (Korean). Core hook: physics-based **aerial juggling** — shadows take 2× damage while airborne, so the fun comes from chaining role-specific actions to keep enemies off the ground. Three roles (Aerialist / Thrower / Strongman) cover air-grab, ranged, and ground-launch; no single role can sustain a combo alone, so co-op is structural rather than cosmetic.

## Stack

Vanilla HTML + Canvas 2D + JS, no build step, no dependencies. Opens directly from `file://` — double-click `index.html` or serve the folder with any static server (`python -m http.server`).

## Architecture

- `index.html` — full-viewport `<canvas id="stage">` plus DOM overlays (`#hud`, `#combo`, `#roster`, `#heart-hud`, `#banner`, `#hint`). CSS drives all UI; the canvas never paints chrome. Loads `main.js` as a classic script so it runs without a dev server.
- `main.js` — everything else: state, physics, input, rendering, HUD updates.

Virtual stage is a fixed `1600 × 900` coordinate space, uniformly scaled to the window in `resize()` via `view.scale/offX/offY` applied through `ctx.setTransform`. Everything in the game speaks virtual coords; only the transform knows about the real canvas.

### State shape

One `state` object holds: `wave` progress + `spawnQueue`, live `enemies[]` / `projectiles[]` / `sparkles[]` / `floatTexts[]`, the combo (`combo`, `comboTimer`, `comboPeak`), `score`, `activeIdx`, a possibly-present `heart`, and `ended` ('win' | 'lose' | null). `players[]` is a fixed length-3 array; roles are mutable strings that can be rotated by the costume-swap action.

### Loop

Single `requestAnimationFrame` loop: `stepPhysics()` → `tickWaves()` → `render()` → HUD refresh. When `state.ended` is set, physics + waves are skipped but render keeps running so the banner + residual particles animate cleanly.

### Physics

Semi-implicit Euler with per-frame `GRAVITY = 0.55`:

- **Players.** Only the active player responds to keys. Horizontal is direct velocity; vertical is ballistic. Trampoline test runs only while `vy > 0` and rebounds to `-max(15, |vy|+4)`. Walls at `WALL_L/WALL_R`. Ground snaps at `GROUND_Y`. When riding a swing, position is slaved to the swing's pendulum formula and the rider's A/D adjusts `angularVel`.
- **Swings.** Two pendulums (`anchor`, `length`, `angle`, `angularVel`). `angularVel += -sin(angle) * k` each frame plus damping. A single rider owns the swing; dismount converts pendulum tangent to launch velocity.
- **Enemies.** Same gravity + walls. Grounded shadows walk toward `nearestAlivePlayer()`; airborne shadows coast. Landing airborne with `|vy| > 4` stuns briefly; `split` shadows fission into two small shadows on their first ground slam (tracked by `splitTier`). An enemy can be `grabbedBy` a player — while grabbed, physics is skipped and position is slaved to the grabber via `dragCargo()`. Heart-summoned shadows spawn with `airborne: true` so the Aerialist can catch them on their way down.
- **Projectiles.** Light gravity (`0.25×`), collide with enemies by circle test. See the "Thrower" role below for the airborne-only rule — crucially, grounded shadows are intentionally **not** popped up by knives anymore; that short-circuit used to let the Thrower self-solo. Forcing the launch to come from Strongman is what makes co-op mandatory.
- **Carried teammates.** Separate from `grabbed` shadows but share the same slot. A player with `p.carriedBy` set skips their own physics entirely and rides the carrier. Both `dragCargo()` and the release-path in `doAction` branch on whether the cargo has a `.role` field (teammate) vs not (shadow).

### Roles & actions (`J` = primary action)

The three roles are deliberately **dependent**. No role can solo. Each one has a hole the other two fill:

- **Strongman.** No direct damage. `J` checks for a grounded teammate within 72 via `nearestTeammate()` — if found, **tosses** them using `TOSS_PROFILE[role]` (Aerialist gets a big arc that reaches swing height, Thrower a medium arc, Strongman himself can't be tossed because only he has the action). If no teammate is adjacent, Strongman does an **uppercut** arc — launches grounded shadows into the air with `vy = -16.5` but deals **zero damage**. Without him nothing gets airborne.
- **Thrower.** Two-knife volley with slight spread. Knives **pass through grounded shadows** (visible spark, zero damage) and only deal damage to airborne targets: 3 dmg on a free airborne shadow, **5 dmg** on one pinned in the Aerialist's grip (`grabbedBy` set), 0 dmg on the Heart unless the Heart is currently `stunTimer > 0`. This is why grounded-only combat cannot kill anything.
- **Aerialist.** **Has no attack.** `J` only grabs or releases. Airborne with empty hands → grab the nearest airborne shadow within 100 or the nearest airborne teammate within 90. Holding → release with `facing * 17, -11` plus carrier momentum (shadow) or `facing * 11, -9` (teammate). A released shadow is flagged `flung` with `flungUntil = 70` — that flag is what lets it damage the Heart. On the ground she gets a `need air!` float and the action does nothing: she *has* to be launched by Strongman or standing on a swing to do anything.
- `W` = jump if grounded, mount nearby swing (`d < 90`) or dismount. Mounting/dismounting preserves any cargo (shadow or teammate).

### The Heart — three-role damage loop

The Heart (`state.heart`) is always armored *except* while `stunTimer > 0`, which is only triggered by one specific event: a flung shadow colliding with it.

```
Strongman uppercut (launch)
  → Aerialist catches in air + releases at Heart (flung = true, flungUntil = 70)
     → flung hits Heart → stunTimer = 150 (~2.5s) + direct damage (8 + combo/3)
        → Thrower knives land for 3 each during the stun window
```

Removing any one role breaks the loop: no Strongman ⇒ nothing gets airborne ⇒ Aerialist can't grab. No Aerialist ⇒ no fling ⇒ Heart never exposes. No Thrower ⇒ only the fling damage itself, very slow.

Flung collision bookkeeping lives at the end of the projectile step in `stepPhysics()`. `dealDamageRaw` is a separate entry point because flung impacts need to bypass the normal armored check (they *cause* the unarmored state in the same tick).

### Combo

`bumpCombo()` fires only when damage lands on an airborne target. `comboTimer = 90` (~1.5s); on timeout, combo snaps to 0. Combo is now **cosmetic** (gold coloring at `COMBO_MILESTONE = 15`) plus a small flung-impact bonus of `floor(combo/3)` extra Heart damage — no hard boss gate. The intention: the co-op chain itself is the boss gate.

### Waves & boss

`WAVES[]` is a fixed 5-wave table of `{small, giant, split}` counts. `tickWaves()` drains the spawn queue at roughly 0.75–1.5s intervals, then waits `waveClearDelay` frames before stepping to the next wave. After wave 5 clears, `spawnHeart()` adds the Heart to `state.enemies` with `type === 'heart'`; it's rendered specially, is immune while armored, periodically summons two small shadows, and emits a ground shockwave that hurts any grounded player.

### Test mode

`T` toggles `state.testMode`. When enabled, `tickWaves()` is skipped, enemies/projectiles/heart are all cleared, and combat is effectively frozen — but physics, swings, trampolines, tossing, grabbing, releasing, and knife-throwing all still work. Useful for iterating on co-op chains without pressure. The mode is host-authoritative: the guest's `T` keypress is a no-op; the state is broadcast like everything else via snapshot.

### Multiplayer (P2P, manual WebRTC)

Host-authoritative. Signalling is manual — the host creates an offer, pastes it to the guest (email/discord/etc.), the guest pastes back an answer, host accepts, connection opens. No signalling server needed, works from `file://` because the browser's own STUN reach is sufficient for ICE. SDP is base64'd JSON with `type + sdp` (pre-gathered full ICE, so only one paste round-trip per side).

Architecture:

- `net.role` is `'local'` | `'host'` | `'guest'`.
- Host runs the full simulation exactly as in single-player; every 2 frames (`state.t - net.lastSnapshotSent >= 2`, i.e. ~30Hz) it serializes `buildSnapshot()` and sends it over the data channel.
- Guest skips `stepPhysics()` and `tickWaves()` entirely. Its loop just `applySnapshot(net.lastSnapshotRecv)` when one has arrived, runs `tickClientFX()` to age sparkles/floats between snaps (so visuals don't freeze), and sends its own input when it changes via `netSendInputIfChanged()`.

**Slot assignment.** `HOST_SLOT = 0` (Aerialist), `GUEST_SLOT = 1` (Thrower). Assignment is asserted at three places:
1. `hostStart()` / `joinStart()` preset `net.localActive`, `state.activeIdx`, and `net.partnerActive` to the canonical slots. This wipes any stale selection left over from pre-connect single-player (where a user might have pressed `2`/`3`).
2. The `welcome` message carries `{yourSlot, hostSlot}` explicitly. Guest's welcome handler is guarded on `net.role === 'guest'`; host's `hello` handler on `'host'`.
3. Guest echoes `{type:'active', active:mySlot}` after welcome, ensuring the host's `net.remoteActive` is pinned to the guest's slot even if the `hello` message's `active` field is ever inconsistent.

**Active fields.** `state.activeIdx` drives UI; `net.localActive` drives physics. They are kept in lockstep by `setActive(i)` in every mode, so the two CANNOT drift. `getInputFor(i)` reads **only** `net.localActive` (self) and `net.remoteActive` (other peer on host). If both peers target the same slot, the host's local keys win (self-check runs first).

**Per-peer input events.** Continuous movement (A/D) is diffed and sent as `{type:'input', active, inp}` when it changes — guest only. One-shot events (J, W) are sent as `{type:'event', action, active}` — host dispatches to `doAction(players[active])` / `doJump(players[active])`.

**UI ownership indicators.** In multiplayer, the local peer's slot gets a gold ring + "YOU" label above the head, and the partner's slot gets a mint ring + "PARTNER" label. The roster shows matching pill badges. Guest learns the host's slot through `snap.activeIdx` (→ `net.partnerActive`).

Snapshot shape (`buildSnapshot()` / `applySnapshot()`):

- Flat primitives: `t, wave, score, combo*, ended, testMode`.
- `players[3]` — every mutable field, with object refs converted to indices: `onSwingIdx`, `carriedByIdx`, `grabbedRef = {kind:'p',idx} | {kind:'e',id}`.
- `swings[2]` — `{angle, angularVel, riderIdx}`.
- `enemies[]` — every enemy has a stable `id` (from `ENEMY_SEQ`) assigned at spawn time. `grabbedByIdx` stores the ref.
- `heart` — serialized separately because it is excluded from `enemies[]` on the wire (simpler). On apply it's re-pushed into `state.enemies`.
- `projectiles, sparkles, floatTexts` — sent verbatim; guest's `tickClientFX()` ages them between snapshots.

On apply, the guest rebuilds object references in the order: enemies (no refs yet) → players (can now resolve `grabbed` enemy by id) → enemy `grabbedBy` (players now exist) → swings (`rider` resolved) → heart. `renderRoster()` fires after apply so role changes propagate. `state.activeIdx` is *not* overwritten — the guest keeps their own local selection.

Non-goals for this demo: rollback, interpolation, prediction on the guest (so guest sees ~33ms lag), reconnect after disconnect, 3-peer support. All of those are explicit future work.

### HUD

All DOM-side. `refreshCombo()` is called every frame so the combo timer bar stays smooth; `updateHud()` writes wave/score/enemies; `renderRoster()` is only rebuilt on events that matter (active change, role swap, HP change). `showBanner()` + `resetRun()` handle the end-state flow; pressing `R` re-enters a fresh run in-place without reloading.

## Directory Structure

```
game-demos/
├── CLAUDE.md                        # workspace mandate
└── shadow-circus/                   # this demo
    ├── CLAUDE.md                    # this file
    ├── concept.txt                  # game design / fiction source of truth (Korean)
    ├── index.html                   # entry point — opens from file://
    └── main.js                      # game logic (vanilla, no build step)
```

Self-contained, no build step, no dependencies.
