// Projectile system for ranged weapons (currently just the bow).
// Host simulates; guests get projectile snapshots in the state message.

import { aabbHitsSolid } from './dungeon.js';

let _pid = 1;
export function newProjectileId() { return 'prj' + (_pid++); }

export function createProjectile(owner, weapon, aimWorldX, aimWorldY) {
  const cx = owner.x + owner.w / 2;
  const cy = owner.y + owner.h / 2;
  const dx = aimWorldX - cx;
  const dy = aimWorldY - cy;
  const mag = Math.max(0.001, Math.hypot(dx, dy));
  const nx = dx / mag, ny = dy / mag;
  return {
    id: newProjectileId(),
    ownerId: owner.id,
    kind: weapon.type === 'ranged' ? 'arrow' : 'bullet',
    // start slightly in front of the caster so the arrow doesn't self-collide
    x: cx + nx * 18,
    y: cy + ny * 6,
    vx: nx * weapon.projectileSpeed,
    vy: ny * weapon.projectileSpeed,
    damage: weapon.damage,
    radius: weapon.projectileRadius || 5,
    life: weapon.projectileLife || 0.7,
  };
}

// Step projectile. Returns true if still alive, false if it should despawn
// (ran out of life OR hit terrain). Collisions with monsters are handled
// in the host tick so we can apply damage centrally.
export function stepProjectile(pr, dt, dungeon) {
  pr.life -= dt;
  if (pr.life <= 0) return false;
  pr.x += pr.vx * dt;
  pr.y += pr.vy * dt;
  if (aabbHitsSolid(dungeon, pr.x - pr.radius, pr.y - pr.radius, pr.radius * 2, pr.radius * 2)) {
    return false;
  }
  return true;
}

// AABB overlap helper (simple point-in-rect w/ radius padding)
export function projectileHitsRect(pr, rx, ry, rw, rh) {
  const px = pr.x, py = pr.y, pr2 = pr.radius;
  return px + pr2 > rx && px - pr2 < rx + rw && py + pr2 > ry && py - pr2 < ry + rh;
}
