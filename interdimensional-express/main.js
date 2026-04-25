(function () {
  'use strict';

  // =====================================================================
  //  Canvas
  // =====================================================================
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, GROUND = 0;
  function resize() {
    W = canvas.width = window.innerWidth;
    H = canvas.height = window.innerHeight;
    GROUND = Math.round(H * 0.74);
  }
  window.addEventListener('resize', resize);
  resize();

  // =====================================================================
  //  Constants
  // =====================================================================
  const CAR_W = 190, CAR_H = 82;
  const ENGINE_W = 220, ENGINE_H = 108;
  const COUPLER_GAP = 10;
  const SLOTS_PER_CAR = 2;
  const TRAIN_RIGHT_PAD = 0.20;
  const MAX_ENEMIES = 50;
  const BUILD_CAR_COST = 80;
  const SAFE_ENGINE_PCT = 0.15;

  // =====================================================================
  //  Data: maps, units, enemies
  // =====================================================================
  const MAPS = [
    {
      name: 'Steppe of Ash',
      length: 900,
      palette: {
        sky: ['#231a36', '#3d2b52'],
        far: '#4a3561', mid: '#362548', near: '#251630',
        ground: '#19101c', track: '#3a2950',
      },
      difficulty: 1.0, spawnBase: 2.6, silhouette: 'hills',
    },
    {
      name: 'Glass Desert',
      length: 1200,
      palette: {
        sky: ['#2a1d14', '#5a3c22'],
        far: '#7a5030', mid: '#5a3820', near: '#3a2415',
        ground: '#2a1a10', track: '#5a3c22',
      },
      difficulty: 1.5, spawnBase: 2.0, silhouette: 'dunes',
    },
    {
      name: 'Void Between',
      length: 1500,
      palette: {
        sky: ['#05050f', '#181630'],
        far: '#1c1a3c', mid: '#110f28', near: '#0a0818',
        ground: '#05040e', track: '#241f48',
      },
      difficulty: 2.1, spawnBase: 1.5, silhouette: 'spires',
    },
  ];

  const UNIT_TYPES = {
    rifle:  { name: 'Rifle',  cost: 20, hp: 30, dmg: 5,  range: 360, cd: 0.50, color: '#ffd36a', role: 'ranged' },
    cannon: { name: 'Cannon', cost: 50, hp: 45, dmg: 16, range: 520, cd: 1.40, splash: 56, color: '#ff8a52', role: 'ranged' },
    guard:  { name: 'Guard',  cost: 30, hp: 70, dmg: 12, range: 72,  cd: 0.60, color: '#6cff9c', role: 'melee' },
  };

  const ENEMY_TYPES = {
    raider:   { hp: 22,  spd: 120, dmg: 5,  reward: 6,  color: '#ff6b6b', kind: 'ground' },
    saboteur: { hp: 14,  spd: 150, dmg: 0,  reward: 10, color: '#c06bff', kind: 'sab' },
    glider:   { hp: 16,  spd: 110, dmg: 6,  reward: 8,  color: '#6bdcff', kind: 'air' },
    boss:     { hp: 340, spd: 62,  dmg: 18, reward: 80, color: '#ff4070', kind: 'ground', big: true },
  };

  // =====================================================================
  //  State
  // =====================================================================
  const state = {
    status: 'playing', // 'playing' | 'victory' | 'defeat'
    mapIdx: 0,
    map: MAPS[0],
    time: 0,
    distance: 0,
    parallax: 0,
    scrap: 80,
    kills: 0,
    train: null,
    engineer: null,
    commander: { selected: 'rifle' },
    units: [],
    enemies: [],
    traps: [],
    projectiles: [],
    fx: [],
    spawnTimer: 0,
    bossSpawned: false,
    trainSpeed: 0,
    mouse: { x: -1, y: -1 },
    bannerUntil: 0,
    camX: 0,
    dust: [],
  };

  // =====================================================================
  //  Helpers
  // =====================================================================
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

  function toast(msg, ms = 1800) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.style.opacity = '0'; }, ms);
  }
  function banner(text, sub = '', ms = 2200) {
    const el = document.getElementById('banner');
    el.innerHTML = text + (sub ? `<span class="sub">${sub}</span>` : '');
    el.style.display = 'block';
    state.bannerUntil = state.time + ms / 1000;
  }
  function hideBanner() {
    document.getElementById('banner').style.display = 'none';
  }

  function engineCenterX() {
    return W * (1 - TRAIN_RIGHT_PAD) - ENGINE_W / 2;
  }
  function carCenterX(idx) {
    if (idx === 0) return engineCenterX();
    const engineLeft = engineCenterX() - ENGINE_W / 2;
    const firstCarCx = engineLeft - COUPLER_GAP - CAR_W / 2;
    return firstCarCx - (idx - 1) * (CAR_W + COUPLER_GAP);
  }
  function carBounds(idx) {
    const cx = carCenterX(idx);
    const w = idx === 0 ? ENGINE_W : CAR_W;
    const h = idx === 0 ? ENGINE_H : CAR_H;
    const top = GROUND - h;
    return { cx, left: cx - w / 2, right: cx + w / 2, top, w, h };
  }
  function trainLeftEdge() {
    return carBounds(state.train.cars.length - 1).left;
  }
  function trainRightEdge() {
    return carBounds(0).right;
  }
  function slotPosition(carIdx, slotIdx) {
    if (carIdx === 0) return null;
    const b = carBounds(carIdx);
    const gap = b.w / (SLOTS_PER_CAR + 1);
    return { x: b.left + gap * (slotIdx + 1), y: b.top - 10 };
  }
  function findSlotAt(sx, sy) {
    for (let i = 1; i < state.train.cars.length; i++) {
      for (let s = 0; s < SLOTS_PER_CAR; s++) {
        const p = slotPosition(i, s);
        if (dist(sx, sy, p.x, p.y) < 26) return { carIdx: i, slotIdx: s };
      }
    }
    return null;
  }
  function unitAtSlot(carIdx, slotIdx) {
    return state.units.find(u => u.carIdx === carIdx && u.slotIdx === slotIdx) || null;
  }
  function carAtX(x) {
    for (let i = 0; i < state.train.cars.length; i++) {
      const b = carBounds(i);
      if (x >= b.left && x <= b.right) return i;
    }
    let best = 1, bestd = Infinity;
    for (let i = 0; i < state.train.cars.length; i++) {
      const d = Math.abs(x - carBounds(i).cx);
      if (d < bestd) { bestd = d; best = i; }
    }
    return best;
  }

  // =====================================================================
  //  Initialization
  // =====================================================================
  function newGame() {
    state.mapIdx = 0;
    state.scrap = 80;
    state.kills = 0;
    state.units = [];
    state.train = null;
    loadMap(0);
  }
  function loadMap(idx) {
    state.mapIdx = idx;
    state.map = MAPS[idx];
    state.distance = 0;
    state.parallax = 0;
    state.enemies.length = 0;
    state.traps.length = 0;
    state.projectiles.length = 0;
    state.fx.length = 0;
    state.spawnTimer = 0;
    state.bossSpawned = false;
    state.status = 'playing';
    if (!state.train) {
      state.train = {
        cars: [
          { kind: 'engine', hp: 100, maxHp: 100 },
          { kind: 'flat',   hp: 60,  maxHp: 60 },
          { kind: 'flat',   hp: 60,  maxHp: 60 },
        ],
        stalled: false,
        stallTimer: 0,
        baseSpeed: 52,
      };
    } else {
      for (const c of state.train.cars) c.hp = c.maxHp;
      state.train.stalled = false;
      state.train.stallTimer = 0;
    }
    state.engineer = {
      x: carCenterX(Math.min(1, state.train.cars.length - 1)),
      y: 0, action: null, progress: 0, bop: 0,
    };
    state.camX = state.engineer.x - W / 2;
    state.dust = seedDust();
    banner(`MAP ${idx + 1} · ${state.map.name}`, 'Defend the Express', 2200);
  }

  // =====================================================================
  //  Input
  // =====================================================================
  const keys = {};
  function bindInput() {
    window.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      const wasDown = !!keys[k];
      keys[k] = true;
      if (wasDown) return;
      if (k === '1') state.commander.selected = 'rifle';
      if (k === '2') state.commander.selected = 'cannon';
      if (k === '3') state.commander.selected = 'guard';
      if (k === 'b' && state.status === 'playing') tryBuildCar();
      if (k === 'r' && state.status !== 'playing') newGame();
    });
    window.addEventListener('keyup', (e) => {
      keys[e.key.toLowerCase()] = false;
    });
    canvas.addEventListener('mousemove', (e) => {
      state.mouse.x = e.clientX; state.mouse.y = e.clientY;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (state.status !== 'playing') return;
      if (e.button === 0) handleLeftClick(e.clientX, e.clientY);
      else if (e.button === 2) handleRightClick(e.clientX, e.clientY);
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  function handleLeftClick(sx, sy) {
    const slot = findSlotAt(sx + state.camX, sy);
    if (!slot) return;
    if (unitAtSlot(slot.carIdx, slot.slotIdx)) { toast('Slot occupied'); return; }
    const type = state.commander.selected;
    const def = UNIT_TYPES[type];
    if (state.scrap < def.cost) { toast(`Not enough scrap (need ${def.cost})`); return; }
    state.scrap -= def.cost;
    const p = slotPosition(slot.carIdx, slot.slotIdx);
    state.units.push({
      type, carIdx: slot.carIdx, slotIdx: slot.slotIdx,
      hp: def.hp, maxHp: def.hp, cd: 0, flashT: 0,
    });
    pushFx({ kind: 'ring', x: p.x, y: p.y, r: 0, rMax: 28, t: 0, life: 0.4, color: def.color });
  }
  function handleRightClick(sx, sy) {
    const slot = findSlotAt(sx + state.camX, sy);
    if (!slot) return;
    const u = unitAtSlot(slot.carIdx, slot.slotIdx);
    if (!u) return;
    const def = UNIT_TYPES[u.type];
    const refund = Math.floor(def.cost * 0.5);
    state.scrap += refund;
    state.units = state.units.filter(x => x !== u);
    toast(`Dismissed ${def.name} (+${refund} scrap)`);
  }
  function tryBuildCar() {
    if (state.scrap < BUILD_CAR_COST) { toast(`Need ${BUILD_CAR_COST} scrap to build car`); return; }
    const lastIdx = state.train.cars.length - 1;
    const last = carBounds(lastIdx);
    if (Math.abs(state.engineer.x - last.left) > 90) {
      toast('Stand at the back coupling to build');
      return;
    }
    state.scrap -= BUILD_CAR_COST;
    state.train.cars.push({ kind: 'flat', hp: 60, maxHp: 60 });
    toast('Car attached');
  }

  // =====================================================================
  //  Spawning
  // =====================================================================
  function spawnEnemy(type) {
    const def = ENEMY_TYPES[type];
    const diff = state.map.difficulty;
    const cars = state.train.cars.length;
    const targetCar = cars > 1
      ? 1 + Math.floor(Math.random() * (cars - 1))
      : 0;
    const side = Math.random() < 0.65 ? 'right' : 'left';
    const e = {
      type,
      hp: def.hp * diff, maxHp: def.hp * diff,
      dmg: def.dmg * diff,
      spd: def.spd,
      color: def.color,
      kind: def.kind,
      big: !!def.big,
      reward: Math.round(def.reward * diff),
      x: 0, y: 0,
      state: 'approach',
      targetCar,
      side,
      stateT: 0,
      attackCd: 0,
    };
    const footSize = e.big ? 24 : 14;
    if (def.kind === 'ground' || def.kind === 'sab') {
      e.y = GROUND - footSize;
      e.x = side === 'right' ? state.camX + W + 40 : state.camX - 40;
    } else {
      // air
      e.y = rand(40, 180);
      e.x = side === 'right' ? state.camX + W + 40 : state.camX - 40;
    }
    state.enemies.push(e);
  }

  function seedDust() {
    const arr = [];
    for (let i = 0; i < 70; i++) {
      arr.push({
        wx: (state.camX || 0) + rand(0, W),
        y: rand(GROUND - 70, GROUND + 6),
        factor: rand(0.8, 1.7),
        size: rand(1, 2.5),
        alpha: rand(0.18, 0.5),
      });
    }
    return arr;
  }
  function updateDust(dt) {
    const speed = state.trainSpeed;
    for (const d of state.dust) {
      d.wx -= speed * d.factor * dt;
      if (d.wx < state.camX - 20) {
        d.wx = state.camX + W + rand(0, 60);
        d.y = rand(GROUND - 70, GROUND + 6);
      } else if (d.wx > state.camX + W + 80) {
        d.wx = state.camX - rand(0, 60);
        d.y = rand(GROUND - 70, GROUND + 6);
      }
    }
  }

  // =====================================================================
  //  Update
  // =====================================================================
  function update(dt) {
    state.time += dt;
    if (state.time > state.bannerUntil && state.status === 'playing') hideBanner();
    if (state.status !== 'playing') return;
    updateTrain(dt);
    updateEngineer(dt);
    updateCamera(dt);
    updateWaves(dt);
    updateEnemies(dt);
    updateUnits(dt);
    updateProjectiles(dt);
    updateTraps(dt);
    updateFx(dt);
    updateDust(dt);
    checkDefeat();
    checkMapComplete();
  }

  function updateCamera(dt) {
    const target = state.engineer.x - W / 2;
    const t = Math.min(1, dt * 14);
    state.camX += (target - state.camX) * t;
  }

  function updateTrain(dt) {
    const t = state.train;
    const engine = t.cars[0];
    if (t.stallTimer > 0) {
      t.stallTimer -= dt;
      if (t.stallTimer <= 0 && t.stalled) {
        // ran out on its own — engineer didn't restart. Stays stalled until engineer acts.
        t.stallTimer = 0;
      }
    }
    const atEnd = state.distance >= state.map.length;
    const engineTooHurt = engine.hp < engine.maxHp * SAFE_ENGINE_PCT;
    const moving = !t.stalled && !engineTooHurt && !atEnd;
    const factor = clamp(engine.hp / engine.maxHp, 0.4, 1);
    state.trainSpeed = moving ? t.baseSpeed * factor : 0;
    state.distance = Math.min(state.map.length, state.distance + state.trainSpeed * dt);
    state.parallax += state.trainSpeed * dt;
  }

  function updateEngineer(dt) {
    const e = state.engineer;
    const t = state.train;
    const walkSpeed = 170;
    let vx = 0;
    if (keys['a'] || keys['arrowleft']) vx -= walkSpeed;
    if (keys['d'] || keys['arrowright']) vx += walkSpeed;
    e.x = clamp(e.x + vx * dt, trainLeftEdge() + 16, trainRightEdge() - 16);
    const idx = carAtX(e.x);
    const b = carBounds(idx);
    e.y = b.top - 8;
    e.bop = vx !== 0 ? (e.bop + dt * 9) % (Math.PI * 2) : 0;

    const hold = !!keys['e'];
    if (!hold) { e.action = null; e.progress = 0; return; }

    // Disarm: trap within reach takes priority
    const trap = findNearestTrap(e.x, 70);
    if (trap) {
      e.action = 'disarm';
      e.progress += dt / 2.4;
      if (e.progress >= 1) {
        state.traps = state.traps.filter(x => x !== trap);
        pushFx({ kind: 'burst', x: trap.x, y: trap.y, color: '#6cff9c', life: 0.5, t: 0 });
        state.scrap += 8;
        toast('Trap disarmed (+8 scrap)');
        e.progress = 0;
      }
      return;
    }

    // Engine stall / engine repair
    const engB = carBounds(0);
    const nearEngine = Math.abs(e.x - engB.cx) < engB.w / 2 + 18;
    const engine = t.cars[0];
    if (nearEngine && (t.stalled || engine.hp < engine.maxHp)) {
      e.action = t.stalled ? 'restart' : 'repair';
      const healRate = t.stalled ? 10 : 7;
      engine.hp = Math.min(engine.maxHp, engine.hp + healRate * dt);
      if (t.stalled) {
        e.progress += dt / 2.2;
        if (e.progress >= 1) {
          t.stalled = false;
          t.stallTimer = 0;
          e.progress = 0;
          toast('Engine restarted');
        }
      }
      return;
    }

    // Repair current car
    if (idx > 0) {
      const car = t.cars[idx];
      if (car && car.hp < car.maxHp) {
        e.action = 'repair';
        car.hp = Math.min(car.maxHp, car.hp + 11 * dt);
        return;
      }
    }

    e.action = null;
    e.progress = 0;
  }
  function findNearestTrap(x, maxDist) {
    let best = null, bestd = maxDist;
    for (const tr of state.traps) {
      const d = Math.abs(tr.x - x);
      if (d < bestd) { bestd = d; best = tr; }
    }
    return best;
  }

  function updateWaves(dt) {
    if (state.distance >= state.map.length) {
      // hold spawns after reaching end; wait for boss + remaining enemies
      return;
    }
    const m = state.map;
    const progress = state.distance / m.length;
    const interval = clamp(m.spawnBase - progress * 1.4, 0.7, m.spawnBase) / m.difficulty;
    state.spawnTimer += dt;
    if (state.enemies.length < MAX_ENEMIES && state.spawnTimer >= interval) {
      state.spawnTimer = 0;
      const r = Math.random();
      const t = r < 0.55 ? 'raider' : r < 0.80 ? 'saboteur' : 'glider';
      spawnEnemy(t);
    }
    if (!state.bossSpawned && progress > 0.92) {
      state.bossSpawned = true;
      spawnEnemy('boss');
      toast('A GUARDIAN APPROACHES');
    }
  }

  function updateEnemies(dt) {
    for (const e of state.enemies) {
      e.stateT += dt;
      e.attackCd = Math.max(0, e.attackCd - dt);
      updateEnemyAI(e, dt);
    }
    state.enemies = state.enemies.filter(e => e.hp > 0 && !e._remove);
  }
  function updateEnemyAI(e, dt) {
    const t = state.train;
    if (e.kind === 'sab') {
      if (e.state === 'approach') {
        const tgt = carCenterX(e.targetCar);
        e.x += Math.sign(tgt - e.x) * e.spd * dt;
        if (Math.abs(tgt - e.x) < 4) { e.state = 'plant'; e.stateT = 0; }
      } else if (e.state === 'plant') {
        if (e.stateT > 1.6) {
          state.traps.push({
            x: e.x, y: GROUND + 6,
            fuse: 6 + rand(0, 2), dmg: 24,
          });
          e.state = 'retreat'; e.stateT = 0;
        }
      } else {
        const dir = e.side === 'right' ? 1 : -1;
        e.x += dir * e.spd * 1.2 * dt;
        if (e.x < state.camX - 60 || e.x > state.camX + W + 60) e._remove = true;
      }
      return;
    }
    if (e.kind === 'air') {
      if (e.state === 'approach') {
        const b = carBounds(e.targetCar);
        const tx = b.cx + rand(-28, 28);
        const ty = b.top - 14;
        const dx = tx - e.x, dy = ty - e.y;
        const m = Math.hypot(dx, dy) + 1e-4;
        e.x += (dx / m) * e.spd * dt;
        e.y += (dy / m) * e.spd * dt;
        if (m < 8) {
          e.state = 'onboard';
          e.stateT = 0;
          e.kind = 'ground'; // land: use ground-style onboard AI
        }
      }
      return;
    }
    // ground
    if (e.state === 'approach') {
      const b = carBounds(e.targetCar);
      const target = e.x < b.cx ? b.left : b.right;
      e.x += Math.sign(target - e.x) * e.spd * dt;
      if (Math.abs(target - e.x) < 6) { e.state = 'climb'; e.stateT = 0; }
    } else if (e.state === 'climb') {
      const b = carBounds(e.targetCar);
      const ty = b.top - 10;
      e.y += -e.spd * 0.75 * dt;
      if (e.y <= ty) { e.y = ty; e.state = 'onboard'; e.stateT = 0; }
    } else if (e.state === 'onboard') {
      const units = state.units.filter(u => u.carIdx === e.targetCar);
      if (units.length > 0) {
        let best = units[0], bestd = Infinity;
        for (const u of units) {
          const p = slotPosition(u.carIdx, u.slotIdx);
          const d = Math.abs(p.x - e.x);
          if (d < bestd) { bestd = d; best = u; }
        }
        const up = slotPosition(best.carIdx, best.slotIdx);
        if (bestd > 14) {
          e.x += Math.sign(up.x - e.x) * e.spd * 0.45 * dt;
        } else if (e.attackCd <= 0) {
          best.hp -= e.dmg;
          best.flashT = 0.15;
          e.attackCd = 0.8;
          pushFx({ kind: 'spark', x: up.x, y: up.y, color: e.color, life: 0.22, t: 0 });
          if (best.hp <= 0) state.units = state.units.filter(x => x !== best);
        }
      } else {
        if (e.attackCd <= 0) {
          const car = t.cars[e.targetCar];
          if (!car) { e._remove = true; return; }
          car.hp -= e.dmg;
          e.attackCd = 0.8;
          pushFx({ kind: 'spark', x: e.x, y: e.y + 12, color: e.color, life: 0.25, t: 0 });
          if (car.hp <= 0) {
            destroyCar(e.targetCar);
            e._remove = true;
          }
        }
      }
    }
  }
  function destroyCar(idx) {
    if (idx === 0 || idx >= state.train.cars.length) return;
    state.units = state.units.filter(u => u.carIdx !== idx);
    for (const u of state.units) if (u.carIdx > idx) u.carIdx--;
    state.train.cars.splice(idx, 1);
    for (const en of state.enemies) {
      if (en.targetCar === idx) en._remove = true;
      else if (en.targetCar > idx) en.targetCar--;
    }
    pushFx({ kind: 'burst', x: carCenterX(idx), y: GROUND - 40, color: '#ff6060', life: 0.6, t: 0 });
    toast('Car destroyed!');
  }

  function updateUnits(dt) {
    for (const u of state.units) {
      u.flashT = Math.max(0, (u.flashT || 0) - dt);
      const def = UNIT_TYPES[u.type];
      u.cd = Math.max(0, u.cd - dt);
      const p = slotPosition(u.carIdx, u.slotIdx);
      if (!p) continue;
      let target = null, bestD = def.range;
      for (const e of state.enemies) {
        if (e._remove) continue;
        const d = dist(p.x, p.y, e.x, e.y);
        if (d < bestD) {
          if (def.role === 'melee') {
            if (e.state === 'onboard' && e.targetCar === u.carIdx) {
              bestD = d; target = e;
            }
          } else {
            bestD = d; target = e;
          }
        }
      }
      if (target && u.cd <= 0) {
        u.cd = def.cd;
        if (def.role === 'melee') {
          target.hp -= def.dmg;
          pushFx({ kind: 'slash', x: target.x, y: target.y, color: def.color, life: 0.2, t: 0 });
          if (target.hp <= 0) onEnemyKilled(target);
        } else {
          state.projectiles.push({
            x: p.x, y: p.y,
            tx: target.x, ty: target.y,
            speed: 900, dmg: def.dmg,
            splash: def.splash || 0, color: def.color,
          });
        }
      }
    }
    state.units = state.units.filter(u => u.hp > 0);
  }
  function onEnemyKilled(e) {
    if (e._remove) return;
    state.kills++;
    state.scrap += e.reward;
    e._remove = true;
    pushFx({ kind: 'burst', x: e.x, y: e.y, color: e.color, life: 0.35, t: 0 });
  }

  function updateProjectiles(dt) {
    for (const p of state.projectiles) {
      const dx = p.tx - p.x, dy = p.ty - p.y;
      const m = Math.hypot(dx, dy) + 1e-4;
      const step = p.speed * dt;
      if (m <= step) {
        explodeProjectile(p);
        p._done = true;
      } else {
        p.x += (dx / m) * step;
        p.y += (dy / m) * step;
      }
    }
    state.projectiles = state.projectiles.filter(p => !p._done);
  }
  function explodeProjectile(p) {
    if (p.splash > 0) {
      for (const e of state.enemies) {
        if (e._remove) continue;
        if (dist(p.tx, p.ty, e.x, e.y) <= p.splash) {
          e.hp -= p.dmg;
          if (e.hp <= 0) onEnemyKilled(e);
        }
      }
      pushFx({ kind: 'ring', x: p.tx, y: p.ty, r: 0, rMax: p.splash, t: 0, life: 0.4, color: p.color });
    } else {
      let best = null, bestd = 32;
      for (const e of state.enemies) {
        if (e._remove) continue;
        const d = dist(p.tx, p.ty, e.x, e.y);
        if (d < bestd) { bestd = d; best = e; }
      }
      if (best) {
        best.hp -= p.dmg;
        if (best.hp <= 0) onEnemyKilled(best);
        pushFx({ kind: 'spark', x: p.tx, y: p.ty, color: p.color, life: 0.2, t: 0 });
      }
    }
  }

  function updateTraps(dt) {
    for (const tr of state.traps) {
      tr.fuse -= dt;
      if (tr.fuse <= 0) {
        const eng = state.train.cars[0];
        eng.hp -= tr.dmg;
        state.train.stalled = true;
        state.train.stallTimer = 5;
        pushFx({ kind: 'burst', x: tr.x, y: GROUND - 4, color: '#ffa040', life: 0.7, t: 0 });
        toast('Track trap detonated — engine stalled!');
        tr._done = true;
      }
    }
    state.traps = state.traps.filter(tr => !tr._done);
  }

  function pushFx(fx) { state.fx.push(fx); }
  function updateFx(dt) {
    for (const f of state.fx) {
      f.t += dt;
      if (f.kind === 'ring') f.r = (f.t / f.life) * f.rMax;
    }
    state.fx = state.fx.filter(f => f.t < f.life);
  }

  function checkDefeat() {
    if (state.train.cars[0].hp <= 0) {
      state.status = 'defeat';
      state.trainSpeed = 0;
      banner('DEFEAT', 'The engine is dead. Press R to restart.', 99999);
    }
  }
  function checkMapComplete() {
    if (
      state.distance >= state.map.length &&
      state.bossSpawned &&
      state.enemies.length === 0
    ) {
      if (state.mapIdx === MAPS.length - 1) {
        state.status = 'victory';
        banner('VICTORY', 'The line rolls on. Press R to run again.', 99999);
      } else {
        loadMap(state.mapIdx + 1);
      }
    }
  }

  // =====================================================================
  //  Render
  // =====================================================================
  function render() {
    drawSky();
    drawBg();
    drawTracks();
    ctx.save();
    ctx.translate(-state.camX, 0);
    drawDust();
    drawTraps();
    drawEnemies(e => e.state === 'approach' && e.kind !== 'air');
    drawEnemies(e => e.kind === 'air' && e.state === 'approach');
    drawTrain();
    drawEnemies(e => e.state === 'climb');
    drawEnemies(e => e.state === 'onboard');
    drawEnemies(e => e.state === 'plant' || e.state === 'retreat');
    drawUnits();
    drawEngineer();
    drawProjectiles();
    drawFx();
    drawSlotHover();
    ctx.restore();
  }

  function drawDust() {
    ctx.fillStyle = '#c8b090';
    for (const d of state.dust) {
      ctx.globalAlpha = d.alpha;
      ctx.fillRect(d.wx, d.y, d.size * 2, d.size);
    }
    ctx.globalAlpha = 1;
  }

  function drawSky() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, state.map.palette.sky[0]);
    g.addColorStop(1, state.map.palette.sky[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // Stars for void map
    if (state.map.silhouette === 'spires') {
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      for (let i = 0; i < 80; i++) {
        const sx = ((i * 173 + ((state.parallax + state.camX) * 0.05) | 0) % W + W) % W;
        const sy = (i * 97) % (GROUND - 120);
        const tw = 0.5 + 0.5 * Math.sin(state.time * 2 + i);
        ctx.globalAlpha = 0.3 + 0.4 * tw;
        ctx.fillRect(sx, sy, 1.5, 1.5);
      }
      ctx.globalAlpha = 1;
    }
  }

  function drawBg() {
    const pal = state.map.palette;
    drawSilhouette(pal.far, 0.15, GROUND - 150, 0.55);
    drawSilhouette(pal.mid, 0.30, GROUND - 90,  0.75);
    drawSilhouette(pal.near,0.55, GROUND - 30,  0.95);
    ctx.fillStyle = pal.ground;
    ctx.fillRect(0, GROUND + 10, W, H - GROUND - 10);
  }
  function drawSilhouette(color, factor, baseY, scaleY) {
    const offset = (state.parallax + state.camX) * factor;
    const style = state.map.silhouette;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W + 12; x += 12) {
      const wx = x + offset;
      let h;
      if (style === 'hills') h = 50 + Math.sin(wx * 0.01) * 30 + Math.sin(wx * 0.033) * 18;
      else if (style === 'dunes') h = 40 + Math.sin(wx * 0.006) * 50 + Math.sin(wx * 0.021) * 14;
      else h = 20 + Math.pow(Math.max(0, Math.sin(wx * 0.012)), 4) * 140 + Math.sin(wx * 0.04) * 14;
      ctx.lineTo(x, baseY - h * scaleY);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();
  }

  function drawTracks() {
    const pal = state.map.palette;
    ctx.strokeStyle = pal.track;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, GROUND + 2); ctx.lineTo(W, GROUND + 2);
    ctx.moveTo(0, GROUND + 10); ctx.lineTo(W, GROUND + 10);
    ctx.stroke();
    const tieSpacing = 42;
    const off = (((state.parallax + state.camX) % tieSpacing) + tieSpacing) % tieSpacing;
    ctx.fillStyle = pal.track;
    for (let x = -off; x < W; x += tieSpacing) {
      ctx.fillRect(x, GROUND + 3, 18, 8);
    }
  }

  function drawTrain() {
    const cars = state.train.cars;
    for (let i = 0; i < cars.length - 1; i++) {
      const a = carBounds(i), b = carBounds(i + 1);
      ctx.fillStyle = '#2a1e2e';
      ctx.fillRect(b.right, GROUND - 22, a.left - b.right, 6);
    }
    for (let i = 0; i < cars.length; i++) drawCar(i, cars[i]);
  }
  function drawCar(idx, car) {
    const b = carBounds(idx);
    const isEngine = idx === 0;
    const bodyC = isEngine ? '#5a2828' : '#3c2c4a';
    const roofC = isEngine ? '#7a3636' : '#56446c';
    ctx.fillStyle = bodyC;
    ctx.fillRect(b.left, b.top, b.w, b.h);
    ctx.fillStyle = roofC;
    ctx.fillRect(b.left, b.top, b.w, 10);
    // Damage tint overlay
    const hpPct = Math.max(0, car.hp / car.maxHp);
    if (hpPct < 0.6) {
      ctx.fillStyle = `rgba(40,10,10,${(0.6 - hpPct) * 0.6})`;
      ctx.fillRect(b.left, b.top, b.w, b.h);
    }
    // Windows
    ctx.fillStyle = 'rgba(255, 228, 160, 0.38)';
    const winY = b.top + 22, winH = 18;
    for (let x = b.left + 16; x < b.right - 22; x += 34) {
      ctx.fillRect(x, winY, 22, winH);
    }
    // Engine details
    if (isEngine) {
      ctx.fillStyle = '#2a1818';
      ctx.fillRect(b.right - 44, b.top - 26, 16, 26);
      ctx.fillStyle = '#ffe080';
      ctx.beginPath();
      ctx.arc(b.right - 8, b.top + 32, 6, 0, Math.PI * 2); ctx.fill();
      // Smoke (darker if stalled)
      const stalled = state.train.stalled;
      for (let i = 0; i < 4; i++) {
        const t = ((state.time * (stalled ? 0.4 : 0.8) + i * 0.25) % 1);
        const a = 0.35 * (1 - t);
        ctx.fillStyle = stalled ? `rgba(70,40,40,${a})` : `rgba(190,175,195,${a})`;
        ctx.beginPath();
        ctx.arc(b.right - 36 + t * 30, b.top - 38 - t * 60, 8 + t * 16, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Wheels
    ctx.fillStyle = '#14101a';
    const wheelR = isEngine ? 14 : 10;
    const wheelN = isEngine ? 3 : 2;
    for (let w = 0; w < wheelN; w++) {
      const wx = b.left + (b.w / (wheelN + 1)) * (w + 1);
      ctx.beginPath(); ctx.arc(wx, GROUND, wheelR, 0, Math.PI * 2); ctx.fill();
      const ang = state.parallax * 0.09 + w * 1.2;
      ctx.strokeStyle = '#4a3a4e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(wx, GROUND);
      ctx.lineTo(wx + Math.cos(ang) * wheelR * 0.8, GROUND + Math.sin(ang) * wheelR * 0.8);
      ctx.stroke();
    }
    // HP bar
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(b.left + 8, b.top - 8, b.w - 16, 4);
    ctx.fillStyle = hpPct > 0.5 ? '#6cff9c' : hpPct > 0.22 ? '#ffc05a' : '#ff6060';
    ctx.fillRect(b.left + 8, b.top - 8, (b.w - 16) * hpPct, 4);
    // Damage smoke
    if (hpPct < 0.5) {
      for (let i = 0; i < 3; i++) {
        const t = ((state.time * 0.9 + i * 0.3) % 1);
        ctx.fillStyle = `rgba(50,40,40,${0.4 * (1 - t) * (1 - hpPct)})`;
        ctx.beginPath();
        ctx.arc(b.cx + Math.sin(state.time + i) * 20, b.top - 20 - t * 40, 6 + t * 10, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Empty slot outlines
    if (!isEngine) {
      for (let s = 0; s < SLOTS_PER_CAR; s++) {
        const p = slotPosition(idx, s);
        if (!unitAtSlot(idx, s)) {
          ctx.strokeStyle = 'rgba(255,255,255,0.22)';
          ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.arc(p.x, p.y - 2, 12, 0, Math.PI * 2); ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }
  }

  function drawUnits() {
    for (const u of state.units) {
      const def = UNIT_TYPES[u.type];
      const p = slotPosition(u.carIdx, u.slotIdx);
      if (!p) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(p.x - 14, p.y + 5, 28, 3);
      ctx.fillStyle = u.flashT > 0 ? 'rgba(255,255,255,0.9)' : def.color;
      ctx.beginPath(); ctx.arc(p.x, p.y - 2, 7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = def.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      if (u.type === 'cannon') {
        ctx.moveTo(p.x - 2, p.y - 2); ctx.lineTo(p.x + 16, p.y - 12);
      } else if (u.type === 'guard') {
        ctx.moveTo(p.x - 6, p.y - 10); ctx.lineTo(p.x + 10, p.y - 2);
      } else {
        ctx.moveTo(p.x, p.y - 2); ctx.lineTo(p.x + 16, p.y - 6);
      }
      ctx.stroke();
      const hpPct = u.hp / u.maxHp;
      if (hpPct < 1) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(p.x - 10, p.y - 16, 20, 3);
        ctx.fillStyle = hpPct > 0.5 ? '#6cff9c' : '#ff6060';
        ctx.fillRect(p.x - 10, p.y - 16, 20 * hpPct, 3);
      }
    }
  }

  function drawEngineer() {
    const e = state.engineer;
    const bop = Math.sin(e.bop) * 2;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.ellipse(e.x, e.y + 14, 9, 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#80c4ff';
    ctx.fillRect(e.x - 5, e.y - 4 + bop, 10, 14);
    ctx.fillStyle = '#f0c6a0';
    ctx.beginPath(); ctx.arc(e.x, e.y - 9 + bop, 5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffd36a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(e.x + 5, e.y + 2 + bop); ctx.lineTo(e.x + 13, e.y - 4 + bop);
    ctx.stroke();
    if (e.action) {
      const label = e.action === 'disarm' ? 'Disarming'
                  : e.action === 'restart' ? 'Restarting'
                  : 'Repairing';
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(e.x - 40, e.y - 38, 80, 13);
      ctx.fillStyle = '#ffd36a';
      ctx.font = '10px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(label, e.x, e.y - 28);
      if (e.action === 'disarm' || e.action === 'restart') {
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        ctx.fillRect(e.x - 30, e.y - 23, 60, 3);
        ctx.fillStyle = '#6cff9c';
        ctx.fillRect(e.x - 30, e.y - 23, 60 * e.progress, 3);
      }
    }
  }

  function drawEnemies(filter) {
    for (const e of state.enemies) {
      if (!filter(e)) continue;
      drawEnemy(e);
    }
  }
  function drawEnemy(e) {
    const size = e.big ? 22 : 12;
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.ellipse(e.x, e.y + size, size * 0.9, 3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = e.color;
    if (e.kind === 'air' && e.state === 'approach') {
      const flap = Math.sin(state.time * 16) * 3;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(e.x - 16, e.y - 6 + flap);
      ctx.lineTo(e.x - 16, e.y + 4); ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(e.x + 16, e.y - 6 + flap);
      ctx.lineTo(e.x + 16, e.y + 4); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(e.x, e.y, 6, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(e.x, e.y, size * 0.7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = e.color;
      ctx.lineWidth = 2;
      const swing = Math.sin(state.time * 10 + e.x * 0.05) * 4;
      ctx.beginPath();
      ctx.moveTo(e.x - 4, e.y + size * 0.6); ctx.lineTo(e.x - 4 + swing, e.y + size + 1);
      ctx.moveTo(e.x + 4, e.y + size * 0.6); ctx.lineTo(e.x + 4 - swing, e.y + size + 1);
      ctx.stroke();
      if (e.big) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(e.x, e.y, size * 0.7 + 4, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    const pct = e.hp / e.maxHp;
    if (pct < 1 || e.big) {
      const bw = e.big ? 54 : 22;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(e.x - bw / 2, e.y - size - 8, bw, 3);
      ctx.fillStyle = pct > 0.5 ? '#ff9c6b' : '#ff5a5a';
      ctx.fillRect(e.x - bw / 2, e.y - size - 8, bw * pct, 3);
    }
  }

  function drawTraps() {
    for (const tr of state.traps) {
      const pulse = 0.5 + 0.5 * Math.sin(state.time * 6);
      ctx.fillStyle = `rgba(255,120,70,${0.6 + pulse * 0.3})`;
      ctx.beginPath(); ctx.arc(tr.x, tr.y, 7, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,160,90,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(tr.x, tr.y, 12 + pulse * 3, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = '10px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(tr.fuse.toFixed(1), tr.x, tr.y - 14);
    }
  }

  function drawProjectiles() {
    for (const p of state.projectiles) {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2;
      const dx = p.tx - p.x, dy = p.ty - p.y;
      const m = Math.hypot(dx, dy) + 1e-4;
      const tx = -dx / m * 14, ty = -dy / m * 14;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + tx, p.y + ty);
      ctx.stroke();
    }
  }

  function drawFx() {
    for (const f of state.fx) {
      const a = 1 - (f.t / f.life);
      ctx.globalAlpha = Math.max(0, a);
      if (f.kind === 'ring') {
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.stroke();
      } else if (f.kind === 'burst') {
        ctx.fillStyle = f.color;
        const n = 8;
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2;
          const r = 4 + f.t * 40;
          ctx.beginPath();
          ctx.arc(f.x + Math.cos(ang) * r, f.y + Math.sin(ang) * r, 3 * a, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (f.kind === 'spark') {
        ctx.fillStyle = f.color;
        ctx.beginPath(); ctx.arc(f.x, f.y, 5 * a, 0, Math.PI * 2); ctx.fill();
      } else if (f.kind === 'slash') {
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(f.x - 14, f.y - 14);
        ctx.lineTo(f.x + 14, f.y + 14);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawSlotHover() {
    const m = state.mouse;
    if (m.x < 0) return;
    const slot = findSlotAt(m.x + state.camX, m.y);
    if (!slot) return;
    const p = slotPosition(slot.carIdx, slot.slotIdx);
    const def = UNIT_TYPES[state.commander.selected];
    const occupied = !!unitAtSlot(slot.carIdx, slot.slotIdx);
    ctx.strokeStyle = occupied ? '#ff5a5a'
                     : state.scrap >= def.cost ? def.color
                     : '#ffa040';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(p.x, p.y - 2, 14, 0, Math.PI * 2); ctx.stroke();
    if (!occupied && state.scrap >= def.cost && def.role === 'ranged') {
      ctx.globalAlpha = 0.15;
      ctx.strokeStyle = def.color;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(p.x, p.y - 2, def.range, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // =====================================================================
  //  HUD
  // =====================================================================
  function updateHUD() {
    const mapNameEl = document.getElementById('map-name');
    mapNameEl.firstElementChild.textContent = state.map.name;
    document.getElementById('map-idx').textContent = `Map ${state.mapIdx + 1}/${MAPS.length}`;
    const pct = Math.min(100, (state.distance / state.map.length) * 100);
    document.getElementById('map-bar').style.width = pct + '%';
    document.getElementById('scrap').textContent = state.scrap;
    document.getElementById('kills').textContent = state.kills;
    const eng = state.train.cars[0];
    document.getElementById('engine-hp').textContent = `${Math.max(0, Math.round(eng.hp))}/${eng.maxHp}`;
    document.getElementById('engine-bar').style.width = Math.max(0, eng.hp / eng.maxHp * 100) + '%';
    const sp = state.trainSpeed | 0;
    document.getElementById('speed').textContent = state.train.stalled
      ? 'STALLED'
      : sp > 0 ? sp + ' units/s'
      : state.distance >= state.map.length ? 'at station' : 'idle';
    document.getElementById('train-status').textContent = state.train.stalled
      ? 'Engine stalled — engineer must restart'
      : eng.hp < eng.maxHp * SAFE_ENGINE_PCT
        ? 'Engine critical — repair NOW'
        : eng.hp < eng.maxHp * 0.5
          ? 'Engine damaged'
          : state.distance >= state.map.length
            ? 'At station — clear the guardian'
            : 'Rolling';
    const engStatusEl = document.getElementById('engineer-status');
    engStatusEl.textContent = state.engineer && state.engineer.action
      ? ({ disarm: 'Disarming trap', restart: 'Restarting engine', repair: 'Repairing' }[state.engineer.action])
      : 'Idle';
    const sel = state.commander.selected;
    document.querySelectorAll('#unit-pills .pill').forEach(p => {
      p.classList.toggle('active', p.getAttribute('data-unit') === sel);
    });
    document.getElementById('selected-unit').textContent = 'Selected: ' + UNIT_TYPES[sel].name + ' (' + UNIT_TYPES[sel].cost + ' scrap)';
    document.getElementById('c-rifle').textContent = UNIT_TYPES.rifle.cost;
    document.getElementById('c-cannon').textContent = UNIT_TYPES.cannon.cost;
    document.getElementById('c-guard').textContent = UNIT_TYPES.guard.cost;
    document.getElementById('c-car').textContent = BUILD_CAR_COST;
  }

  // =====================================================================
  //  Main loop
  // =====================================================================
  function start() {
    bindInput();
    newGame();
    let last = performance.now();
    function frame(t) {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      update(dt);
      render();
      updateHUD();
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  start();
})();
