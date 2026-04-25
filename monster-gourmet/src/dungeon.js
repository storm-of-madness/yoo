// Random dungeon generation driven by a floor definition (src/floors.js).
// A floor = left-to-right sequence of fully-sealed rooms. Doors (src/doors.js)
// are entities layered on top of the tile grid; openDoor() carves them at runtime.

import { mulberry32, randInt, pick } from './rng.js';

export const TILE = 32;
export const ROOM_H = 14;
export const EMPTY = 0;
export const SOLID = 1;

const BIOMES = ['slime', 'mushroom', 'meat', 'goblin', 'ghost'];

const BIOME_MONSTERS = {
  slime:    ['slime'],
  mushroom: ['mushroom_walker'],
  meat:     ['meat_beast'],
  goblin:   ['goblin'],
  ghost:    ['ghost'],
};

export function generateDungeon(seed, floor) {
  const rng = mulberry32(seed);
  const roomCount = floor?.rooms?.length ?? randInt(rng, 4, 8);

  const rooms = [];
  let cursorX = 0;
  for (let i = 0; i < roomCount; i++) {
    const w = randInt(rng, 12, 24);
    const biome = floor?.rooms?.[i]?.biome ?? pick(rng, BIOMES);
    rooms.push({ x: cursorX, w, h: ROOM_H, biome });
    cursorX += w;
  }

  const cols = cursorX;
  const rows = ROOM_H;
  const tiles = new Uint8Array(cols * rows);
  const set = (x, y, v) => { if (x >= 0 && x < cols && y >= 0 && y < rows) tiles[y * cols + x] = v; };

  // Floor (2 tiles thick) and ceiling
  for (let x = 0; x < cols; x++) {
    set(x, rows - 1, SOLID);
    set(x, rows - 2, SOLID);
    set(x, 0, SOLID);
  }

  // Fully-solid walls between rooms (doors are entities; they carve through at open time)
  for (let i = 1; i < rooms.length; i++) {
    const wx = rooms[i].x;
    for (let y = 1; y < rows - 2; y++) set(wx, y, SOLID);
  }
  // World left + right walls
  for (let y = 1; y < rows - 2; y++) { set(0, y, SOLID); set(cols - 1, y, SOLID); }

  // Platforms inside each room + monster spawn list per floor spec.
  const spawns = [];
  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i];

    const platformCount = randInt(rng, 1, 3);
    for (let p = 0; p < platformCount; p++) {
      const py = randInt(rng, 4, rows - 5);
      const pw = randInt(rng, 3, Math.max(4, Math.floor(r.w * 0.4)));
      const pxStart = r.x + randInt(rng, 2, Math.max(2, r.w - pw - 2));
      for (let x = pxStart; x < pxStart + pw; x++) set(x, py, SOLID);
    }

    // Monster spawns come from the floor spec. If no floor is provided,
    // fall back to a small random count (for unit tests).
    const monsterCount = floor?.rooms?.[i]?.monsters ?? (i === 0 ? 0 : randInt(rng, 1, 2));
    const monsterDefs = BIOME_MONSTERS[r.biome] || ['slime'];
    const groundTopY = (rows - 2) * TILE;
    const roomLeftPx  = (r.x + 1) * TILE;
    const roomRightPx = (r.x + r.w - 1) * TILE;
    const isLast = i === rooms.length - 1;
    const bossMult = floor?.rooms?.[i]?.bossMult || 1;
    const miniBoss = !!floor?.rooms?.[i]?.miniBoss;

    for (let m = 0; m < monsterCount; m++) {
      const isBoss = isLast && bossMult > 1 && m === 0;        // first monster in boss room
      const isMiniBoss = miniBoss && m === 0;
      // Bosses spawn near the right wall so the player (who enters at the
      // left of the room) has room to assess the fight before engaging.
      const mx = isBoss
        ? Math.max(r.x + 3, r.x + r.w - 4)
        : r.x + randInt(rng, 2, r.w - 2);
      spawns.push({
        kind: 'monster',
        defId: pick(rng, monsterDefs),
        x: mx * TILE + TILE / 2,
        y: groundTopY,
        biome: r.biome,
        roomIndex: i,
        patrolMin: roomLeftPx,
        patrolMax: roomRightPx,
        hpMult: isBoss ? bossMult : (isMiniBoss ? 1.8 : 1),
        dmgMult: isBoss ? bossMult : (isMiniBoss ? 1.25 : 1),
      });
    }

    // Cook pots — placed offset from room center so they don't overlap the chest.
    const potCount = floor?.cookPotsPerRoom || 0;
    for (let p = 0; p < potCount; p++) {
      const px = r.x + Math.max(2, Math.floor(r.w / 2) - 3 - p * 2);
      spawns.push({
        kind: 'cookpot',
        x: px * TILE + TILE / 2,
        y: groundTopY - 16,
        roomIndex: i,
      });
    }
  }

  // Player spawn — top-left of room 0
  const playerSpawn = {
    x: rooms[0].x * TILE + 2 * TILE,
    y: (rows - 4) * TILE,
  };

  return {
    seed,
    floorId: floor?.id || null,
    tiles, cols, rows,
    width: cols * TILE,
    height: rows * TILE,
    rooms,
    spawns,
    playerSpawn,
  };
}

export function isSolidAt(d, col, row) {
  if (col < 0 || col >= d.cols || row < 0 || row >= d.rows) return true;
  return d.tiles[row * d.cols + col] === SOLID;
}

export function aabbHitsSolid(d, x, y, w, h) {
  const c0 = Math.floor(x / TILE);
  const c1 = Math.floor((x + w - 1) / TILE);
  const r0 = Math.floor(y / TILE);
  const r1 = Math.floor((y + h - 1) / TILE);
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (isSolidAt(d, c, r)) return true;
    }
  }
  return false;
}
