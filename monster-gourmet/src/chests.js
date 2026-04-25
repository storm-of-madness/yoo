// Chests spawn when every active monster in a room dies. They hold the
// door-key for the NEXT room (or the exit key, if it's the final room),
// plus any floor-specific bonus loot.

import { TILE } from './dungeon.js';

let _chestCounter = 1;

export function createChest(roomIndex, x, y, contents) {
  return {
    id: 'chest' + (_chestCounter++),
    roomIndex,
    x, y,
    contents,                // Item[]
    opened: false,
  };
}

// Hit-test a screen point against chests (world-space). Returns index or -1.
export function pickChest(cam, chests, screenX, screenY) {
  const wx = screenX + cam.x;
  const wy = screenY + cam.y;
  for (let i = chests.length - 1; i >= 0; i--) {
    const c = chests[i];
    if (c.opened) continue;
    const dx = wx - c.x, dy = wy - c.y;
    if (dx * dx + dy * dy < 22 * 22) return i;
  }
  return -1;
}

// Center of room i, at ground level, for initial chest placement.
export function roomCenterOnGround(world, roomIndex) {
  const r = world.rooms[roomIndex];
  return {
    x: (r.x + Math.floor(r.w / 2)) * TILE,
    y: (world.rows - 2) * TILE - 16,   // sitting on the floor
  };
}
