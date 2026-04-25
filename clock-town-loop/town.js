// town.js — map data + NPC defs. Classic script. Attaches to window.Town.
//
// Map is a 2D array of tile codes. Each tile renders to one cell on the canvas.
// NPC routines are functions of (tick) -> {x,y}. They are pure: same tick maps
// to same position, regardless of loop. (Branches happen in sim.js.)

(function () {
  'use strict';

  // Tile codes used in the layout string.
  //   .  open street / floor (walkable)
  //   #  wall (blocked)
  //   +  door (walkable; cosmetic for now)
  //   I  inn cellar (safe room)
  //   C  church (safe room)
  //   B  bakery interior (walkable, NPC home)
  //   W  watchman post (walkable, NPC home)
  //   T  tower entrance (locked; unlocks when 3 fragments stashed)
  //   V  memory vault tile (interact to stash items)
  //   S  search spot (interact to reveal item)
  //   M  market square (walkable, NPCs gather here)
  //   D  dock (walkable, flavor)

  const LAYOUT = [
    '##################',
    '#III.#.....SS....#',
    '#II..+...........#',
    '#II.......SS.....#',
    '#####+#####+######',
    '#BB......MMM.....#',
    '#B.......MMM.....#',
    '#......S....S....#',
    '######+##T##+#####',
    '#DD.........WWW..#',
    '#D...SS.....W....#',
    '##################',
  ];

  const W = LAYOUT[0].length;
  const H = LAYOUT.length;
  const tileAt = (x, y) => (x < 0 || y < 0 || x >= W || y >= H) ? '#' : LAYOUT[y][x];
  const isWall = (x, y) => tileAt(x, y) === '#';
  const isSafe = (x, y) => { const t = tileAt(x, y); return t === 'I' || t === 'C'; };
  const isSearch = (x, y) => tileAt(x, y) === 'S';
  const isVault = (x, y) => tileAt(x, y) === 'V';
  const isTower = (x, y) => tileAt(x, y) === 'T';
  // Vault is a virtual tile — no V in the layout. We expose it as a fixed
  // adjacent-to-tower interaction point so the player has one obvious target.
  // Using inn cellar as vault location keeps it in a safe room.
  const VAULT_AT = { x: 1, y: 1 };

  // Spawn point: deep in the inn cellar (an I tile, so player starts safe).
  const SPAWN = { x: 2, y: 2 };

  // ---------- search spots ----------
  // Walk the layout, collect every S tile.
  const SEARCH_SPOTS = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (LAYOUT[y][x] === 'S') SEARCH_SPOTS.push({ x, y });
    }
  }

  // ---------- NPCs ----------
  // Routines are deterministic: position is purely a function of tick.
  // tick is 0..23. (Archon sweep happens during tick 24 transition.)

  const NPCS = [
    {
      id: 'baker',
      name: 'Baker',
      glyph: 'B',
      color: '#e6c07a',
      // Home in the bakery 0..6, at market 6..18, back home 18..24.
      route(tick) {
        if (tick < 6)        return { x: 1, y: 5 };
        if (tick < 8)        return { x: 4, y: 5 };
        if (tick < 18)       return { x: 9, y: 5 + ((tick - 8) % 2) };
        if (tick < 20)       return { x: 4, y: 5 };
        return { x: 1, y: 5 };
      },
    },
    {
      id: 'watchman',
      name: 'Watchman',
      glyph: 'W',
      color: '#7aa6e6',
      // Patrols a circuit. Stops by tower at tick 18 on certain loops (handled in sim).
      route(tick) {
        const path = [
          {x:14,y:9},{x:13,y:9},{x:12,y:9},{x:11,y:9},{x:10,y:9},
          {x:9,y:9},{x:8,y:9},{x:7,y:9},{x:6,y:9},{x:5,y:9},
          {x:4,y:9},{x:3,y:9},{x:2,y:9},{x:1,y:9},{x:1,y:10},
          {x:2,y:10},{x:3,y:10},{x:4,y:10},{x:5,y:10},{x:6,y:10},
          {x:9,y:7},{x:14,y:9},{x:14,y:9},{x:14,y:9},
        ];
        return path[tick % path.length];
      },
    },
  ];

  window.Town = {
    LAYOUT, W, H,
    tileAt, isWall, isSafe, isSearch, isVault, isTower,
    SPAWN, VAULT_AT, SEARCH_SPOTS, NPCS,
  };
})();
