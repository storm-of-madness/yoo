(function () {
  // ===== Canvas + viewport =================================================
  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');

  // Virtual stage coords (letterboxed / uniformly scaled into the window).
  const V_W = 1600;
  const V_H = 900;
  let view = { scale: 1, offX: 0, offY: 0 };

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    canvas.style.width = window.innerWidth + 'px';
    canvas.style.height = window.innerHeight + 'px';
    const s = Math.min(canvas.width / V_W, canvas.height / V_H);
    view.scale = s;
    view.offX = (canvas.width - V_W * s) / 2;
    view.offY = (canvas.height - V_H * s) / 2;
  }
  window.addEventListener('resize', resize);
  resize();

  // ===== Constants =========================================================
  const GROUND_Y = 720;
  const CEIL_Y = 80;
  const GRAVITY = 0.55;
  const WALL_L = 60;
  const WALL_R = V_W - 60;
  // Trampoline bounce envelope.
  //   BOUNCE_MIN:   floor so a light step-on still launches you.
  //   BOUNCE_GAIN:  each successive bounce adds this much to the previous
  //                 landing speed — "pump higher with each try".
  //   BOUNCE_MAX:   hard ceiling; once reached, the bounce stays at max
  //                 (no decay). Peak ≈ v²/(2g) = 26² / 1.1 ≈ 615 px,
  //                 targeting ~620 px requested. 5 bounces from floor to max.
  const BOUNCE_MIN  = 14;
  const BOUNCE_GAIN = 3;
  const BOUNCE_MAX  = 26;

  const ROLES = {
    aerialist: {
      color: '#ffb84d', light: '#ffe2a0', label: 'Aerialist', key: '1',
      speed: 5.5, jumpV: 13,
      // Aerialist has NO attack. She only grabs and releases — shadows or teammates.
      actionLabel: 'Grab / Release',
    },
    thrower: {
      color: '#8ed7ff', light: '#d8f1ff', label: 'Thrower', key: '2',
      speed: 4.2, jumpV: 10,
      actionLabel: 'Hurl Knives',
    },
    strongman: {
      color: '#ff7067', light: '#ffc2b0', label: 'Strongman', key: '3',
      speed: 3.4, jumpV: 9,
      actionLabel: 'Toss / Launch',
    },
  };

  // Toss profiles per teammate: how high/far Strongman launches each role.
  // Aerialist reaches swing height (rails at y=140, swing seat at rest ≈ y=420);
  // she must be tossed high enough to catch a seat on the way up/down.
  const TOSS_PROFILE = {
    aerialist: { vx: 10.0, vy: -23.0 },  // big arc — she's the air catcher
    thrower:   { vx:  9.0, vy: -17.0 },  // medium arc for mid-air knife volleys
    strongman: { vx:  7.0, vy: -14.0 },  // noop (strongman tosses — not tossed)
  };

  // Stage layout: swings hang from tent rails, one trampoline center-stage.
  const SWINGS = [
    { anchor: { x: 480, y: 140 }, length: 280, angle: 0.2, angularVel: 0, rider: null },
    { anchor: { x: 1120, y: 140 }, length: 280, angle: -0.2, angularVel: 0, rider: null },
  ];
  const TRAMPOLINES = [
    { x: 800, y: 670, w: 180, h: 30 },
  ];

  // ===== State =============================================================
  let ENEMY_SEQ = 1;  // Stable IDs so the P2P snapshot can reference enemies.

  const state = {
    run: 1,
    wave: 0,
    waveClearDelay: 0,
    spawnQueue: [],
    spawnTimer: 0,
    enemies: [],
    projectiles: [],
    particles: [],
    sparkles: [],
    floatTexts: [],
    combo: 0,
    comboTimer: 0,
    comboPeak: 0,
    score: 0,
    activeIdx: 0,
    heart: null,
    ended: null,  // 'win' | 'lose'
    t: 0,
    testMode: false,   // no shadows spawn; boss frozen. Everything else still works.
  };

  // ===== Networking (manual-SDP WebRTC, host-authoritative, 30Hz state) =====
  // Host is locked to slot 0 (Aerialist). Guest is locked to slot 1 (Thrower).
  // Slot 2 (Strongman) is shared — either peer can press `3` to take control
  // of it; the most-recent setter wins, and we broadcast who owns it so the
  // other side knows. 1/2/3 in multiplayer selects which slot your OWN input
  // drives; it does NOT move anyone else's control.
  const HOST_SLOT = 0;
  const GUEST_SLOT = 1;
  const net = {
    role: 'local',        // 'local' | 'host' | 'guest'
    pc: null,             // RTCPeerConnection
    dc: null,             // RTCDataChannel
    localActive: 0,       // which slot *this* peer currently drives
    remoteActive: -1,     // which slot the peer on the wire drives (host side)
    partnerActive: -1,    // mirror of the other peer's active (for UI only)
    remoteInput: { left: false, right: false },
    lastSnapshotSent: 0,
    lastSnapshotRecv: null,
    connected: false,
  };

  // Players — fixed party of three, player switches active.
  const players = [
    makePlayer('aerialist', 360, GROUND_Y),
    makePlayer('thrower',   800, GROUND_Y),
    makePlayer('strongman', 1240, GROUND_Y),
  ];

  function makePlayer(role, x, y) {
    return {
      role, x, y, vx: 0, vy: 0,
      onGround: true, onSwing: null,
      grabbed: null,      // shadow OR teammate that this player is carrying
      carriedBy: null,    // set when this player is held by the Aerialist
      facing: 1,
      hp: 4, maxHp: 4, invuln: 0,
      down: false,
      attackCd: 0,
      animT: 0,
      state: 'idle',  // 'idle' | 'air' | 'swing' | 'attack' | 'throw'
      attackAnimT: 0,
      tossedT: 0,        // visible trail window after a toss
    };
  }

  // Wave schedule (5 waves + heart).
  const WAVES = [
    { small: 4, giant: 0, split: 0 },
    { small: 5, giant: 1, split: 0 },
    { small: 3, giant: 1, split: 2 },
    { small: 4, giant: 2, split: 2 },
    { small: 6, giant: 2, split: 3 },
  ];
  // Combo is now a cosmetic milestone (colors gold at 15) and a tiny dmg
  // boost when flinging shadows at the Heart. It is no longer the boss gate.
  const COMBO_MILESTONE = 15;

  // ===== Input =============================================================
  const keys = {};
  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    // Ignore when typing into a textarea (SDP paste).
    const tag = e.target && e.target.tagName;
    if (tag === 'TEXTAREA' || tag === 'INPUT') return;
    const k = e.key.toLowerCase();
    keys[k] = true;
    if (k === '1') setActive(0);
    else if (k === '2') setActive(1);
    else if (k === '3') setActive(2);
    else if (k === 'j') triggerLocalAction();
    else if (k === 'w' || k === 'arrowup') triggerLocalJump();
    else if (k === 't') toggleTestMode();
    else if (k === 'r' && state.ended) resetRun();
    else return;
    e.preventDefault();
  });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
  canvas.addEventListener('mousedown', (e) => e.preventDefault());

  function setActive(i) {
    if (players[i].down) return;
    // Keep the two "active" fields perfectly in sync in every mode. The UI
    // reads state.activeIdx; physics reads net.localActive.
    state.activeIdx = i;
    net.localActive = i;
    if (net.role === 'guest') {
      netSend({ type: 'active', active: i });
    }
    renderRoster();
  }

  function toggleTestMode() {
    if (net.role === 'guest') return;  // Host authoritative
    state.testMode = !state.testMode;
    if (state.testMode) {
      state.spawnQueue = [];
      state.enemies = [];
      state.projectiles = [];
      state.heart = null;
      state.ended = null;
      state.combo = 0; state.comboTimer = 0;
      document.getElementById('heart-hud').classList.remove('on');
      document.getElementById('hud-req').classList.add('hidden');
      document.getElementById('banner').classList.add('hidden');
      pushFloat(V_W / 2, 220, 'TEST MODE — no shadows', '#9affc4');
    } else {
      pushFloat(V_W / 2, 220, 'Combat armed', '#ffe080');
      state.wave = 0;
      startWave(1);
    }
    document.getElementById('test-badge').classList.toggle('on', state.testMode);
    updateHud();
  }

  // ===== Actions ===========================================================
  function activePlayer() { return players[state.activeIdx]; }

  // Continuous (A/D) input for a given slot. Host is the only side that ever
  // reads this — guest's physics is disabled. The host drives whichever slot
  // `net.localActive` points at, using its own keys, and drives whichever
  // slot `net.remoteActive` points at using the last `remoteInput` it received
  // from the guest. If both peers target the same slot, the host's local
  // keys win (self-check runs first).
  function getInputFor(i) {
    if (net.role === 'guest') return { left: false, right: false };
    if (i === net.localActive) {
      return { left: !!(keys['a'] || keys['arrowleft']), right: !!(keys['d'] || keys['arrowright']) };
    }
    if (net.role === 'host' && i === net.remoteActive) {
      return net.remoteInput;
    }
    return { left: false, right: false };
  }

  // A single pair of (action, jump) handlers now takes a player, so that
  // host can dispatch events arriving from the guest to the correct slot.
  function triggerLocalAction() {
    if (net.role === 'guest') {
      netSend({ type: 'event', action: 'action', active: net.localActive });
      return;
    }
    doAction(players[net.localActive]);
  }
  function triggerLocalJump() {
    if (net.role === 'guest') {
      netSend({ type: 'event', action: 'jump', active: net.localActive });
      return;
    }
    doJump(players[net.localActive]);
  }

  function doJump(p) {
    p = p || activePlayer();
    if (p.down) return;
    // Try to grab a swing if near one and airborne/ground.
    if (!p.onSwing) {
      let best = null, bestD = 90;
      for (const s of SWINGS) {
        const sx = s.anchor.x + Math.sin(s.angle) * s.length;
        const sy = s.anchor.y + Math.cos(s.angle) * s.length;
        const d = Math.hypot(p.x - sx, p.y - sy);
        if (d < bestD) { best = s; bestD = d; }
      }
      if (best && !best.rider) {
        mountSwing(p, best);
        return;
      }
    }
    if (p.onSwing) {
      // Dismount — launch along current tangent.
      dismountSwing(p, true);
      return;
    }
    if (p.onGround) {
      p.vy = -ROLES[p.role].jumpV;
      p.onGround = false;
      p.state = 'air';
    }
  }

  function mountSwing(p, s) {
    s.rider = p;
    p.onSwing = s;
    p.onGround = false;
    p.state = 'swing';
    p.vx = 0; p.vy = 0;
    // Give a little push in the player's facing so the swing has motion.
    s.angularVel += p.facing * 0.04;
  }

  function dismountSwing(p, boost) {
    const s = p.onSwing;
    if (!s) return;
    // Tangent of pendulum: (cos(a), -sin(a)) × angularVel × length.
    const tx = Math.cos(s.angle) * s.length * s.angularVel;
    const ty = -Math.sin(s.angle) * s.length * s.angularVel;
    p.vx = tx * 2.3 + (boost ? p.facing * 2 : 0);
    p.vy = ty * 2.3 - (boost ? 6 : 0);
    s.rider = null;
    p.onSwing = null;
    p.onGround = false;
    p.state = 'air';
  }

  function doAction(p) {
    p = p || activePlayer();
    if (p.down || p.attackCd > 0) return;
    p.attackAnimT = 14;

    // ------------------------------------------------------------------
    // STRONGMAN — no direct damage. Tosses a grounded teammate if one is
    // adjacent, otherwise uppercuts grounded shadows (launches only).
    // ------------------------------------------------------------------
    if (p.role === 'strongman') {
      const mate = p.onGround ? nearestTeammate(p, 72, { onGroundOnly: true }) : null;
      if (mate) {
        const prof = TOSS_PROFILE[mate.role];
        mate.vx = prof.vx * p.facing;
        mate.vy = prof.vy;
        mate.onGround = false;
        mate.state = 'air';
        mate.invuln = 22;
        mate.tossedT = 36;
        // Aerialist re-grabs, etc. — clear any prior carry state.
        if (mate.carriedBy) { mate.carriedBy.grabbed = null; mate.carriedBy = null; }
        p.attackCd = 26;
        pushFloat(p.x, p.y - 60, 'TOSS →', '#ffd28a');
        pushFloat(mate.x, mate.y - 50, ROLES[mate.role].label.toUpperCase() + '!', ROLES[mate.role].light);
        spawnSparkles(mate.x, mate.y, '#ffd28a', 12);
        return;
      }
      // Uppercut — launches grounded shadows. Deals no damage.
      p.attackCd = 16;
      const hit = enemiesInArc(p, 96, 120).filter(e => !e.airborne && e.type !== 'heart');
      if (hit.length === 0) {
        pushFloat(p.x, p.y - 60, 'whiff', '#a080b0');
        return;
      }
      for (const e of hit) {
        e.vy = -16.5;
        e.vx = p.facing * 4 + rand(-1, 1);
        e.airborne = true;
        e.stunTimer = 0;
        spawnSparkles(e.x, e.y, '#ffd28a', 10);
        pushFloat(e.x, e.y - 30, 'LAUNCHED', '#ffe080');
      }
      pushFloat(p.x, p.y - 60, 'UPPERCUT!', '#ffd28a');
      return;
    }

    // ------------------------------------------------------------------
    // THROWER — knives are useless against grounded shadows (pass through).
    // Damage only lands on airborne shadows and really hurts when an
    // enemy is pinned in Aerialist's grip.
    // ------------------------------------------------------------------
    if (p.role === 'thrower') {
      p.attackCd = 12;
      for (let i = 0; i < 2; i++) {
        state.projectiles.push({
          x: p.x + p.facing * 30,
          y: p.y - 30 + (i === 0 ? -6 : 8),
          vx: p.facing * 16,
          vy: (i === 0 ? -1.2 : 0.8),
          life: 70,
          owner: p,
        });
      }
      return;
    }

    // ------------------------------------------------------------------
    // AERIALIST — NO ATTACK. Pure grabber/positioner.
    //   Not holding: grab a nearby airborne shadow OR an airborne teammate.
    //   Holding: RELEASE with swing/velocity momentum. Released shadows
    //            are flagged `flung` — if one hits the Heart it triggers
    //            the stun window that lets Thrower's knives connect.
    // ------------------------------------------------------------------
    if (p.role === 'aerialist') {
      if (p.grabbed) {
        const t = p.grabbed;
        const momentumX = (p.vx || 0);
        const momentumY = (p.vy || 0);
        if (t.role) {
          // Releasing a teammate.
          t.vx = p.facing * 11 + momentumX * 0.5;
          t.vy = -9 + momentumY * 0.3;
          t.onGround = false;
          t.state = 'air';
          t.invuln = 14;
          t.tossedT = 24;
          t.carriedBy = null;
          pushFloat(t.x, t.y - 40, 'HAND-OFF!', '#ffe2a0');
        } else {
          // Releasing a shadow — this is the Heart-damage delivery.
          t.vx = p.facing * 17 + momentumX * 0.6;
          t.vy = -11 + momentumY * 0.45;
          t.grabbedBy = null;
          t.airborne = true;
          t.stunTimer = 16;
          t.flung = true;
          t.flungUntil = 70;
          t.flungBy = p;
          pushFloat(t.x, t.y - 30, 'FLING!', '#ffd98a');
          spawnSparkles(t.x, t.y, '#ffd98a', 10);
        }
        p.grabbed = null;
        p.attackCd = 8;
        return;
      }
      // Must be in the air to grab. (On a swing counts as airborne.)
      if (p.onGround && !p.onSwing) {
        pushFloat(p.x, p.y - 50, 'need air!', '#a080b0');
        p.attackCd = 8;
        return;
      }
      // 1) Priority: airborne shadow within reach.
      for (const e of state.enemies) {
        if (e.airborne && !e.grabbedBy && e.type !== 'heart' &&
            Math.hypot(e.x - p.x, e.y - p.y) < 100) {
          p.grabbed = e;
          e.grabbedBy = p;
          e.flung = false;
          p.attackCd = 6;
          spawnSparkles(e.x, e.y, '#ffe2a0', 8);
          pushFloat(e.x, e.y - 30, 'CAUGHT!', '#ffe2a0');
          return;
        }
      }
      // 2) Teammate catch — airborne ally nearby.
      for (const other of players) {
        if (other === p || other.down) continue;
        if (other.onGround || other.onSwing || other.carriedBy) continue;
        if (Math.hypot(other.x - p.x, other.y - p.y) < 90) {
          p.grabbed = other;
          other.carriedBy = p;
          other.vx = 0; other.vy = 0;
          p.attackCd = 6;
          pushFloat(other.x, other.y - 50, 'GOT YOU!', '#ffe2a0');
          return;
        }
      }
      pushFloat(p.x, p.y - 40, 'grasping…', '#a0a0c0');
      p.attackCd = 6;
    }
  }

  // Position a carrier's grabbed cargo (shadow OR teammate) at their hand.
  function dragCargo(p) {
    const c = p.grabbed;
    if (!c) return;
    if (c.role) {
      // Teammate is carried slung under/forward of the carrier.
      c.x = p.x + p.facing * 18;
      c.y = p.y - 6;
      c.vx = 0; c.vy = 0;
      c.facing = p.facing;
    } else {
      c.x = p.x + p.facing * 16;
      c.y = p.y - 24;
      c.vx = 0; c.vy = 0;
    }
  }

  function nearestTeammate(p, radius, opts) {
    const ogOnly = opts && opts.onGroundOnly;
    let best = null, bestD = radius;
    for (const other of players) {
      if (other === p || other.down) continue;
      if (ogOnly && !other.onGround) continue;
      if (other.carriedBy || other.onSwing) continue;
      const d = Math.hypot(other.x - p.x, other.y - p.y);
      if (d < bestD) { best = other; bestD = d; }
    }
    return best;
  }

  function enemiesInArc(p, reach, vertical) {
    const out = [];
    for (const e of state.enemies) {
      if (e.grabbedBy) continue;
      const dx = (e.x - p.x) * p.facing;
      const dy = Math.abs(e.y - p.y);
      if (dx > -10 && dx < reach && dy < vertical) out.push(e);
    }
    return out;
  }

  // ===== Spawning ==========================================================
  function startWave(n) {
    state.wave = n;
    state.waveClearDelay = 0;
    if (n > WAVES.length) {
      spawnHeart();
      return;
    }
    const w = WAVES[n - 1];
    const q = [];
    for (let i = 0; i < w.small; i++)  q.push('small');
    for (let i = 0; i < w.giant; i++)  q.push('giant');
    for (let i = 0; i < w.split; i++)  q.push('split');
    shuffle(q);
    state.spawnQueue = q;
    state.spawnTimer = 30;
    updateHud();
  }

  function spawnEnemy(type) {
    const fromLeft = Math.random() < 0.5;
    const x = fromLeft ? WALL_L + 20 : WALL_R - 20;
    const base = { id: ENEMY_SEQ++, type, x, y: GROUND_Y - 40, vx: 0, vy: 0, airborne: false,
      grabbedBy: null, stunTimer: 10, dead: false, hitFlash: 0, animT: 0 };
    if (type === 'small') {
      Object.assign(base, { hp: 2, maxHp: 2, r: 22, speed: 1.6, score: 10, mass: 1 });
    } else if (type === 'giant') {
      Object.assign(base, { hp: 6, maxHp: 6, r: 38, speed: 0.9, score: 40, mass: 3 });
    } else if (type === 'split') {
      Object.assign(base, { hp: 3, maxHp: 3, r: 26, speed: 1.2, score: 20, mass: 1.5, splitTier: 0 });
    }
    state.enemies.push(base);
  }

  function spawnHeart() {
    state.heart = {
      id: ENEMY_SEQ++, type: 'heart', x: V_W / 2, y: 340, vx: 0, vy: 0,
      hp: 60, maxHp: 60, r: 70, dead: false,
      armored: true, hitFlash: 0, pulseT: 0, stunTimer: 0,
      pulseCd: 90, summonCd: 180,
    };
    state.enemies.push(state.heart);
    document.getElementById('heart-hud').classList.add('on');
    document.getElementById('hud-req').classList.remove('hidden');
    pushFloat(V_W / 2, 200, 'SHADOW HEART', '#ff7a9a');
  }

  // ===== Physics ===========================================================
  function stepPhysics() {
    // Swings are simple pendulums (angle, angularVel).
    for (const s of SWINGS) {
      if (s.rider) {
        // Driven by the rider's owner input.
        const riderIdx = players.indexOf(s.rider);
        const rinp = riderIdx >= 0 ? getInputFor(riderIdx) : null;
        if (rinp) {
          if (rinp.left)  s.angularVel -= 0.010;
          if (rinp.right) s.angularVel += 0.010;
        }
        s.angularVel += -Math.sin(s.angle) * 0.009;
        s.angularVel *= 0.998;
      } else {
        s.angularVel += -Math.sin(s.angle) * 0.006;
        s.angularVel *= 0.990;
      }
      s.angle += s.angularVel;
    }

    // Players.
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (p.down) continue;
      if (p.invuln > 0) p.invuln--;
      if (p.attackCd > 0) p.attackCd--;
      if (p.attackAnimT > 0) p.attackAnimT--;
      if (p.tossedT > 0) p.tossedT--;
      p.animT++;

      // Carried by an Aerialist — position is locked to her.
      if (p.carriedBy) continue;

      if (p.onSwing) {
        // Position is locked to swing seat.
        const s = p.onSwing;
        p.x = s.anchor.x + Math.sin(s.angle) * s.length;
        p.y = s.anchor.y + Math.cos(s.angle) * s.length;
        // Facing from horizontal tangent.
        const tx = Math.cos(s.angle) * s.angularVel;
        if (Math.abs(tx) > 0.01) p.facing = tx > 0 ? 1 : -1;
        // Drag grabbed cargo along (shadow or teammate).
        dragCargo(p);
        continue;
      }

      const inp = getInputFor(i);
      const role = ROLES[p.role];
      if (inp.left)       { p.vx = -role.speed; p.facing = -1; }
      else if (inp.right) { p.vx = role.speed;  p.facing = 1; }
      else p.vx *= 0.72;

      p.vy += GRAVITY;
      p.x += p.vx; p.y += p.vy;

      // Walls.
      if (p.x < WALL_L) { p.x = WALL_L; p.vx = Math.max(0, p.vx); }
      if (p.x > WALL_R) { p.x = WALL_R; p.vx = Math.min(0, p.vx); }

      // Trampolines. Each bounce gives back the landing speed PLUS a fixed
      // gain, so repeated bounces climb higher until saturating at
      // BOUNCE_MAX — then they stay there (no decay, no drift past max).
      // The old code used `|vy| + 4` with no cap, so bounces grew forever.
      if (p.vy > 0) {
        for (const t of TRAMPOLINES) {
          if (p.x > t.x - t.w / 2 && p.x < t.x + t.w / 2 &&
              p.y > t.y - 8 && p.y < t.y + t.h) {
            p.y = t.y - 8;
            const impact = Math.abs(p.vy);
            const speed = Math.min(BOUNCE_MAX, Math.max(BOUNCE_MIN, impact + BOUNCE_GAIN));
            p.vy = -speed;
            p.onGround = false;
            p.state = 'air';
            spawnSparkles(p.x, t.y, '#9effda', 4);
          }
        }
      }

      // Ground.
      if (p.y >= GROUND_Y) {
        p.y = GROUND_Y;
        p.vy = 0;
        p.onGround = true;
        if (p.state === 'air') p.state = 'idle';
      } else {
        p.onGround = false;
      }

      // Drag any grabbed cargo (shadow or teammate) to the carrier.
      dragCargo(p);
    }

    // Enemies.
    for (const e of state.enemies) {
      if (e.dead) continue;
      if (e.grabbedBy) continue;
      if (e.type === 'heart') { stepHeart(e); continue; }
      if (e.hitFlash > 0) e.hitFlash--;
      if (e.stunTimer > 0) e.stunTimer--;
      e.animT++;

      e.vy += GRAVITY;

      if (!e.airborne && e.stunTimer <= 0) {
        // Walk toward nearest alive player.
        const tgt = nearestAlivePlayer(e);
        if (tgt) {
          const dx = tgt.x - e.x;
          if (Math.abs(dx) > 6) e.vx = Math.sign(dx) * e.speed;
          else e.vx *= 0.6;
        }
      } else if (e.airborne) {
        e.vx *= 0.995;
      } else {
        e.vx *= 0.85;
      }

      e.x += e.vx;
      e.y += e.vy;

      if (e.x < WALL_L + 10) { e.x = WALL_L + 10; e.vx = Math.abs(e.vx) * 0.5; }
      if (e.x > WALL_R - 10) { e.x = WALL_R - 10; e.vx = -Math.abs(e.vx) * 0.5; }

      // Ground hit.
      if (e.y >= GROUND_Y - e.r * 0.3) {
        const wasAirborne = e.airborne;
        e.y = GROUND_Y - e.r * 0.3;
        if (wasAirborne && Math.abs(e.vy) > 4) {
          // Ground slam — split types fission, others just stun briefly.
          if (e.type === 'split' && e.splitTier === 0) {
            for (let i = -1; i <= 1; i += 2) {
              state.enemies.push({
                id: ENEMY_SEQ++, type: 'small', x: e.x + i * 20, y: e.y, vx: i * 3, vy: -6,
                airborne: true, grabbedBy: null, stunTimer: 20, dead: false,
                hitFlash: 4, animT: 0, hp: 1, maxHp: 1, r: 18, speed: 1.8, score: 6, mass: 0.8,
                fromSplit: true,
              });
            }
            e.dead = true;
            spawnSparkles(e.x, e.y, '#b66aff', 12);
            continue;
          }
          e.stunTimer = 24;
          spawnSparkles(e.x, e.y, '#6a4f8a', 5);
        }
        e.vy = 0;
        e.airborne = false;
      }

      // Touch damage to players. Grounded shadows can hurt anyone on their
      // own feet; airborne shadows cannot deal contact damage (you *want*
      // to be juggling them). Carried teammates ride along safely.
      for (const p of players) {
        if (p.down || p.invuln > 0 || p.carriedBy) continue;
        if (Math.hypot(p.x - e.x, (p.y - 20) - e.y) < e.r + 22) {
          hurtPlayer(p, e.airborne ? 0 : 1);
          const kx = Math.sign(p.x - e.x) || 1;
          p.vx = kx * 6;
          p.vy = -6;
          if (p.onSwing) dismountSwing(p, false);
        }
      }
    }

    // Projectiles. Knives now enforce the co-op rule: grounded shadows pass
    // through harmlessly, airborne is 3 dmg, Aerialist-held is 5 dmg, and the
    // Heart ignores them unless it is currently stunned by a flung shadow.
    for (const pr of state.projectiles) {
      pr.life--;
      pr.vy += GRAVITY * 0.25;
      pr.x += pr.vx;
      pr.y += pr.vy;
      if (pr.life <= 0 || pr.x < WALL_L - 20 || pr.x > WALL_R + 20 || pr.y > GROUND_Y + 20) {
        pr.dead = true;
        continue;
      }
      for (const e of state.enemies) {
        if (e.dead) continue;
        if (Math.hypot(pr.x - e.x, pr.y - e.y) > e.r + 6) continue;
        if (e.type === 'heart') {
          if (e.stunTimer > 0) {
            dealDamage(e, 3, pr.owner);
            spawnSparkles(pr.x, pr.y, '#ffd98a', 6);
          } else {
            spawnSparkles(pr.x, pr.y, '#5a2540', 4);
            if (Math.random() < 0.25) pushFloat(pr.x, pr.y, 'shielded', '#ff9ab0');
          }
          pr.dead = true;
          break;
        }
        if (!e.airborne) {
          // Knife passes through a grounded shadow — visible spark, no damage.
          // This forces the player to launch shadows via Strongman first.
          spawnSparkles(pr.x, pr.y, '#7d8ea6', 3);
          continue;
        }
        const pinned = !!e.grabbedBy;
        const dmg = pinned ? 5 : 3;
        dealDamage(e, dmg, pr.owner);
        spawnSparkles(pr.x, pr.y, pinned ? '#ffd98a' : '#bfeaff', pinned ? 10 : 5);
        if (pinned) pushFloat(pr.x, pr.y - 16, 'PINNED +' + dmg, '#ffd98a');
        pr.dead = true;
        break;
      }
    }
    state.projectiles = state.projectiles.filter(p => !p.dead);

    // Flung-shadow impacts.
    //   - Against Heart: deal dmg + trigger stun window for knife damage.
    //   - Against other shadows: knock the target around, small chain dmg.
    // `flungUntil` ticks down separately so a mid-air idle shadow can't just
    // coast into the Heart later.
    if (state.heart) {
      const h = state.heart;
      for (const e of state.enemies) {
        if (!state.heart || h.dead) break;
        if (e.dead || e === h || !e.flung || e.flungUntil <= 0 || e.grabbedBy) continue;
        if (Math.hypot(e.x - h.x, e.y - h.y) < h.r + e.r) {
          const base = 8 + Math.floor(state.combo / 3);
          h.stunTimer = 150;  // ~2.5s knife window
          h.armored = false;
          dealDamageRaw(h, base);
          pushFloat(h.x, h.y - 60, `DIRECT HIT +${base}!`, '#ffe080');
          spawnSparkles(h.x, h.y, '#ff5c7a', 18);
          spawnSparkles(h.x, h.y, '#ffd98a', 14);
          state.sparkles.push({ x: h.x, y: h.y, vx: 0, vy: 0, r: 20, life: 40, color: '#ffd98a', ring: true });
          e.dead = true;
          bumpCombo();
          bumpCombo();
        }
      }
    }
    for (const e of state.enemies) {
      if (e.flungUntil > 0) e.flungUntil--;
      if (e.flungUntil <= 0) e.flung = false;
    }

    // Particles & sparkles.
    for (const s of state.sparkles) {
      s.vy += 0.18; s.x += s.vx; s.y += s.vy; s.life--;
      s.vx *= 0.96;
    }
    state.sparkles = state.sparkles.filter(s => s.life > 0);
    for (const f of state.floatTexts) {
      f.y -= 0.9; f.life--;
    }
    state.floatTexts = state.floatTexts.filter(f => f.life > 0);

    // Remove dead enemies.
    state.enemies = state.enemies.filter(e => !e.dead);

    // Combo decay.
    if (state.comboTimer > 0) state.comboTimer--;
    else if (state.combo > 0) { state.combo = 0; refreshCombo(); }
  }

  function stepHeart(h) {
    if (h.dead) return;
    h.pulseT++;
    // Armor is direct: stunned = exposed, otherwise = shielded.
    // Only a flung shadow from the Aerialist can trigger the stun.
    if (h.stunTimer > 0) h.stunTimer--;
    h.armored = h.stunTimer <= 0;

    // Float gently.
    const target = 340 + Math.sin(h.pulseT * 0.03) * 40;
    h.y += (target - h.y) * 0.05;
    h.x += (V_W / 2 - h.x) * 0.02;

    // Periodically summon backup shadows — ammunition for the Aerialist.
    h.summonCd--;
    if (h.summonCd <= 0) {
      h.summonCd = 260;
      for (let i = 0; i < 2; i++) {
        const x = h.x + rand(-80, 80);
        state.enemies.push({
          id: ENEMY_SEQ++, type: 'small', x, y: h.y + 40, vx: rand(-2, 2), vy: 2,
          airborne: true, grabbedBy: null, stunTimer: 10, dead: false,
          hitFlash: 0, animT: 0, hp: 2, maxHp: 2, r: 20, speed: 1.6, score: 8, mass: 1,
        });
      }
      pushFloat(h.x, h.y - 90, 'summon…', '#ff8aa6');
    }

    // Pulse shock — small shockwave that hurts any grounded player.
    h.pulseCd--;
    if (h.pulseCd <= 0) {
      h.pulseCd = 300;
      state.sparkles.push({ x: h.x, y: h.y, vx: 0, vy: 0, r: 20, life: 40, color: '#ff5c7a', ring: true });
      for (const p of players) {
        if (p.down || p.invuln > 0) continue;
        if (p.onGround) {
          hurtPlayer(p, 1);
          p.vy = -10;
        }
      }
      pushFloat(h.x, h.y + 60, 'Shockwave!', '#ff8aa6');
    }

    if (h.hitFlash > 0) h.hitFlash--;
  }

  // ===== Damage / combo ====================================================
  function dealDamageRaw(e, dmg) {
    // Used by flung-shadow Heart impacts — bypasses armor/airborne rules.
    e.hp -= dmg;
    e.hitFlash = 10;
    pushFloat(e.x + rand(-30, 30), e.y - 30, `-${dmg}`, '#ffd98a');
    updateHud();
    if (e.hp <= 0 && e.type === 'heart') heartDestroyed();
  }

  function dealDamage(e, dmg, attacker) {
    if (e.type === 'heart') {
      if (e.armored) {
        spawnSparkles(e.x, e.y + rand(-20, 20), '#5a2540', 8);
        return;
      }
      e.hp -= dmg;
      e.hitFlash = 8;
      pushFloat(e.x + rand(-40, 40), e.y - 30, `-${dmg}`, '#ffd98a');
      updateHud();
      if (e.hp <= 0) heartDestroyed();
      bumpCombo();
      return;
    }
    const aerial = e.airborne;
    let actual = dmg * (aerial ? 2 : 1);
    e.hp -= actual;
    e.hitFlash = 8;
    pushFloat(e.x + rand(-20, 20), e.y - e.r, `-${actual}`, aerial ? '#ffd98a' : '#ffb88a');
    if (aerial) bumpCombo();
    if (e.hp <= 0) {
      killEnemy(e);
    }
  }

  function bumpCombo() {
    state.combo++;
    state.comboTimer = 90; // ~1.5s at 60fps
    if (state.combo > state.comboPeak) state.comboPeak = state.combo;
    refreshCombo();
    // Update heart shield if present.
    if (state.heart && !state.heart.dead) updateHeartHud();
  }

  function killEnemy(e) {
    e.dead = true;
    state.score += e.score || 10;
    spawnSparkles(e.x, e.y, '#ff9ad4', 14);
    spawnSparkles(e.x, e.y, '#c77cff', 10);
    // Drop a last confetti burst as per concept (shadow bursts like petals).
    for (let i = 0; i < 8; i++) {
      state.sparkles.push({
        x: e.x, y: e.y,
        vx: rand(-3, 3), vy: rand(-5, -1),
        r: 2 + Math.random() * 2,
        life: 50 + Math.random() * 30,
        color: ['#ffd98a', '#ff9ad4', '#9ad4ff', '#b8ff9a'][Math.floor(Math.random() * 4)],
      });
    }
    updateHud();
  }

  function heartDestroyed() {
    if (!state.heart) return;
    state.heart.dead = true;
    state.heart = null;
    state.ended = 'win';
    document.getElementById('heart-hud').classList.remove('on');
    setTimeout(showBanner, 400);
  }

  function hurtPlayer(p, dmg) {
    if (dmg <= 0) return;
    p.hp -= dmg;
    p.invuln = 36;
    // Drop whatever they were carrying — teammate or shadow.
    if (p.grabbed) {
      const c = p.grabbed;
      if (c.role) {
        c.carriedBy = null;
        c.vx = 0; c.vy = -3;
      } else {
        c.grabbedBy = null;
        c.airborne = true;
      }
      p.grabbed = null;
    }
    // If they were being carried, the carrier drops them too.
    if (p.carriedBy) {
      p.carriedBy.grabbed = null;
      p.carriedBy = null;
      p.vy = -2;
    }
    if (p.hp <= 0) {
      p.hp = 0;
      p.down = true;
      pushFloat(p.x, p.y - 50, 'DOWN', '#ff6a6a');
    }
    renderRoster();
    // Loss check.
    if (players.every(pl => pl.down)) {
      state.ended = 'lose';
      setTimeout(showBanner, 400);
    } else if (p === activePlayer() && p.down) {
      // Auto-switch to next alive.
      for (let i = 1; i < 3; i++) {
        const idx = (state.activeIdx + i) % 3;
        if (!players[idx].down) { setActive(idx); break; }
      }
    }
  }

  // ===== Helpers ===========================================================
  function nearestAlivePlayer(src) {
    let best = null, bestD = 1e9;
    for (const p of players) {
      if (p.down) continue;
      const d = Math.hypot(p.x - src.x, p.y - src.y);
      if (d < bestD) { best = p; bestD = d; }
    }
    return best;
  }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }
  function pushFloat(x, y, txt, color) {
    state.floatTexts.push({ x, y, txt, color: color || '#fff', life: 52 });
  }
  function spawnSparkles(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      state.sparkles.push({
        x, y,
        vx: rand(-3.2, 3.2),
        vy: rand(-5, -0.5),
        r: 1.5 + Math.random() * 2,
        life: 30 + Math.random() * 24,
        color,
      });
    }
  }

  // ===== Spawn tick / wave progression =====================================
  function tickWaves() {
    if (state.ended) return;
    if (state.wave > WAVES.length) return; // Heart phase
    if (state.spawnQueue.length > 0) {
      state.spawnTimer--;
      if (state.spawnTimer <= 0) {
        spawnEnemy(state.spawnQueue.shift());
        state.spawnTimer = 45 + Math.random() * 45;
      }
    } else if (state.enemies.filter(e => e.type !== 'heart').length === 0) {
      state.waveClearDelay++;
      if (state.waveClearDelay > 90) {
        pushFloat(V_W / 2, 250, `Wave ${state.wave} Clear!`, '#ffe080');
        startWave(state.wave + 1);
      }
    }
  }

  // ===== Rendering =========================================================
  function render() {
    const W = canvas.width, H = canvas.height;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // Fit virtual stage.
    ctx.setTransform(view.scale, 0, 0, view.scale, view.offX, view.offY);

    drawBackdrop();
    drawStage();
    drawSwings();
    drawTrampolines();

    // Sparkles behind sprites.
    drawSparkles(false);

    // Enemies (heart first as backdrop, others after).
    if (state.heart && !state.heart.dead) drawHeart(state.heart);
    for (const e of state.enemies) if (e.type !== 'heart') drawEnemy(e);

    // Co-op interaction telegraphs (draw under characters).
    drawCoopIndicators();

    // Players.
    for (const p of players) drawPlayer(p);

    // Projectiles.
    for (const pr of state.projectiles) drawKnife(pr);

    // Top sparkles / float texts.
    drawSparkles(true);
    drawFloatTexts();

    ctx.restore();
  }

  function drawBackdrop() {
    // Purple-night gradient.
    const g = ctx.createLinearGradient(0, 0, 0, V_H);
    g.addColorStop(0, '#1a0a2a');
    g.addColorStop(0.55, '#12081e');
    g.addColorStop(1, '#060410');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, V_W, V_H);

    // Moon.
    ctx.save();
    ctx.globalAlpha = 0.6;
    const mx = 1280, my = 180;
    const mg = ctx.createRadialGradient(mx, my, 0, mx, my, 200);
    mg.addColorStop(0, 'rgba(255, 240, 220, 0.55)');
    mg.addColorStop(0.4, 'rgba(255, 220, 200, 0.15)');
    mg.addColorStop(1, 'rgba(255, 220, 200, 0)');
    ctx.fillStyle = mg;
    ctx.fillRect(mx - 220, my - 220, 440, 440);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffe7c7';
    ctx.beginPath(); ctx.arc(mx, my, 52, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // Tent top — scalloped band.
    ctx.save();
    ctx.fillStyle = '#2a1840';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(V_W, 0);
    ctx.lineTo(V_W, CEIL_Y);
    for (let x = V_W - 40; x > 40; x -= 80) {
      ctx.quadraticCurveTo(x - 20, CEIL_Y + 34, x - 40, CEIL_Y);
    }
    ctx.lineTo(0, CEIL_Y);
    ctx.closePath();
    ctx.fill();
    // Gold trim.
    ctx.strokeStyle = 'rgba(255, 200, 120, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = V_W - 40; x > 40; x -= 80) {
      ctx.moveTo(x, CEIL_Y);
      ctx.quadraticCurveTo(x - 20, CEIL_Y + 34, x - 40, CEIL_Y);
    }
    ctx.stroke();

    // Stripes on tent — vertical.
    ctx.globalAlpha = 0.18;
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#ffd98a' : '#8a4aff';
      ctx.fillRect((i * V_W) / 12, 0, V_W / 12 + 2, 22);
    }
    ctx.restore();

    // Rails (where swings hang from).
    ctx.strokeStyle = 'rgba(255, 200, 120, 0.25)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(300, 140); ctx.lineTo(1300, 140); ctx.stroke();
  }

  function drawStage() {
    // Stage floor — circular platform red/white stripes in perspective.
    const cx = V_W / 2;
    ctx.save();
    // Side walls / audience seating hint.
    ctx.fillStyle = '#110820';
    ctx.fillRect(0, GROUND_Y + 20, V_W, V_H - GROUND_Y - 20);

    // Floor (ellipse).
    ctx.translate(cx, GROUND_Y + 40);
    const floorG = ctx.createRadialGradient(0, -20, 40, 0, 40, 900);
    floorG.addColorStop(0, 'rgba(60, 30, 90, 0.85)');
    floorG.addColorStop(1, 'rgba(10, 4, 20, 1)');
    ctx.fillStyle = floorG;
    ctx.beginPath(); ctx.ellipse(0, 40, V_W * 0.6, 110, 0, 0, Math.PI * 2); ctx.fill();

    // Red/white stripe ring around floor edge.
    ctx.rotate(0);
    ctx.beginPath(); ctx.ellipse(0, 30, V_W * 0.6, 100, 0, 0, Math.PI * 2); ctx.clip();
    for (let i = 0; i < 32; i++) {
      const a0 = (i * Math.PI * 2) / 32;
      const a1 = ((i + 1) * Math.PI * 2) / 32;
      ctx.beginPath();
      ctx.moveTo(0, 30);
      ctx.ellipse(0, 30, V_W * 0.6, 100, 0, a0, a1);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? '#c7203b' : '#f4e7cf';
      ctx.globalAlpha = 0.35;
      ctx.fill();
    }
    ctx.restore();

    // Ground line under characters.
    ctx.strokeStyle = 'rgba(255, 220, 180, 0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(WALL_L, GROUND_Y + 4);
    ctx.lineTo(WALL_R, GROUND_Y + 4);
    ctx.stroke();

    // Spotlights — two soft cones from top.
    const t = state.t * 0.01;
    for (let i = 0; i < 2; i++) {
      const sx = 480 + i * 640;
      const aim = cx + Math.sin(t + i) * 150;
      const gg = ctx.createLinearGradient(sx, 90, aim, GROUND_Y);
      gg.addColorStop(0, 'rgba(255, 240, 200, 0.12)');
      gg.addColorStop(1, 'rgba(255, 240, 200, 0)');
      ctx.save();
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.moveTo(sx - 30, 90);
      ctx.lineTo(sx + 30, 90);
      ctx.lineTo(aim + 220, GROUND_Y);
      ctx.lineTo(aim - 220, GROUND_Y);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  function drawSwings() {
    for (const s of SWINGS) {
      const sx = s.anchor.x + Math.sin(s.angle) * s.length;
      const sy = s.anchor.y + Math.cos(s.angle) * s.length;
      // Rope.
      ctx.strokeStyle = 'rgba(240, 200, 140, 0.65)';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(s.anchor.x - 10, s.anchor.y);
      ctx.lineTo(sx - 10, sy);
      ctx.moveTo(s.anchor.x + 10, s.anchor.y);
      ctx.lineTo(sx + 10, sy);
      ctx.stroke();
      // Seat bar.
      ctx.strokeStyle = '#e0b070';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(sx - 22, sy); ctx.lineTo(sx + 22, sy); ctx.stroke();
      // Anchor boss.
      ctx.fillStyle = '#ffd98a';
      ctx.beginPath(); ctx.arc(s.anchor.x, s.anchor.y, 5, 0, Math.PI * 2); ctx.fill();
    }
  }

  function drawTrampolines() {
    for (const t of TRAMPOLINES) {
      // Frame.
      ctx.fillStyle = '#23122a';
      ctx.fillRect(t.x - t.w / 2, t.y, t.w, t.h);
      // Springs (top line).
      const grad = ctx.createLinearGradient(0, t.y - 4, 0, t.y + 4);
      grad.addColorStop(0, '#4affd0');
      grad.addColorStop(1, '#2a9b80');
      ctx.fillStyle = grad;
      ctx.fillRect(t.x - t.w / 2, t.y - 4, t.w, 6);
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.beginPath();
      ctx.moveTo(t.x - t.w / 2, t.y - 1);
      ctx.lineTo(t.x + t.w / 2, t.y - 1);
      ctx.stroke();
      // Legs.
      ctx.fillStyle = '#2a1840';
      ctx.fillRect(t.x - t.w / 2, t.y + t.h, 8, 30);
      ctx.fillRect(t.x + t.w / 2 - 8, t.y + t.h, 8, 30);
    }
  }

  function drawCoopIndicators() {
    const a = activePlayer();
    // TOSS prompt — Strongman near a grounded teammate.
    if (!a.down && a.role === 'strongman' && a.onGround) {
      const mate = nearestTeammate(a, 72, { onGroundOnly: true });
      if (mate) {
        const t = state.t * 0.12;
        ctx.save();
        ctx.globalAlpha = 0.8 + 0.2 * Math.sin(t);
        ctx.strokeStyle = '#ffd28a';
        ctx.fillStyle = '#ffd28a';
        ctx.lineWidth = 3;
        const sx = a.x + a.facing * 20;
        const ex = mate.x - a.facing * 20;
        const my = Math.min(a.y, mate.y) - 60 - Math.sin(t) * 4;
        // Curved link.
        ctx.beginPath();
        ctx.moveTo(sx, a.y - 40);
        ctx.quadraticCurveTo((sx + ex) / 2, my, ex, mate.y - 40);
        ctx.stroke();
        // Label.
        ctx.font = 'bold 12px -apple-system, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillRect((a.x + mate.x) / 2 - 32, my - 16, 64, 18);
        ctx.fillStyle = '#ffd28a';
        ctx.fillText('TOSS [J]', (a.x + mate.x) / 2, my - 3);
        ctx.restore();
      }
    }
    // Carry rope — Aerialist holding a teammate.
    for (const p of players) {
      if (p.role === 'aerialist' && p.grabbed && p.grabbed.role) {
        const c = p.grabbed;
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 220, 160, 0.7)';
        ctx.lineWidth = 2.4;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 30);
        ctx.lineTo(c.x, c.y - 10);
        ctx.stroke();
        ctx.restore();
      }
    }
    // Pinned aura — held shadow telegraphs Thrower's bonus.
    for (const p of players) {
      if (p.role === 'aerialist' && p.grabbed && !p.grabbed.role) {
        const c = p.grabbed;
        const t = state.t * 0.18;
        ctx.save();
        ctx.globalAlpha = 0.55 + 0.25 * Math.sin(t);
        ctx.strokeStyle = '#ffd98a';
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 4]);
        ctx.beginPath();
        ctx.arc(c.x, c.y, (c.r || 22) + 8 + Math.sin(t) * 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
    // Flung shadow trail.
    for (const e of state.enemies) {
      if (!e.flung || e.flungUntil <= 0) continue;
      ctx.save();
      ctx.globalAlpha = e.flungUntil / 70;
      ctx.strokeStyle = '#ffd98a';
      ctx.lineWidth = 3;
      const tail = 40;
      const nx = -e.vx, ny = -e.vy;
      const len = Math.hypot(nx, ny) || 1;
      ctx.beginPath();
      ctx.moveTo(e.x, e.y);
      ctx.lineTo(e.x + (nx / len) * tail, e.y + (ny / len) * tail);
      ctx.stroke();
      ctx.restore();
    }
    // Tossed teammate trail.
    for (const p of players) {
      if (p.tossedT <= 0 || p.down) continue;
      ctx.save();
      ctx.globalAlpha = p.tossedT / 36;
      ctx.fillStyle = ROLES[p.role].light;
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.arc(p.x - p.vx * i * 0.6, p.y - p.vy * i * 0.6 + 18, 4 - i * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawPlayer(p) {
    const role = ROLES[p.role];
    const flash = p.invuln > 0 && (p.invuln % 6 < 3);
    ctx.save();
    ctx.globalAlpha = p.down ? 0.35 : (flash ? 0.35 : 1);
    // Shadow on ground.
    if (p.onGround) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(p.x, GROUND_Y + 6, 22, 5, 0, 0, Math.PI * 2); ctx.fill();
    }
    const baseY = p.y - 28;
    // Body.
    ctx.fillStyle = role.color;
    ctx.strokeStyle = '#0c0618';
    ctx.lineWidth = 2;
    // Torso.
    ctx.beginPath();
    ctx.ellipse(p.x, baseY, 14, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Head.
    ctx.beginPath();
    ctx.arc(p.x, baseY - 24, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Costume detail per role.
    ctx.fillStyle = role.light;
    if (p.role === 'aerialist') {
      // Ribbon from back.
      const ribbonT = p.animT * 0.2;
      ctx.strokeStyle = role.light;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(p.x - p.facing * 6, baseY - 4);
      for (let i = 1; i <= 8; i++) {
        ctx.lineTo(p.x - p.facing * (6 + i * 5) + Math.sin(ribbonT + i * 0.6) * 4,
                   baseY - 4 + i * 3 + Math.cos(ribbonT + i * 0.6) * 3);
      }
      ctx.stroke();
      // Cap.
      ctx.fillStyle = role.light;
      ctx.beginPath();
      ctx.arc(p.x, baseY - 32, 6, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.role === 'thrower') {
      // Sash.
      ctx.strokeStyle = role.light;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(p.x - 12, baseY - 8);
      ctx.lineTo(p.x + 12, baseY + 18);
      ctx.stroke();
      // Knife hint in hand.
      if (p.attackAnimT > 0) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(p.x + p.facing * 12, baseY - 6);
        ctx.lineTo(p.x + p.facing * 28, baseY - 10);
        ctx.stroke();
      }
    } else if (p.role === 'strongman') {
      // Belt.
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(p.x - 14, baseY + 4, 28, 6);
      // Mustache / mask.
      ctx.fillStyle = '#1a0a0a';
      ctx.fillRect(p.x - 8, baseY - 24, 16, 3);
      // Attack swing arc.
      if (p.attackAnimT > 0) {
        ctx.strokeStyle = 'rgba(255, 220, 140, 0.75)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(p.x + p.facing * 10, baseY - 4, 40,
          p.facing > 0 ? -Math.PI * 0.6 : Math.PI * 1.6,
          p.facing > 0 ? Math.PI * 0.2 : Math.PI * 2.2);
        ctx.stroke();
      }
    }
    // Face dot.
    ctx.fillStyle = '#1a0a18';
    ctx.fillRect(p.x + p.facing * 4 - 1, baseY - 26, 2, 2);

    // Active indicator: pulsing ring under feet for the slot THIS peer controls.
    const idx = players.indexOf(p);
    const isLocal   = idx === net.localActive;
    const isPartner = net.role !== 'local' && idx === net.partnerActive && idx !== net.localActive;
    if ((isLocal || isPartner) && !p.down) {
      const t = state.t * 0.08;
      ctx.globalAlpha = 0.6 + 0.3 * Math.sin(t);
      ctx.strokeStyle = isLocal ? '#ffd98a' : '#8affd0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(p.x, GROUND_Y + 6, 26 + Math.sin(t) * 3, 7, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      // Floating "YOU" / "PARTNER" badge above the head.
      if (net.role !== 'local') {
        const label = isLocal ? 'YOU' : 'PARTNER';
        const color = isLocal ? '#ffd98a' : '#8affd0';
        const ly = baseY - 48;
        ctx.font = 'bold 11px -apple-system, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(0,0,0,0.7)';
        ctx.strokeText(label, p.x, ly);
        ctx.fillStyle = color;
        ctx.fillText(label, p.x, ly);
      }
    }
    ctx.restore();
  }

  function drawEnemy(e) {
    ctx.save();
    const wobble = Math.sin(e.animT * 0.18) * 2;
    // Ground shadow.
    if (!e.airborne) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(e.x, GROUND_Y + 6, e.r * 0.7, 4, 0, 0, Math.PI * 2); ctx.fill();
    }
    // Body.
    ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : (e.type === 'split' ? '#2a1040' : '#150820');
    ctx.strokeStyle = 'rgba(160, 120, 220, 0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    // Goopy shape.
    const r = e.r;
    const pts = 10;
    for (let i = 0; i < pts; i++) {
      const a = (i / pts) * Math.PI * 2;
      const rr = r + Math.sin(e.animT * 0.12 + i) * 3 + (i % 2 === 0 ? 2 : -2);
      const x = e.x + Math.cos(a) * rr;
      const y = e.y + Math.sin(a) * rr + wobble;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Eyes.
    ctx.fillStyle = e.hitFlash > 0 ? '#fff' : '#ff5a88';
    ctx.beginPath(); ctx.arc(e.x - r * 0.3, e.y - r * 0.1 + wobble, r * 0.12, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(e.x + r * 0.3, e.y - r * 0.1 + wobble, r * 0.12, 0, Math.PI * 2); ctx.fill();
    // HP bar if hit.
    if (e.hp < e.maxHp) {
      const w = r * 1.4;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(e.x - w / 2, e.y - r - 12, w, 4);
      ctx.fillStyle = '#ff6a88';
      ctx.fillRect(e.x - w / 2, e.y - r - 12, w * (e.hp / e.maxHp), 4);
    }
    // Airborne halo — when hit in-air, extra glow.
    if (e.airborne) {
      ctx.globalAlpha = 0.4;
      ctx.strokeStyle = '#ffd98a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r + 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function drawHeart(h) {
    ctx.save();
    const pulse = 1 + Math.sin(h.pulseT * 0.06) * 0.05;
    // Shield if armored.
    if (h.armored) {
      const t = h.pulseT * 0.03;
      ctx.globalAlpha = 0.55;
      ctx.strokeStyle = '#ff9ac0';
      ctx.lineWidth = 3;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.r + 30 + i * 14 + Math.sin(t + i) * 5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // Body — jagged heart-shaped blob.
    ctx.fillStyle = h.hitFlash > 0 ? '#fff' : '#3a0820';
    ctx.strokeStyle = '#ff5c7a';
    ctx.lineWidth = 3;
    ctx.beginPath();
    const pts = 14;
    for (let i = 0; i < pts; i++) {
      const a = (i / pts) * Math.PI * 2;
      const wob = Math.sin(h.pulseT * 0.08 + i) * 8 + (i % 2 === 0 ? 6 : -6);
      const rr = (h.r + wob) * pulse;
      const x = h.x + Math.cos(a) * rr;
      const y = h.y + Math.sin(a) * rr * 0.95;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Core.
    const cg = ctx.createRadialGradient(h.x, h.y, 5, h.x, h.y, h.r * 0.7);
    cg.addColorStop(0, '#ffd0dc');
    cg.addColorStop(0.5, '#e04868');
    cg.addColorStop(1, 'rgba(60, 10, 30, 0)');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(h.x, h.y, h.r * 0.7, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawKnife(pr) {
    const ang = Math.atan2(pr.vy, pr.vx);
    ctx.save();
    ctx.translate(pr.x, pr.y);
    ctx.rotate(ang);
    ctx.fillStyle = '#eaf4ff';
    ctx.strokeStyle = '#0a0618';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-10, 0);
    ctx.lineTo(10, 0);
    ctx.lineTo(16, 2);
    ctx.lineTo(10, 4);
    ctx.lineTo(-10, 4);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#8ed7ff';
    ctx.fillRect(-10, 0, 4, 4);
    ctx.restore();
  }

  function drawSparkles(top) {
    for (const s of state.sparkles) {
      if (!!s.top !== top) continue;
      if (s.ring) {
        const k = 1 - s.life / 40;
        ctx.save();
        ctx.globalAlpha = s.life / 40;
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r + k * 220, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        continue;
      }
      ctx.save();
      ctx.globalAlpha = Math.min(1, s.life / 30);
      ctx.fillStyle = s.color;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  function drawFloatTexts() {
    for (const f of state.floatTexts) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, f.life / 30);
      ctx.fillStyle = f.color;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 3;
      ctx.font = 'bold 20px -apple-system, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeText(f.txt, f.x, f.y);
      ctx.fillText(f.txt, f.x, f.y);
      ctx.restore();
    }
  }

  // ===== HUD ===============================================================
  function renderRoster() {
    const el = document.getElementById('roster');
    const html = ['<div class="head">CAST</div>'];
    players.forEach((p, i) => {
      const role = ROLES[p.role];
      const cls = (i === net.localActive ? 'r active' : 'r') + (p.down ? ' down' : '');
      let owner = '';
      if (net.role !== 'local') {
        if (i === net.localActive) owner = ` <span class="owner you">YOU</span>`;
        else if (i === net.partnerActive) owner = ` <span class="owner partner">PARTNER</span>`;
      }
      html.push(
        `<div class="${cls}">` +
          `<div class="swatch" style="background:${role.color};color:${role.color}"></div>` +
          `<div class="nm" style="color:${role.light}">${role.label}</div>` +
          owner +
          `<span class="key">${role.key}</span>` +
          `<span class="hp">${p.hp}/${p.maxHp}</span>` +
        `</div>`
      );
    });
    el.innerHTML = html.join('');
  }

  function updateHud() {
    document.getElementById('hud-wave').textContent =
      state.wave > WAVES.length ? 'Final: Shadow Heart' : `Wave ${state.wave} / ${WAVES.length}`;
    const remaining = state.enemies.filter(e => e.type !== 'heart').length + state.spawnQueue.length;
    document.getElementById('hud-enemies').textContent = `Shadows: ${remaining}`;
    document.getElementById('hud-score').textContent = `Score: ${state.score}  (peak combo ${state.comboPeak})`;
    updateHeartHud();
  }

  function updateHeartHud() {
    if (!state.heart) return;
    document.getElementById('heart-fill').style.width = `${(state.heart.hp / state.heart.maxHp) * 100}%`;
    const armor = document.getElementById('heart-armor');
    if (state.heart.armored) {
      armor.textContent = 'shielded — fling a shadow into it';
      armor.style.color = '#ff9ab0';
    } else {
      armor.textContent = `EXPOSED ${(state.heart.stunTimer / 60).toFixed(1)}s — knives now!`;
      armor.style.color = '#9affc4';
    }
  }

  function refreshCombo() {
    const el = document.getElementById('combo');
    const num = document.getElementById('combo-num');
    const fill = document.getElementById('combo-timer');
    num.textContent = state.combo;
    if (state.combo === 0) {
      el.style.opacity = 0;
      return;
    }
    el.style.opacity = 1;
    const big = state.combo >= COMBO_MILESTONE;
    num.style.color = big ? '#9affc4' : '#fff';
    num.style.textShadow = big
      ? '0 0 28px rgba(120, 255, 170, 0.9), 0 2px 0 rgba(0,0,0,0.7)'
      : '0 0 24px rgba(255, 170, 60, 0.9), 0 2px 0 rgba(0,0,0,0.7)';
    fill.style.width = `${Math.max(0, state.comboTimer / 90) * 100}%`;
    updateHeartHud();
  }

  function showBanner() {
    const b = document.getElementById('banner');
    b.classList.remove('hidden');
    if (state.ended === 'win') {
      b.className = 'win';
      b.innerHTML =
        `THE NIGHT IS OURS` +
        `<span class="sub">Heart shattered · Score ${state.score} · Peak combo ${state.comboPeak}</span>` +
        `<span class="btn" id="again">Again (R)</span>`;
    } else {
      b.className = 'lose';
      b.innerHTML =
        `CURTAIN FALLS` +
        `<span class="sub">The shadows took the stage.</span>` +
        `<span class="btn" id="again">Retry (R)</span>`;
    }
    document.getElementById('again').onclick = resetRun;
  }

  function resetRun() {
    if (net.role === 'guest') return;  // Only host authoritative can reset.
    // Reset state in place.
    state.run++;
    state.wave = 0;
    state.waveClearDelay = 0;
    state.spawnQueue = [];
    state.spawnTimer = 0;
    state.enemies = [];
    state.projectiles = [];
    state.sparkles = [];
    state.floatTexts = [];
    state.combo = 0;
    state.comboTimer = 0;
    state.comboPeak = 0;
    state.score = 0;
    state.activeIdx = 0;
    state.heart = null;
    state.ended = null;
    players[0].role = 'aerialist'; players[1].role = 'thrower'; players[2].role = 'strongman';
    for (const p of players) {
      p.hp = p.maxHp; p.down = false; p.invuln = 0;
      p.vx = 0; p.vy = 0; p.grabbed = null; p.onSwing = null;
      p.carriedBy = null; p.tossedT = 0; p.attackAnimT = 0;
      p.onGround = true; p.attackCd = 0; p.state = 'idle';
    }
    players[0].x = 360; players[1].x = 800; players[2].x = 1240;
    for (const p of players) p.y = GROUND_Y;
    for (const s of SWINGS) { s.rider = null; s.angle = 0.1; s.angularVel = 0; }
    document.getElementById('banner').classList.add('hidden');
    document.getElementById('heart-hud').classList.remove('on');
    document.getElementById('hud-req').classList.add('hidden');
    refreshCombo();
    renderRoster();
    startWave(1);
  }

  // ===== Main loop =========================================================
  function loop() {
    state.t++;
    if (net.role === 'guest') {
      // Apply the most recent snapshot from host (if any), send our input.
      if (net.lastSnapshotRecv) {
        applySnapshot(net.lastSnapshotRecv);
        net.lastSnapshotRecv = null;
      }
      // Advance client-side sparkles so visual FX don't freeze between snaps.
      tickClientFX();
      netSendInputIfChanged();
    } else {
      if (!state.ended && !state.testMode) tickWaves();
      if (!state.ended) stepPhysics();
      if (net.role === 'host' && state.t - net.lastSnapshotSent >= 2) {
        netSend({ type: 'state', s: buildSnapshot() });
        net.lastSnapshotSent = state.t;
      }
    }
    render();
    refreshCombo();
    updateHud();
    requestAnimationFrame(loop);
  }

  // Lightweight client-side FX step so guest's sparkles/float-texts don't look frozen.
  function tickClientFX() {
    for (const s of state.sparkles) {
      s.vy += 0.18; s.x += s.vx; s.y += s.vy; s.life--;
      s.vx *= 0.96;
    }
    state.sparkles = state.sparkles.filter(s => s.life > 0);
    for (const f of state.floatTexts) { f.y -= 0.9; f.life--; }
    state.floatTexts = state.floatTexts.filter(f => f.life > 0);
  }

  // ===== Networking: snapshots, apply, WebRTC setup ========================

  function buildSnapshot() {
    const idxOf = (p) => p ? players.indexOf(p) : -1;
    return {
      t: state.t,
      wave: state.wave, score: state.score,
      combo: state.combo, comboTimer: state.comboTimer, comboPeak: state.comboPeak,
      ended: state.ended, testMode: state.testMode,
      activeIdx: state.activeIdx,
      remoteActive: net.remoteActive,
      players: players.map(p => ({
        role: p.role, x: p.x, y: p.y, vx: p.vx, vy: p.vy, facing: p.facing,
        onGround: p.onGround,
        onSwingIdx: p.onSwing ? SWINGS.indexOf(p.onSwing) : -1,
        grabbedRef: p.grabbed
          ? (p.grabbed.role
              ? { kind: 'p', idx: idxOf(p.grabbed) }
              : { kind: 'e', id: p.grabbed.id })
          : null,
        carriedByIdx: idxOf(p.carriedBy),
        hp: p.hp, maxHp: p.maxHp, down: p.down, invuln: p.invuln,
        attackAnimT: p.attackAnimT, tossedT: p.tossedT, state: p.state,
      })),
      swings: SWINGS.map(s => ({
        angle: s.angle, angularVel: s.angularVel, riderIdx: idxOf(s.rider),
      })),
      enemies: state.enemies.filter(e => e.type !== 'heart').map(e => ({
        id: e.id, type: e.type, x: e.x, y: e.y, vx: e.vx, vy: e.vy,
        hp: e.hp, maxHp: e.maxHp, r: e.r,
        airborne: e.airborne, hitFlash: e.hitFlash, animT: e.animT,
        grabbedByIdx: idxOf(e.grabbedBy),
        flung: !!e.flung, flungUntil: e.flungUntil || 0,
        splitTier: e.splitTier || 0, stunTimer: e.stunTimer || 0,
      })),
      heart: state.heart ? {
        id: state.heart.id, x: state.heart.x, y: state.heart.y,
        hp: state.heart.hp, maxHp: state.heart.maxHp, r: state.heart.r,
        armored: state.heart.armored, stunTimer: state.heart.stunTimer,
        pulseT: state.heart.pulseT, hitFlash: state.heart.hitFlash,
      } : null,
      projectiles: state.projectiles.map(p => ({ x: p.x, y: p.y, vx: p.vx, vy: p.vy })),
      sparkles: state.sparkles.map(s => ({ x: s.x, y: s.y, vx: s.vx, vy: s.vy, r: s.r, life: s.life, color: s.color, ring: !!s.ring })),
      floatTexts: state.floatTexts.map(f => ({ x: f.x, y: f.y, txt: f.txt, color: f.color, life: f.life })),
    };
  }

  function applySnapshot(snap) {
    state.t = snap.t;
    state.wave = snap.wave; state.score = snap.score;
    state.combo = snap.combo; state.comboTimer = snap.comboTimer; state.comboPeak = snap.comboPeak;
    state.ended = snap.ended; state.testMode = snap.testMode;

    // Enemies first — rebuild array; grabbedBy resolved after players exist.
    state.enemies = snap.enemies.map(e => ({
      id: e.id, type: e.type, x: e.x, y: e.y, vx: e.vx, vy: e.vy,
      hp: e.hp, maxHp: e.maxHp, r: e.r,
      airborne: e.airborne, hitFlash: e.hitFlash, animT: e.animT,
      grabbedBy: null, flung: e.flung, flungUntil: e.flungUntil,
      splitTier: e.splitTier, stunTimer: e.stunTimer, dead: false,
    }));

    // Players — overwrite transient fields, rebuild refs.
    for (let i = 0; i < 3; i++) {
      const s = snap.players[i], p = players[i];
      p.role = s.role; p.x = s.x; p.y = s.y; p.vx = s.vx; p.vy = s.vy;
      p.facing = s.facing; p.onGround = s.onGround;
      p.onSwing = s.onSwingIdx >= 0 ? SWINGS[s.onSwingIdx] : null;
      p.carriedBy = s.carriedByIdx >= 0 ? players[s.carriedByIdx] : null;
      p.hp = s.hp; p.maxHp = s.maxHp; p.down = s.down; p.invuln = s.invuln;
      p.attackAnimT = s.attackAnimT; p.tossedT = s.tossedT; p.state = s.state;
      if (s.grabbedRef) {
        if (s.grabbedRef.kind === 'p') p.grabbed = players[s.grabbedRef.idx];
        else p.grabbed = state.enemies.find(en => en.id === s.grabbedRef.id) || null;
      } else p.grabbed = null;
    }
    // Resolve enemy.grabbedBy.
    for (let i = 0; i < state.enemies.length; i++) {
      const src = snap.enemies[i];
      state.enemies[i].grabbedBy = src.grabbedByIdx >= 0 ? players[src.grabbedByIdx] : null;
    }
    // Swings.
    for (let i = 0; i < SWINGS.length; i++) {
      const ss = snap.swings[i];
      SWINGS[i].angle = ss.angle; SWINGS[i].angularVel = ss.angularVel;
      SWINGS[i].rider = ss.riderIdx >= 0 ? players[ss.riderIdx] : null;
    }
    // Heart.
    if (snap.heart) {
      if (!state.heart) state.heart = { type: 'heart' };
      Object.assign(state.heart, snap.heart, { type: 'heart' });
      if (!state.enemies.includes(state.heart)) state.enemies.push(state.heart);
      document.getElementById('heart-hud').classList.add('on');
      document.getElementById('hud-req').classList.remove('hidden');
    } else {
      state.heart = null;
      document.getElementById('heart-hud').classList.remove('on');
    }
    // Projectiles (visual only on guest).
    state.projectiles = snap.projectiles.map(p => ({ x: p.x, y: p.y, vx: p.vx, vy: p.vy, life: 60 }));
    // Sparkles / floats — append new ones whose life exceeds local? Simple: replace.
    state.sparkles = snap.sparkles.map(s => ({ ...s }));
    state.floatTexts = snap.floatTexts.map(f => ({ ...f }));

    // Partner cursor — guest learns where host is driving via snap.activeIdx.
    if (net.role === 'guest' && typeof snap.activeIdx === 'number') {
      net.partnerActive = snap.activeIdx;
    }
    document.getElementById('test-badge').classList.toggle('on', !!state.testMode);
    if (state.ended) showBannerIfNeeded();
    else document.getElementById('banner').classList.add('hidden');
    renderRoster();
  }

  function showBannerIfNeeded() {
    const b = document.getElementById('banner');
    if (b.classList.contains('hidden')) showBanner();
  }

  function netSend(msg) {
    if (net.dc && net.dc.readyState === 'open') {
      try { net.dc.send(JSON.stringify(msg)); } catch (e) { /* channel closed */ }
    }
  }

  let lastSentInput = { left: false, right: false, active: -1 };
  function netSendInputIfChanged() {
    const inp = { left: !!(keys['a'] || keys['arrowleft']), right: !!(keys['d'] || keys['arrowright']) };
    const act = net.localActive;
    if (inp.left !== lastSentInput.left || inp.right !== lastSentInput.right || act !== lastSentInput.active) {
      netSend({ type: 'input', active: act, inp });
      lastSentInput = { ...inp, active: act };
    }
  }

  function handleNetMessage(msg) {
    if (msg.type === 'hello' && net.role === 'host') {
      // Guest announced; confirm their assigned slot + send first snapshot.
      const guestSlot = GUEST_SLOT;
      net.remoteActive = guestSlot;
      net.partnerActive = guestSlot;
      netSend({ type: 'welcome', yourSlot: guestSlot, hostSlot: HOST_SLOT });
      netSend({ type: 'state', s: buildSnapshot() });
      setMpStatus('Peer joined — you are Aerialist, they are Thrower');
    } else if (msg.type === 'welcome' && net.role === 'guest') {
      // Guest learns its assigned slot and the host's slot.
      const mySlot = typeof msg.yourSlot === 'number' ? msg.yourSlot : GUEST_SLOT;
      const hostSlot = typeof msg.hostSlot === 'number' ? msg.hostSlot : HOST_SLOT;
      net.localActive = mySlot;
      state.activeIdx = mySlot;
      net.partnerActive = hostSlot;
      // Echo our active back so host's remoteActive is definitely correct.
      netSend({ type: 'active', active: mySlot });
      renderRoster();
      setMpStatus('Connected — you are ' + ROLES[players[mySlot].role].label);
    } else if (msg.type === 'input' && net.role === 'host') {
      net.remoteActive = msg.active;
      net.partnerActive = msg.active;
      net.remoteInput = msg.inp;
    } else if (msg.type === 'active' && net.role === 'host') {
      net.remoteActive = msg.active;
      net.partnerActive = msg.active;
      net.remoteInput = { left: false, right: false };
    } else if (msg.type === 'event' && net.role === 'host') {
      const p = players[msg.active];
      if (!p) return;
      if (msg.action === 'action') doAction(p);
      else if (msg.action === 'jump') doJump(p);
    } else if (msg.type === 'state' && net.role === 'guest') {
      net.lastSnapshotRecv = msg.s;
    }
  }

  // ----- WebRTC wiring -----
  const ICE = { iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ]};

  function setupDataChannel(dc) {
    dc.binaryType = 'arraybuffer';
    dc.onopen = () => {
      net.connected = true;
      if (net.role === 'guest') {
        netSend({ type: 'hello', active: GUEST_SLOT });
        setMpStatus('Channel open — handshaking…');
      } else {
        setMpStatus('Channel open — waiting for guest hello');
      }
      document.getElementById('mp-host-ui').classList.add('hidden');
      document.getElementById('mp-join-ui').classList.add('hidden');
      document.getElementById('mp-panel').classList.add('connected');
    };
    dc.onmessage = (e) => {
      try { handleNetMessage(JSON.parse(e.data)); } catch (err) { console.warn('bad msg', err); }
    };
    dc.onclose = () => {
      net.connected = false;
      setMpStatus('Disconnected');
    };
  }

  async function hostStart() {
    try {
      net.role = 'host';
      net.localActive = HOST_SLOT;
      net.remoteActive = GUEST_SLOT;
      net.partnerActive = GUEST_SLOT;
      net.remoteInput = { left: false, right: false };
      state.activeIdx = HOST_SLOT;
      renderRoster();
      const pc = new RTCPeerConnection(ICE);
      net.pc = pc;
      const dc = pc.createDataChannel('game', { ordered: true });
      net.dc = dc;
      setupDataChannel(dc);
      pc.oniceconnectionstatechange = () => { setMpStatus('ICE: ' + pc.iceConnectionState); };
      // Wait for full ICE gathering so the offer is self-contained.
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') {
          document.getElementById('mp-offer').value = encodeSdp(pc.localDescription);
        }
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      // Show the UI immediately; offer textarea fills once ICE gathering completes.
      document.getElementById('mp-offer').value = '(gathering ICE candidates…)';
      document.getElementById('mp-host-ui').classList.remove('hidden');
      document.getElementById('mp-join-ui').classList.add('hidden');
      setMpStatus('Hosting — copy offer, share, then paste answer');
    } catch (e) { setMpStatus('Host error: ' + e.message); }
  }

  async function hostAcceptAnswer() {
    const raw = document.getElementById('mp-answer-in').value.trim();
    if (!raw) { setMpStatus('Paste the answer first'); return; }
    try {
      const desc = decodeSdp(raw);
      await net.pc.setRemoteDescription(desc);
      setMpStatus('Answer accepted — connecting…');
      document.getElementById('mp-answer-in').blur();
    } catch (e) { setMpStatus('Bad answer: ' + e.message); }
  }

  async function joinStart() {
    const raw = document.getElementById('mp-offer-in').value.trim();
    if (!raw) { setMpStatus('Paste the host offer first'); return; }
    try {
      net.role = 'guest';
      net.localActive = GUEST_SLOT;
      net.partnerActive = HOST_SLOT;
      state.activeIdx = GUEST_SLOT;
      renderRoster();
      const pc = new RTCPeerConnection(ICE);
      net.pc = pc;
      pc.ondatachannel = (ev) => { net.dc = ev.channel; setupDataChannel(net.dc); };
      pc.oniceconnectionstatechange = () => { setMpStatus('ICE: ' + pc.iceConnectionState); };
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') {
          document.getElementById('mp-answer').value = encodeSdp(pc.localDescription);
          document.getElementById('mp-answer-row').classList.remove('hidden');
        }
      };
      await pc.setRemoteDescription(decodeSdp(raw));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      document.getElementById('mp-answer').value = '(gathering ICE candidates…)';
      setMpStatus('Generating answer — copy it back to host');
      document.getElementById('mp-offer-in').blur();
    } catch (e) { setMpStatus('Join error: ' + e.message); }
  }

  function encodeSdp(desc) {
    return btoa(JSON.stringify({ type: desc.type, sdp: desc.sdp }));
  }
  function decodeSdp(s) {
    return new RTCSessionDescription(JSON.parse(atob(s.replace(/\s+/g, ''))));
  }
  function setMpStatus(t) {
    document.getElementById('mp-status').textContent = t;
  }
  function copyTextarea(id) {
    const ta = document.getElementById(id);
    ta.select();
    try { document.execCommand('copy'); setMpStatus('Copied to clipboard'); } catch (e) {}
    // Return focus to the game so keyboard input reaches the canvas/window.
    ta.blur();
  }

  // MP button wiring.
  document.getElementById('mp-host').addEventListener('click', hostStart);
  document.getElementById('mp-join').addEventListener('click', () => {
    document.getElementById('mp-join-ui').classList.remove('hidden');
    document.getElementById('mp-host-ui').classList.add('hidden');
    setMpStatus('Paste host offer, then generate answer');
  });
  document.getElementById('mp-host-accept').addEventListener('click', hostAcceptAnswer);
  document.getElementById('mp-join-accept').addEventListener('click', joinStart);
  document.getElementById('mp-offer-copy').addEventListener('click', () => copyTextarea('mp-offer'));
  document.getElementById('mp-answer-copy').addEventListener('click', () => copyTextarea('mp-answer'));

  renderRoster();
  startWave(1);
  refreshCombo();
  updateHud();
  requestAnimationFrame(loop);
})();
