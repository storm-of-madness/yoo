// Cooking pots. Interactive objects placed by floors with cookPots specs
// (shelter for the demo). Right-click on a pot → pick a learned recipe
// to cook (ingredients consumed, dish added to inventory).

import { TILE } from './dungeon.js';

let _potId = 1;
export function createCookpot(roomIndex, x, y) {
  return {
    id: 'pot' + (_potId++),
    roomIndex, x, y,
  };
}

export function pickCookpot(cam, pots, screenX, screenY) {
  const wx = screenX + cam.x;
  const wy = screenY + cam.y;
  for (let i = 0; i < pots.length; i++) {
    const p = pots[i];
    const dx = wx - p.x, dy = wy - p.y;
    if (dx * dx + dy * dy < 22 * 22) return i;
  }
  return -1;
}
