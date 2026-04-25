// Monsters with a small state machine:
//   'patrol' — bounce between patrolMin/patrolMax (original behavior)
//   'aggro'  — chase nearest live player; if close enough, wind up and attack
// Transitions:
//   patrol → aggro : player within detectRadius AND |dy| < 100
//   aggro  → patrol: no player, or nearest player beyond leashRange
//
// Attack is a two-phase swing:
//   attackTimer (cooldown) > 0 → cannot start a new attack
//   windupTimer > 0 → telegraphing the hit; when it reaches 0, if the
//     target is still in range, deal attackDamage once.

import { TILE, aabbHitsSolid } from './dungeon.js';
import { createItem } from './items.js';

export const MONSTER_DEFS = {
  slime: {
    name: '슬라임', color: '#4fbf76',
    w: 28, h: 20, hp: 20, speed: 40,
    drop: 'slime_jelly',
    detectRadius: 170, attackRadius: 34, attackDamage: 7,
    attackCooldown: 1.3, attackWindup: 0.32, aggroSpeedMult: 1.4, leashRange: 340,
  },
  mushroom_walker: {
    name: '버섯 워커', color: '#b26bd0',
    w: 26, h: 34, hp: 28, speed: 55,
    drop: 'mushroom_cap',
    detectRadius: 200, attackRadius: 40, attackDamage: 10,
    attackCooldown: 1.2, attackWindup: 0.30, aggroSpeedMult: 1.3, leashRange: 380,
  },
  meat_beast: {
    name: '고기괴물', color: '#c25a5a',
    w: 44, h: 40, hp: 55, speed: 50,
    drop: 'meat_leg',
    detectRadius: 220, attackRadius: 50, attackDamage: 16,
    attackCooldown: 1.6, attackWindup: 0.45, aggroSpeedMult: 1.1, leashRange: 420,
  },
  goblin: {
    name: '도깨비', color: '#d09c4b',
    w: 26, h: 36, hp: 24, speed: 80,
    drop: 'goblin_horn',
    detectRadius: 240, attackRadius: 38, attackDamage: 11,
    attackCooldown: 1.0, attackWindup: 0.25, aggroSpeedMult: 1.5, leashRange: 440,
  },
  ghost: {
    name: '유령', color: '#b0c8ee',
    w: 28, h: 30, hp: 18, speed: 60,
    drop: 'ghost_vapor',
    detectRadius: 260, attackRadius: 40, attackDamage: 8,
    attackCooldown: 1.1, attackWindup: 0.35, aggroSpeedMult: 1.2, leashRange: 480,
  },
};

let _monsterCounter = 1;

export function spawnMonster(defId, x, y, opts = {}) {
  const def = MONSTER_DEFS[defId];
  if (!def) throw new Error('unknown monster ' + defId);
  const { roomIndex = 0, patrolMin, patrolMax,
          hpMult = 1, dmgMult = 1, active = false } = opts;
  const pMin = patrolMin != null ? patrolMin : x - 4 * TILE;
  const pMax = patrolMax != null ? patrolMax : x + 4 * TILE;
  const maxHp = Math.round(def.hp * hpMult);
  // Scale the width/height up for visibly larger boss-tier monsters.
  const sizeMult = hpMult > 1.8 ? Math.min(1.6, 1 + (hpMult - 1) * 0.3) : 1;
  return {
    id: 'mon' + (_monsterCounter++),
    defId,
    roomIndex,
    x, y: y - def.h * sizeMult,
    w: Math.round(def.w * sizeMult),
    h: Math.round(def.h * sizeMult),
    hp: maxHp, maxHp,
    vx: def.speed * (Math.random() < 0.5 ? -1 : 1),
    vy: 0,
    alive: true,
    active,               // dormant until the door to its room is opened
    state: 'patrol',
    targetId: null,
    attackTimer: 0,
    windupTimer: 0,
    patrolMin: pMin,
    patrolMax: pMax,
    hitFlash: 0,
    dmgMult,              // applied to attack damage when hitting the player
    hpMult,
  };
}

const G = 2000;

