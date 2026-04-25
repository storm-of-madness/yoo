// Canvas renderer. Draws tilemap, monsters (with AI state tells),
// drops, projectiles, and players + attack hitbox + nameplates.
// Camera follows local player.

import { TILE } from './dungeon.js';
import { MONSTER_DEFS } from './monsters.js';
import { ITEM_DEFS, freshColor } from './items.js';
import { attackBox } from './player.js';
import { classDef } from './classes.js';

export function createCamera(canvas) {
  return { x: 0, y: 0, w: canvas.width, h: canvas.height };
}

export function centerCameraOn(cam, worldX, worldY, world) {
  cam.x = Math.max(0, Math.min(world.width  - cam.w, worldX - cam.w / 2));
  cam.y = Math.max(0, Math.min(world.height - cam.h, worldY - cam.h / 2));
}

export function screenToWorld(cam, sx, sy) {
  return { x: sx + cam.x, y: sy + cam.y };
}

export function render(ctx, cam, world, monsters, drops, players, projectiles, localId, doors, chests, cookpots) {
  ctx.fillStyle = '#120a1e';
  ctx.fillRect(0, 0, cam.w, cam.h);

  // --- Tiles ---
  const c0 = Math.max(0, Math.floor(cam.x / TILE));
  const c1 = Math.min(world.cols - 1, Math.ceil((cam.x + cam.w) / TILE));
  const r0 = Math.max(0, Math.floor(cam.y / TILE));
  const r1 = Math.min(world.rows - 1, Math.ceil((cam.y + cam.h) / TILE));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      if (world.tiles[r * world.cols + c] === 1) {
        const sx = c * TILE - cam.x;
        const sy = r * TILE - cam.y;
        ctx.fillStyle = '#2a1e3f';
        ctx.fillRect(sx, sy, TILE, TILE);
        ctx.fillStyle = '#3a2b56';
        ctx.fillRect(sx, sy, TILE, 3);
      }
    }
  }

  // --- Doors ---
  if (doors) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const d of doors) {
      const sx = d.col * TILE - cam.x;
      const sy = d.topRow * TILE - cam.y;
      const doorH = TILE * 3;
      if (sx < -32 || sx > cam.w + 32) continue;

      if (d.open) {
        // Open: glowing archway. For the exit door, show a staircase glyph.
        ctx.fillStyle = 'rgba(180, 255, 200, 0.15)';
        ctx.fillRect(sx + 2, sy, TILE - 4, doorH);
        ctx.strokeStyle = 'rgba(180, 255, 200, 0.6)';
        ctx.strokeRect(sx + 2, sy, TILE - 4, doorH);
        if (d.kind === 'exit') {
          ctx.fillStyle = '#cfe9ff';
          ctx.font = '22px serif';
          ctx.fillText('🪜', sx + TILE / 2, sy + doorH / 2);
        }
      } else {
        // Closed: amber panel with lock glyph and label
        const isExit = d.kind === 'exit';
        ctx.fillStyle = isExit ? 'rgba(160, 210, 255, 0.25)' : 'rgba(255, 180, 80, 0.22)';
        ctx.fillRect(sx + 2, sy, TILE - 4, doorH);
        ctx.strokeStyle = isExit ? 'rgba(180, 220, 255, 0.7)' : 'rgba(255, 200, 110, 0.7)';
        ctx.lineWidth = 2;
        ctx.strokeRect(sx + 2, sy, TILE - 4, doorH);
        ctx.lineWidth = 1;
        ctx.fillStyle = isExit ? '#cfe9ff' : '#ffdd99';
        ctx.font = '18px serif';
        ctx.fillText(isExit ? '🔐' : '🔒', sx + TILE / 2, sy + doorH / 2 - 10);
        ctx.font = '9px monospace';
        ctx.fillStyle = 'rgba(255,255,255,0.7)';
        ctx.fillText(isExit ? 'EXIT' : 'DOOR', sx + TILE / 2, sy + doorH / 2 + 14);
        ctx.fillStyle = 'rgba(255,255,255,0.5)';
        ctx.fillText('우클릭', sx + TILE / 2, sy + doorH / 2 + 28);
      }
    }
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
  }

  // --- Biome tint ---
  for (const room of world.rooms) {
    const sx = room.x * TILE - cam.x;
    const sw = room.w * TILE;
    if (sx + sw < 0 || sx > cam.w) continue;
    ctx.fillStyle = biomeTint(room.biome);
    ctx.globalAlpha = 0.05;
    ctx.fillRect(sx, -cam.y, sw, world.height);
    ctx.globalAlpha = 1;
  }

  // --- Chests ---
  if (chests) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const c of chests) {
      if (c.opened) continue;
      const sx = c.x - cam.x, sy = c.y - cam.y;
      if (sx < -32 || sx > cam.w + 32) continue;
      // glow
      ctx.fillStyle = 'rgba(255, 220, 120, 0.22)';
      ctx.beginPath(); ctx.arc(sx, sy, 22, 0, Math.PI * 2); ctx.fill();
      // box
      ctx.fillStyle = '#8a6b3a';
      ctx.fillRect(sx - 14, sy - 10, 28, 20);
      ctx.fillStyle = '#c8994a';
      ctx.fillRect(sx - 14, sy - 10, 28, 5);
      ctx.strokeStyle = '#2a1a08';
      ctx.strokeRect(sx - 14, sy - 10, 28, 20);
      // lock
      ctx.font = '14px serif';
      ctx.fillStyle = '#fff1c2';
      ctx.fillText('🗝', sx, sy - 12);
      // hint
      ctx.font = '9px monospace';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.fillText('우클릭', sx, sy + 20);
    }
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
  }

  // --- Cook pots ---
  if (cookpots) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const pot of cookpots) {
      const sx = pot.x - cam.x, sy = pot.y - cam.y;
      if (sx < -32 || sx > cam.w + 32) continue;
      ctx.fillStyle = 'rgba(255, 180, 120, 0.2)';
      ctx.beginPath(); ctx.arc(sx, sy, 18, 0, Math.PI * 2); ctx.fill();
      ctx.font = '22px serif';
      ctx.fillStyle = '#ffe3a8';
      ctx.fillText('🍲', sx, sy);
      ctx.font = '9px monospace';
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillText('우클릭', sx, sy + 18);
    }
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
  }

  // --- Drops ---
  for (const d of drops) {
    const sx = d.x - cam.x, sy = d.y - cam.y;
    if (sx < -32 || sx > cam.w + 32) continue;
    drawDrop(ctx, sx, sy, d);
  }

  // --- Monsters ---
  for (const m of monsters) {
    if (!m.alive) continue;
    const def = MONSTER_DEFS[m.defId];
    const sx = m.x - cam.x, sy = m.y - cam.y;
    if (sx + m.w < 0 || sx > cam.w) continue;

    // Dormant monsters render dimmer so the player sees they aren't "live" yet.
    if (!m.active) ctx.globalAlpha = 0.35;

    // Body
    ctx.fillStyle = m.hitFlash > 0 ? '#ffffff' : def.color;
    ctx.fillRect(sx, sy, m.w, m.h);
    // Eye (points at target if aggro)
    ctx.fillStyle = '#000';
    ctx.fillRect(sx + (m.vx >= 0 ? m.w - 8 : 4), sy + 6, 4, 4);

    // HP bar
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(sx, sy - 6, m.w, 3);
    ctx.fillStyle = '#f34';
    ctx.fillRect(sx, sy - 6, m.w * (m.hp / m.maxHp), 3);

    // State tell — exclamation when aggroed, attack telegraph when winding up
    if (m.state === 'aggro') {
      ctx.fillStyle = '#ffd866';
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText('!', sx + m.w / 2, sy - 8);
    }
    if (m.windupTimer > 0) {
      const rad = def.attackRadius || 36;
      ctx.strokeStyle = 'rgba(255, 80, 80, 0.7)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(sx + m.w / 2, sy + m.h / 2, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 1;
    }

    if (!m.active) ctx.globalAlpha = 1;
  }

  // --- Projectiles ---
  for (const pr of projectiles) {
    const sx = pr.x - cam.x, sy = pr.y - cam.y;
    if (sx < -16 || sx > cam.w + 16) continue;
    const ang = Math.atan2(pr.vy, pr.vx);
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(ang);
    ctx.fillStyle = '#ffdd99';
    ctx.fillRect(-10, -2, 14, 4);
    ctx.fillStyle = '#ffa94d';
    ctx.fillRect(4, -3, 4, 6); // arrowhead
    ctx.restore();
  }

  // --- Players ---
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const p of players) {
    const sx = p.x - cam.x, sy = p.y - cam.y;
    if (sx + p.w < 0 || sx > cam.w) continue;

    // Melee swing — rotated rect along the attack direction
    const ab = attackBox(p);
    if (ab) {
      ctx.save();
      ctx.translate(ab.cx - cam.x, ab.cy - cam.y);
      ctx.rotate(ab.angle);
      const reach = ab.reach, h = ab.hitH;
      ctx.fillStyle = 'rgba(255,220,120,0.30)';
      ctx.fillRect(reach * 0.08, -h / 2, reach, h);
      ctx.strokeStyle = 'rgba(255,220,120,0.9)';
      ctx.strokeRect(reach * 0.08, -h / 2, reach, h);
      ctx.restore();
    }

    // Body
    const cls = classDef(p.class);
    ctx.fillStyle = p.hitFlash > 0 ? '#fff' : (cls?.color || '#ffc76a');
    ctx.fillRect(sx, sy, p.w, p.h);
    // eye
    ctx.fillStyle = '#000';
    ctx.fillRect(p.facing > 0 ? sx + p.w - 6 : sx + 2, sy + 10, 4, 4);

    // Weapon glyph in front of the character
    const wx = sx + (p.facing > 0 ? p.w + 4 : -16);
    ctx.font = '14px serif';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillText(cls?.weapon?.icon || '?', wx + 8, sy + 16);

    // Nameplate
    ctx.font = '11px monospace';
    const name = p.name + (cls ? '  [' + cls.name + ']' : '');
    const nw = Math.max(60, ctx.measureText(name).width + 10);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(sx + p.w / 2 - nw / 2, sy - 20, nw, 14);
    ctx.fillStyle = p.id === localId ? '#ffdd99' : '#a7d0ff';
    ctx.fillText(name, sx + p.w / 2, sy - 13);

    // HP bar
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(sx, sy - 4, p.w, 2);
    ctx.fillStyle = '#5cd36a';
    ctx.fillRect(sx, sy - 4, p.w * (p.hp / (p.maxHp || 100)), 2);
  }
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
}

function drawDrop(ctx, sx, sy, d) {
  const def = ITEM_DEFS[d.defId];
  ctx.fillStyle = 'rgba(255, 220, 120, 0.15)';
  ctx.beginPath();
  ctx.arc(sx, sy, 16, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = '20px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(def?.icon || '?', sx, sy);
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
  if (d.kind === 'food') {
    const f = Math.max(0, Math.min(100, d.freshness));
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(sx - 14, sy + 14, 28, 3);
    ctx.fillStyle = freshColor(d.freshness);
    ctx.fillRect(sx - 14, sy + 14, 28 * (f / 100), 3);
  }
}

function biomeTint(biome) {
  return ({
    slime: '#4fbf76', mushroom: '#b26bd0', meat: '#c25a5a',
    goblin: '#d09c4b', ghost: '#b0c8ee',
  })[biome] || '#ffffff';
}

export function pickDrop(cam, drops, screenX, screenY) {
  const wx = screenX + cam.x, wy = screenY + cam.y;
  for (let i = drops.length - 1; i >= 0; i--) {
    const d = drops[i];
    const dx = wx - d.x, dy = wy - d.y;
    if (dx * dx + dy * dy < 20 * 20) return i;
  }
  return -1;
}
