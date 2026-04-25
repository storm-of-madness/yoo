// Doors connect rooms within a floor (and the last room to the next floor).
// Every door is sealed (solid tiles) until opened with the matching key.
// Opening a door:
//   1. Toggles door.open = true
//   2. Carves the 3-tile opening in world.tiles (now walkable)
//   3. Caller activates monsters in the destination room (done in main.js)

import { TILE, EMPTY, SOLID } from './dungeon.js';

export const DOOR_SPAN = 3;   // tiles tall (vertical opening)

// Build inter-room doors for a generated world. Also adds an exit door at
// the right side of the last room (to travel to the next floor).
export function buildDoors(world) {
  const doors = [];
  const rows = world.rows;

  // Inter-room doors: one per wall between room i-1 and room i.
  for (let i = 1; i < world.rooms.length; i++) {
    const col = world.rooms[i].x;           // column of the wall between i-1 and i
    const topRow = rows - 2 - DOOR_SPAN;    // 3-tile opening above floor
    doors.push({
      id: 'd-' + (i - 1) + '-' + i,
      kind: 'room',
      fromRoom: i - 1,
      toRoom:   i,
      col, topRow,
      open: false,
    });
  }

  // Exit door: final room's right side.
  const last = world.rooms.length - 1;
  const exitCol = world.cols - 1;     // world right wall column
  doors.push({
    id: 'd-exit',
    kind: 'exit',
    fromRoom: last,
    toRoom: -1,
    col: exitCol,
    topRow: rows - 2 - DOOR_SPAN,
    open: false,
  });

  return doors;
}

// Seal every door (set tiles SOLID inside the opening) — called right
// after world generation so all passages start closed.
export function sealAllDoors(world, doors) {
  for (const d of doors) {
    setDoorTiles(world, d, SOLID);
  }
}

export function openDoor(world, door) {
  if (door.open) return false;
  door.open = true;
  if (door.kind === 'room') setDoorTiles(world, door, EMPTY);
  // exit door doesn't need to be carved — there's no physical passage.
  return true;
}

function setDoorTiles(world, door, value) {
  for (let dy = 0; dy < DOOR_SPAN; dy++) {
    const r = door.topRow + dy;
    if (r < 0 || r >= world.rows) continue;
    if (door.col < 0 || door.col >= world.cols) continue;
    world.tiles[r * world.cols + door.col] = value;
  }
}

// World position of the door's vertical center (for right-click picking).
export function doorWorldRect(door) {
  return {
    x: door.col * TILE,
    y: door.topRow * TILE,
    w: TILE,
    h: TILE * DOOR_SPAN,
  };
}

// Hit-test a screen point against doors. Returns door index or -1.
export function pickDoor(cam, doors, screenX, screenY) {
  const wx = screenX + cam.x;
  const wy = screenY + cam.y;
  for (let i = 0; i < doors.length; i++) {
    const r = doorWorldRect(doors[i]);
    if (wx >= r.x && wx <= r.x + r.w && wy >= r.y && wy <= r.y + r.h) return i;
  }
  return -1;
}
