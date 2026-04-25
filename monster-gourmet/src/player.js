// Player entity — movement physics, class-driven attack trigger.
// Host runs this for every player (local + remote) using the latest
// input it received. Guests only render what the host broadcasts.

import { aabbHitsSolid } from './dungeon.js';
import { classDef } from './classes.js';

const G = 2000;
const MOVE_SPEED = 220;
const JUMP_V = 650;

export function createPlayer(id, name, spawn, classKey = 'wanderer') {
  const cls = classDef(classKey);
  return {
    id, name,
    class: classKey,
    x: spawn.x, y: spawn.y,
    w: 24, h: 38,
    vx: 0, vy: 0,
    facing: 1,
    grounded: false,
    hp: 100, maxHp: 100,
    attackT: 0,          // remaining swing duration (visual + melee damage window)
    cooldown: 0,         // time until the weapon can fire again
    attackPending: false,
    attackFresh: false,  // true for one frame when attack just triggered (consumed by host)
    attackAngle: 0,      // radians, set on ranged fire
    hitFlash: 0,
    color: cls.color,
  };
}

export function stepPlayer(p, input, dt, dungeon) {
  // Timers
  p.attackT = Math.max(0, p.attackT - dt);
  p.cooldown = Math.max(0, p.cooldown - dt);
  p.hitFlash = Math.max(0, (p.hitFlash || 0) - dt);

  // Horizontal motion
  let target = 0;
  if (input.left)  target -= 1;
  if (input.right) target += 1;
  p.vx = target * MOVE_SPEED;
  if (target !== 0) p.facing = target;

  if (input.jump && p.grounded) {
    p.vy = -JUMP_V;
    p.grounded = false;
  }

  p.vy += G * dt;
  if (p.vy > 1400) p.vy = 1400;

  // Horizontal collision
  let nx = p.x + p.vx * dt;
  if (aabbHitsSolid(dungeon, nx, p.y, p.w, p.h)) {
    const dir = Math.sign(nx - p.x);
    nx = p.x;
    while (dir !== 0 && !aabbHitsSolid(dungeon, nx + dir, p.y, p.w, p.h)) nx += dir;
    p.vx = 0;
  }
  p.x = nx;

  // Vertical collision
  let ny = p.y + p.vy * dt;
  p.grounded = false;
  if (aabbHitsSolid(dungeon, p.x, ny, p.w, p.h)) {
    const dir = Math.sign(ny - p.y);
    ny = p.y;
    while (dir !== 0 && !aabbHitsSolid(dungeon, p.x, ny + dir, p.w, p.h)) ny += dir;
    if (p.vy > 0) p.grounded = true;
    p.vy = 0;
  }
  p.y = ny;

  // Attack trigger (edge — on the frame the button first goes down & off cooldown)
  const cls = classDef(p.class);
  const weapon = cls.weapon;
  p.attackFresh = false;
  if (input.attack && p.cooldown <= 0 && !p.attackPending) {
    p.attackPending = true;
    p.attackFresh = true;
    p.cooldown = weapon.cooldown;
    p.attackT = weapon.swingDuration || 0.14;
    if (typeof input.mouseWorldX === 'number') {
      const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
      p.facing = input.mouseWorldX >= cx ? 1 : -1;
      p.attackAngle = Math.atan2(input.mouseWorldY - cy, input.mouseWorldX - cx);
    }
  } else if (!input.attack) {
    p.attackPending = false;
  }
}

// Melee attack hitbox. Oriented along p.attackAngle (toward the cursor
// at the moment the swing triggered) — works in every direction, so you
// can jump over a monster and strike downward, stab upward, etc.
//
// Returns:
//   { x, y, w, h }                 — axis-aligned AABB used for collision
//   + { cx, cy, angle, reach, hitH } — extras for rendering a rotated swing
// For ranged weapons this returns null — damage is handled by projectiles.
export function attackBox(p) {
  if (p.attackT <= 0) return null;
  const cls = classDef(p.class);
  const w = cls.weapon;
  if (w.type !== 'melee') return null;
  const reach = w.reach || 42;
  const hitW  = w.w || 48;
  const hitH  = w.h || 32;
  const cx = p.x + p.w / 2;
  const cy = p.y + p.h / 2;
  const ang = p.attackAngle ?? (p.facing > 0 ? 0 : Math.PI);
  // Center of the hitbox: along the attack direction, at ~55% of reach out.
  const ax = cx + Math.cos(ang) * reach * 0.55;
  const ay = cy + Math.sin(ang) * reach * 0.55;
  return {
    x: ax - hitW / 2,
    y: ay - hitH / 2,
    w: hitW,
    h: hitH,
    cx, cy,
    angle: ang,
    reach,
    hitH,
  };
}

export function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