// Updates the monster in-place. If an attack lands this frame, returns
// { targetId, damage } — the host applies it to the player. Otherwise null.
// Dormant monsters (active=false) don't run AI; only gravity so they rest
// on the floor if they were placed a little high.
export function updateMonster(m, dt, dungeon, players) {
  if (!m.alive) return null;
  const def = MONSTER_DEFS[m.defId];

  if (!m.active) {
    // Gravity only while dormant
    m.vy += G * dt;
    let ny = m.y + m.vy * dt;
    if (aabbHitsSolid(dungeon, m.x, ny, m.w, m.h)) {
      const dir = Math.sign(ny - m.y);
      ny = m.y;
      while (dir !== 0 && !aabbHitsSolid(dungeon, m.x, ny + dir, m.w, m.h)) ny += dir;
      m.vy = 0;
    }
    m.y = ny;
    return null;
  }

  m.hitFlash = Math.max(0, m.hitFlash - dt);
  m.attackTimer = Math.max(0, m.attackTimer - dt);

  // Pick nearest live player — but only players in the same room.
  // Room walls are fully sealed (see dungeon.js), so a monster that sees
  // a player across a wall would try to chase it, hit the wall, and get
  // stuck; limiting detection to same-room removes that.
  const myRoom = dungeon?.rooms?.[m.roomIndex];
  let best = null, bestD = Infinity;
  for (const p of players) {
    if (!p || p.hp <= 0) continue;
    if (myRoom) {
      const pcol = Math.floor((p.x + p.w / 2) / TILE);
      if (pcol < myRoom.x || pcol >= myRoom.x + myRoom.w) continue;
    }
    const dx = (p.x + p.w / 2) - (m.x + m.w / 2);
    const dy = (p.y + p.h / 2) - (m.y + m.h / 2);
    const d = Math.hypot(dx, dy);
    if (d < bestD) { best = p; bestD = d; }
  }

  // State transitions
  if (m.state === 'patrol') {
    if (best && bestD <= def.detectRadius && Math.abs(best.y - m.y) < 100) {
      m.state = 'aggro';
      m.targetId = best.id;
    }
  } else if (m.state === 'aggro') {
    if (!best || bestD > def.leashRange) {
      m.state = 'patrol';
      m.targetId = null;
      m.windupTimer = 0;
    } else {
      m.targetId = best.id;
    }
  }

  // Resolve swing event (windup just finished this frame?)
  let swingEvent = null;
  if (m.windupTimer > 0) {
    m.windupTimer = Math.max(0, m.windupTimer - dt);
    if (m.windupTimer === 0) {
      const t = best;
      if (t) {
        const dx = (t.x + t.w / 2) - (m.x + m.w / 2);
        const dy = (t.y + t.h / 2) - (m.y + m.h / 2);
        if (Math.abs(dx) <= def.attackRadius && Math.abs(dy) < 60) {
          swingEvent = { targetId: t.id, damage: def.attackDamage * (m.dmgMult || 1) };
          m.attackTimer = def.attackCooldown;
        } else {
          m.attackTimer = 0.35;   // whiffed
        }
      } else {
        m.attackTimer = 0.35;
      }
    }
  }

  // --- Horizontal movement ---
  let targetVx = m.vx;
  if (m.state === 'patrol') {
    // Bounce between patrolMin/patrolMax.
    let nx = m.x + m.vx * dt;
    if (nx < m.patrolMin) { nx = m.patrolMin; targetVx = def.speed; }
    if (nx + m.w > m.patrolMax) { nx = m.patrolMax - m.w; targetVx = -def.speed; }
    m.vx = targetVx;
  } else if (m.state === 'aggro' && best) {
    const dx = (best.x + best.w / 2) - (m.x + m.w / 2);
    const dir = Math.sign(dx) || (m.vx >= 0 ? 1 : -1);
    const inAttackRange = Math.abs(dx) <= def.attackRadius && Math.abs(best.y - m.y) < 60;

    if (m.windupTimer > 0) {
      m.vx = 0;
    } else if (inAttackRange) {
      m.vx = 0;
      if (m.attackTimer <= 0) {
        m.windupTimer = def.attackWindup;
      }
    } else {
      m.vx = dir * def.speed * def.aggroSpeedMult;
    }
  }

  // Step-by-step horizontal collision (slide up to the wall, then bounce).
  {
    let nx = m.x + m.vx * dt;
    if (aabbHitsSolid(dungeon, nx, m.y, m.w, m.h)) {
      const dir = Math.sign(nx - m.x);
      nx = m.x;
      while (dir !== 0 && !aabbHitsSolid(dungeon, nx + dir, m.y, m.w, m.h)) nx += dir;
      m.vx = -m.vx;
    }
    m.x = nx;
  }

  // --- Vertical movement (gravity + step-by-step floor resolve) ---
  m.vy += G * dt;
  {
    let ny = m.y + m.vy * dt;
    if (aabbHitsSolid(dungeon, m.x, ny, m.w, m.h)) {
      const dir = Math.sign(ny - m.y);
      ny = m.y;
      while (dir !== 0 && !aabbHitsSolid(dungeon, m.x, ny + dir, m.w, m.h)) ny += dir;
      m.vy = 0;
    }
    m.y = ny;
  }

  return swingEvent;
}

// Bosses / mini-bosses drop a no-decay "essence" on top of the normal food
// drop. The essence is tied to the monster family — used for legendary
// recipes back at a cook pot.
const ESSENCE_BY_DEFID = {
  goblin: 'goblin_essence',
  ghost:  'ghost_essence',
  // Other monster families don't get essences in the demo roster.
};

// Apply damage. If the monster dies, return an ARRAY of drop items
// (normal food + optional essence for bosses). Callers should loop.
export function damageMonster(m, amount) {
  if (!m.alive) return null;
  m.hp -= amount;
  m.hitFlash = 0.1;
  if (m.hp <= 0) {
    m.alive = false;
    const def = MONSTER_DEFS[m.defId];
    const drops = [createItem(def.drop)];
    if ((m.hpMult || 1) >= 1.8) {
      const essenceId = ESSENCE_BY_DEFID[m.defId];
      if (essenceId) drops.push(createItem(essenceId));
    }
    return drops;
  }
  return null;
}
