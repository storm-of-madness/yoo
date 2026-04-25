// sim.js — pure simulation for Clock Town Loop. Attaches to window.Sim.
//
// State shape:
//   {
//     loop:       int (1-indexed),
//     tick:       int 0..24 (24 = midnight, sweep happens transitioning to next loop),
//     phase:      'play' | 'vault' | 'won' | 'dead',
//     traveler:   {x, y, alive, inventory: [itemId, ...]},
//     coalMarks:  [{x, y, note}],          // persists across loops
//     vault:      {fragments: int, item: itemId|null},  // persists across loops
//     archon:     {patrolTile: {x,y}|null, // computed at end of prev loop, kills on contact this loop
//                  visits: {"x,y": count}, // heatmap for this loop
//                  patrolDeath: bool},     // true if traveler walked onto patrol tile
//     spawnedFragment: {x,y}|null,         // per-loop hidden fragment location (one S tile)
//     searchedTiles: ["x,y", ...],         // per-loop, prevents re-searching
//     log:        [string, ...],           // recent events, newest first, capped
//     dead:       string|null,             // cause of death
//   }

(function () {
  'use strict';
  const { W, H, isWall, isSafe, isSearch, isTower, SEARCH_SPOTS, SPAWN, VAULT_AT, NPCS } = window.Town;

  const TICKS_PER_DAY = 24;
  const BELL_TICK = 22;          // warning bell starts
  const SWEEP_TICK = 24;          // archon emerges
  const FRAGMENTS_TO_WIN = 3;
  const STOPWATCH_GAIN = 4;       // free-move ticks granted by bread

  const DIALOG = {
    baker: [
      'Strange — I always knock off at bell-10. Try the loaf I leave behind.',
      'Time blurs. Yet my hands know the dough.',
      'My bread tastes of yesterday I cannot remember.',
    ],
    watchman: [
      'I patrol till the bell. The tower is the only door I cannot open.',
      'Sometimes at bell-20 my keys slip. Twin loops, twin slips.',
      'The Archon walks at midnight. Stay inside, traveler.',
    ],
  };

  function key(x, y) { return x + ',' + y; }

  function pushLog(state, msg) {
    state.log.unshift('[L' + state.loop + ' t' + state.tick + '] ' + msg);
    if (state.log.length > 40) state.log.length = 40;
  }

  function freshLoop(state) {
    state.tick = 0;
    state.phase = 'play';
    state.traveler.x = SPAWN.x;
    state.traveler.y = SPAWN.y;
    state.traveler.alive = true;
    state.traveler.inventory = [];
    state.searchedTiles = [];
    state.dead = null;
    state.archon.visits = {};
    state.archon.patrolDeath = false;
    state.droppedBread = null;
    state.droppedShard = null;
    state.stopwatchTicks = 0;
    state.bakerEvent = false;
    state.watchmanEvent = false;
    // Pick one search spot to hide a fragment in.
    const i = Math.floor(Math.random() * SEARCH_SPOTS.length);
    state.spawnedFragment = { x: SEARCH_SPOTS[i].x, y: SEARCH_SPOTS[i].y };
    pushLog(state, 'You sense a fragment near ' + state.spawnedFragment.x + ',' + state.spawnedFragment.y + '.');
  }

  function newRun() {
    const state = {
      loop: 1,
      tick: 0,
      phase: 'play',
      traveler: { x: SPAWN.x, y: SPAWN.y, alive: true, inventory: [] },
      coalMarks: [],
      vault: { fragments: 0, item: null },
      archon: { patrolTile: null, visits: {}, patrolDeath: false },
      spawnedFragment: null,
      droppedBread: null,
      droppedShard: null,
      stopwatchTicks: 0,
      bakerEvent: false,
      watchmanEvent: false,
      searchedTiles: [],
      log: [],
      dead: null,
    };
    freshLoop(state);
    pushLog(state, 'Day breaks over Heimel. Find the tower\'s key.');
    return state;
  }

  // ---------- action API ----------
  // Each action mutates state and advances the tick by its cost.
  // Caller is responsible for checking phase === 'play' and traveler.alive.

  function tryMove(state, dx, dy) {
    if (state.phase !== 'play' || !state.traveler.alive) return;
    const nx = state.traveler.x + dx;
    const ny = state.traveler.y + dy;
    if (isWall(nx, ny)) return;
    state.traveler.x = nx;
    state.traveler.y = ny;
    bumpVisit(state, nx, ny);
    if (state.stopwatchTicks > 0) {
      state.stopwatchTicks--;
    } else {
      advanceTick(state, 1);
    }
    pickupItems(state);
    checkPatrolDeath(state);
  }

  function pickupItems(state) {
    const { x, y } = state.traveler;
    if (state.droppedBread && state.droppedBread.x === x && state.droppedBread.y === y) {
      state.droppedBread = null;
      state.stopwatchTicks += STOPWATCH_GAIN;
      pushLog(state, 'You pocket the loaf. Stopwatch primed: ' + STOPWATCH_GAIN + ' free moves.');
    }
    if (state.droppedShard && state.droppedShard.x === x && state.droppedShard.y === y) {
      state.droppedShard = null;
      state.traveler.inventory.push('fragment');
      pushLog(state, 'You grab the watchman\'s dropped shard. Fragment in pocket.');
    }
  }

  function tryTalk(state) {
    if (state.phase !== 'play' || !state.traveler.alive) return;
    const { x, y } = state.traveler;
    for (const npc of NPCS) {
      const p = npc.route(state.tick);
      if (Math.abs(p.x - x) + Math.abs(p.y - y) <= 1) {
        const lines = DIALOG[npc.id] || ['...'];
        const line = lines[(state.loop + state.tick) % lines.length];
        pushLog(state, npc.name + ': "' + line + '"');
        return;
      }
    }
    pushLog(state, 'No one nearby to talk to.');
  }

  function trySearch(state) {
    if (state.phase !== 'play' || !state.traveler.alive) return;
    const { x, y } = state.traveler;
    if (!isSearch(x, y)) {
      pushLog(state, 'Nothing to search here.');
      return;
    }
    const k = key(x, y);
    if (state.searchedTiles.indexOf(k) >= 0) {
      pushLog(state, 'Already searched.');
      return;
    }
    state.searchedTiles.push(k);
    advanceTick(state, 1);
    if (state.spawnedFragment && state.spawnedFragment.x === x && state.spawnedFragment.y === y) {
      state.traveler.inventory.push('fragment');
      state.spawnedFragment = null;
      pushLog(state, 'You unearth a Tower Key Fragment.');
    } else {
      pushLog(state, 'You search but find only dust.');
    }
  }

  function tryMark(state) {
    if (state.phase !== 'play' || !state.traveler.alive) return;
    const { x, y } = state.traveler;
    const i = state.coalMarks.findIndex(m => m.x === x && m.y === y);
    if (i >= 0) {
      state.coalMarks.splice(i, 1);
      pushLog(state, 'You scrub away the coal mark.');
    } else {
      state.coalMarks.push({ x, y, note: '' });
      pushLog(state, 'You scratch a coal mark on the stone.');
    }
    // Marking is free — it doesn't take a tick. It's a meta-tool.
  }

  function tryVault(state) {
    if (state.phase !== 'play' || !state.traveler.alive) return;
    const { x, y } = state.traveler;
    if (x !== VAULT_AT.x || y !== VAULT_AT.y) {
      pushLog(state, 'No vault here. (Inn cellar.)');
      return;
    }
    // Stash any fragments in inventory; they accumulate. Other items overwrite the locket slot.
    const before = state.vault.fragments;
    state.traveler.inventory = state.traveler.inventory.filter(it => {
      if (it === 'fragment') { state.vault.fragments++; return false; }
      return true;
    });
    if (state.vault.fragments > before) {
      pushLog(state, 'You stash ' + (state.vault.fragments - before) + ' fragment(s). Vault: ' + state.vault.fragments + '/' + FRAGMENTS_TO_WIN + '.');
    } else {
      pushLog(state, 'Nothing to stash.');
    }
  }

  function tryEnterTower(state) {
    if (state.phase !== 'play' || !state.traveler.alive) return;
    const { x, y } = state.traveler;
    if (!isTower(x, y)) {
      pushLog(state, 'No tower door here.');
      return;
    }
    if (state.vault.fragments < FRAGMENTS_TO_WIN) {
      pushLog(state, 'The tower is sealed. You need ' + FRAGMENTS_TO_WIN + ' fragments stashed.');
      return;
    }
    state.phase = 'won';
    pushLog(state, 'The tower opens. Archon falls. Heimel remembers.');
  }

  function tryWait(state) {
    if (state.phase !== 'play' || !state.traveler.alive) return;
    advanceTick(state, 1);
  }

  // ---------- tick / loop machinery ----------

  function bumpVisit(state, x, y) {
    const k = key(x, y);
    state.archon.visits[k] = (state.archon.visits[k] || 0) + 1;
  }

  function checkPatrolDeath(state) {
    const p = state.archon.patrolTile;
    if (!p) return;
    if (state.traveler.x === p.x && state.traveler.y === p.y) {
      state.traveler.alive = false;
      state.archon.patrolDeath = true;
      state.dead = 'Archon\'s patrol caught you. The day collapses.';
      state.phase = 'dead';
      pushLog(state, state.dead);
    }
  }

  function advanceTick(state, cost) {
    if (state.phase !== 'play') return;
    state.tick += cost;
    if (state.tick === BELL_TICK || (state.tick > BELL_TICK && state.tick - cost < BELL_TICK)) {
      pushLog(state, 'The bell tolls. Two ticks until midnight.');
    }
    npcEvents(state);
    if (state.tick >= SWEEP_TICK) {
      midnight(state);
    }
  }

  function npcEvents(state) {
    // Baker leaves a loaf at his market spot at tick 10 (every loop).
    if (state.tick >= 10 && !state.bakerEvent) {
      state.bakerEvent = true;
      const p = NPCS[0].route(10);
      state.droppedBread = { x: p.x, y: p.y };
      pushLog(state, 'The baker leaves a loaf at ' + p.x + ',' + p.y + '.');
    }
    // Watchman fumbles a shard near the tower at tick 20 — only on even loops.
    if (state.tick >= 20 && state.loop % 2 === 0 && !state.watchmanEvent) {
      state.watchmanEvent = true;
      const p = NPCS[1].route(20);
      state.droppedShard = { x: p.x, y: p.y };
      pushLog(state, 'The watchman fumbles. Something falls at ' + p.x + ',' + p.y + '.');
    }
    // If the player is already standing on a freshly-dropped tile, pick it up now.
    pickupItems(state);
  }

  function midnight(state) {
    const { x, y } = state.traveler;
    if (isSafe(x, y)) {
      pushLog(state, 'Archon sweeps the streets. You hide. The loop turns.');
      endLoop(state);
    } else {
      state.traveler.alive = false;
      state.dead = 'Archon swept you under. You were not in a safe room.';
      state.phase = 'dead';
      pushLog(state, state.dead);
    }
  }

  function endLoop(state) {
    // Compute Archon's next patrol tile: the most-visited NON-SAFE tile this loop.
    let best = null;
    let bestN = 0;
    for (const k in state.archon.visits) {
      const [sx, sy] = k.split(',').map(Number);
      if (isSafe(sx, sy)) continue;
      const n = state.archon.visits[k];
      if (n > bestN) { bestN = n; best = { x: sx, y: sy }; }
    }
    state.archon.patrolTile = best;
    if (best) {
      pushLog(state, 'Archon studies your trail. Tomorrow it patrols ' + best.x + ',' + best.y + '.');
    }
    state.loop++;
    freshLoop(state);
  }

  // Manual loop reset (player gives up the day). Useful if stuck.
  function tryReset(state) {
    if (state.phase === 'won') return;
    pushLog(state, 'You retreat. The day is forfeit.');
    // Same as midnight without safety check — die in the field.
    state.traveler.alive = false;
    state.dead = 'You gave up the day.';
    state.phase = 'dead';
  }

  // Called from main.js when user presses 'continue' on dead screen.
  function continueAfterDeath(state) {
    if (state.phase !== 'dead') return;
    // Compute next patrol tile from THIS failed loop's heatmap, then start fresh.
    endLoop(state);
  }

  window.Sim = {
    newRun,
    tryMove, trySearch, tryMark, tryVault, tryEnterTower, tryWait, tryReset, tryTalk,
    continueAfterDeath,
    constants: { TICKS_PER_DAY, BELL_TICK, SWEEP_TICK, FRAGMENTS_TO_WIN },
  };
})();
