(function () {
  const canvas = document.getElementById('main');
  const ctx = canvas.getContext('2d');
  const miniCanvas = document.getElementById('minimap');
  const miniCtx = miniCanvas.getContext('2d');

  // ===== Web topology ======================================================
  const SPOKES  = 16;
  const RINGS   = 12;
  const MAX_R   = 1.9;
  const RING_P  = 1.35;
  const SPIDER_EVERY   = 1;
  const VIBRATION_TTL  = 3;
  const HONEY_STRENGTH = 3;
  const HONEY_TTL      = 5;
  const TEAM_MAX_HP    = 30;
  const SPIDER_MAX_HP  = 24;
  const SPIDER_DMG     = 4;
  const BASE_SPOKES    = [0, 1, 15, 2, 14];
  const MAX_COCOONS    = 9;

  const sw = (2 * Math.PI) / SPOKES;
  const nodeKey = (n) => n.ring === 0 ? 'H' : (n.ring * 100 + n.spoke);
  const sameNode = (a, b) => nodeKey(a) === nodeKey(b);
  function adjacentNodes(n) {
    if (n.ring === 0) {
      const l = [];
      for (let s = 0; s < SPOKES; s++) l.push({ ring: 1, spoke: s });
      return l;
    }
    const l = [];
    if (n.ring === 1) l.push({ ring: 0, spoke: 0 });
    else              l.push({ ring: n.ring - 1, spoke: n.spoke });
    if (n.ring < RINGS) l.push({ ring: n.ring + 1, spoke: n.spoke });
    l.push({ ring: n.ring, spoke: (n.spoke + SPOKES - 1) % SPOKES });
    l.push({ ring: n.ring, spoke: (n.spoke + 1) % SPOKES });
    return l;
  }
  function isAdjacent(a, b) {
    if (sameNode(a, b)) return false;
    if (a.ring === 0) return b.ring === 1;
    if (b.ring === 0) return a.ring === 1;
    if (a.ring === b.ring) {
      const d = Math.abs(a.spoke - b.spoke);
      return d === 1 || d === SPOKES - 1;
    }
    return Math.abs(a.ring - b.ring) === 1 && a.spoke === b.spoke;
  }
  function bfsFrom(start) {
    const dists = new Map();
    dists.set(nodeKey(start), 0);
    let frontier = [start], dist = 0;
    while (frontier.length) {
      dist++;
      const next = [];
      for (const n of frontier) for (const a of adjacentNodes(n)) {
        const k = nodeKey(a);
        if (!dists.has(k)) { dists.set(k, dist); next.push(a); }
      }
      frontier = next;
    }
    return dists;
  }
  function polarPos(ring, spoke) {
    if (ring === 0) return [0, 0];
    const a = spoke * sw - Math.PI;
    const rr = Math.pow(ring / RINGS, RING_P) * MAX_R;
    return [Math.cos(a) * rr, Math.sin(a) * rr];
  }

  // ===== Node types ========================================================
  const nodeData = new Map();
  const MONSTER_NAMES = ['Silken Drake', 'Web Rat', 'Thread Wraith', 'Silk Maw', 'Silt Lurker', 'Cobweb Imp'];
  const PRICES = { shoes: 15, sword: 30, honey: 10, snail: 25, frog: 20 };
  const ITEM_GLYPH = { shoes: '👟', sword: '⚔', honey: '🦋', snail: '🐌', frog: '🐸' };
  const TYPE_LABEL = {
    hub: "Spider's Lair", base: 'Forest Base', village: 'Silk Village',
    shop: 'Silk Market', monster: 'Ambush', treasure: 'Glimmer', empty: 'Lonely Strand',
  };

  const rand = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));
  function setupNodes() {
    nodeData.clear();
    nodeData.set('H', { type: 'hub' });
    for (const s of BASE_SPOKES) {
      nodeData.set(nodeKey({ ring: RINGS, spoke: s }), { type: 'base' });
    }
    const available = [];
    for (let r = 1; r <= RINGS; r++) for (let s = 0; s < SPOKES; s++) {
      const k = nodeKey({ ring: r, spoke: s });
      if (!nodeData.has(k)) available.push({ ring: r, spoke: s });
    }
    // Shuffle
    for (let i = available.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [available[i], available[j]] = [available[j], available[i]];
    }
    // Distribute: treasures, shops, villages, monsters, rest empty
    const counts = { treasure: 7, shop: 3, village: 4, monster: 8 };
    let idx = 0;
    for (let i = 0; i < counts.treasure && idx < available.length; i++, idx++) {
      nodeData.set(nodeKey(available[idx]), {
        type: 'treasure', value: 4 + Math.floor(Math.random() * 6), taken: false,
      });
    }
    for (let i = 0; i < counts.shop && idx < available.length; i++, idx++) {
      nodeData.set(nodeKey(available[idx]), {
        type: 'shop',
        stock: {
          shoes: rand(0, 2), sword: Math.random() < 0.6 ? 1 : 0,
          honey: rand(1, 3), snail: Math.random() < 0.5 ? 1 : 0,
          frog:  Math.random() < 0.5 ? 1 : 0,
        },
        keeper: rand(0, 1),
      });
    }
    for (let i = 0; i < counts.village && idx < available.length; i++, idx++) {
      nodeData.set(nodeKey(available[idx]), { type: 'village', rested: false });
    }
    for (let i = 0; i < counts.monster && idx < available.length; i++, idx++) {
      const hp = 8 + Math.floor(Math.random() * 10);
      nodeData.set(nodeKey(available[idx]), {
        type: 'monster',
        name: MONSTER_NAMES[Math.floor(Math.random() * MONSTER_NAMES.length)],
        hp, maxHp: hp,
        dmg: 2 + Math.floor(Math.random() * 3),
        loot: 8 + Math.floor(Math.random() * 12),
        variant: Math.floor(Math.random() * 4),
        defeated: false,
      });
    }
    for (; idx < available.length; idx++) {
      nodeData.set(nodeKey(available[idx]), { type: 'empty' });
    }
  }
  function currentND() { return nodeData.get(nodeKey({ ring: team.ring, spoke: team.spoke })); }

  // ===== Recruits ==========================================================
  const NAME_POOL = ['Ivor','Lira','Orren','Kael','Brynn','Tessa','Mira','Ronan','Sable','Piotr','Ysra','Daven','Nyx','Aldo','Reza','Corin','Hale','Juno','Vex'];
  const ROLES = [
    { role: 'Warrior', color: [0.92, 0.25, 0.18], bias: 'STR', starter: 'sword' },
    { role: 'Scout',   color: [0.20, 0.82, 0.55], bias: 'AGI', starter: 'shoes' },
    { role: 'Scholar', color: [0.40, 0.60, 1.00], bias: 'WIS', starter: 'honey' },
    { role: 'Rogue',   color: [0.95, 0.55, 0.95], bias: 'AGI', starter: 'snail' },
    { role: 'Ranger',  color: [0.85, 0.80, 0.35], bias: 'STR', starter: 'frog'  },
    { role: 'Healer',  color: [0.45, 0.90, 0.90], bias: 'WIS', starter: 'snail' },
  ];
  let nameCursor = 0;
  const pickName = () => NAME_POOL[(nameCursor++) % NAME_POOL.length];
  function rollStat(bias, key) {
    const base = 3 + Math.floor(Math.random() * 4);
    return bias === key ? base + 3 : base;
  }
  function makeMember(role) {
    return {
      name: pickName(), role: role.role, color: role.color.slice(),
      stats: {
        strength: rollStat(role.bias, 'STR'),
        agility:  rollStat(role.bias, 'AGI'),
        wisdom:   rollStat(role.bias, 'WIS'),
      },
      starter: role.starter,
    };
  }
  function newTeam() {
    const used = new Set(); const members = [];
    for (let i = 0; i < 3; i++) {
      let r, g = 0;
      do { r = ROLES[Math.floor(Math.random() * ROLES.length)]; g++; }
      while (used.has(r.role) && g < 20);
      used.add(r.role);
      members.push(makeMember(r));
    }
    const items = { shoes: 0, sword: 0, honey: 0, snail: 0, frog: 0 };
    for (const m of members) items[m.starter]++;
    items.honey += 1;
    return {
      members,
      ring: RINGS, spoke: 0,
      hp: TEAM_MAX_HP, maxHp: TEAM_MAX_HP,
      items, carrying: null, inBattle: false,
    };
  }

  // ===== Persistent state ==================================================
  let team = null;
  let MAIN_TREASURE = { atHub: true };
  const COCOONS = [];  // { name, color, hubAngle }
  const state = {
    run: 1, globalTurn: 0,
    totalGold: 0, saved: 0, lost: 0,
    vibrations: [],
    spider: {
      ring: 0, spoke: 0,
      hp: SPIDER_MAX_HP, maxHp: SPIDER_MAX_HP,
      defeated: false,
    },
    honeyAim: false,
    runOutcome: null,
    logLines: [],
    sceneFade: 1,   // 0 during transition, lerps to 1
  };

  function logEvent(msg) {
    state.logLines.push(msg);
    while (state.logLines.length > 7) state.logLines.shift();
    renderLog();
  }

  function startNewRun(isFirst) {
    if (!isFirst && state.runOutcome === 'lost' && team) {
      for (const m of team.members) {
        if (COCOONS.length < MAX_COCOONS) {
          COCOONS.push({
            name: m.name, color: m.color.slice(),
            hubAngle: Math.random() * Math.PI * 2,
          });
        } else {
          state.lost++;
        }
      }
    }
    state.spider = {
      ring: 0, spoke: 0,
      hp: SPIDER_MAX_HP, maxHp: SPIDER_MAX_HP,
      defeated: false,
    };
    state.vibrations = [];
    state.globalTurn = 0;
    state.runOutcome = null;
    state.honeyAim = false;
    state.sceneFade = 1;
    MAIN_TREASURE = { atHub: true };
    team = newTeam();
    setupNodes();
    renderTeamPanel();
    updateAimBar();
    hideBanner();
    logEvent(`— Run ${state.run} begins. Steal the orange gem and escape to a green pad.`);
    updateHUD();
    updateActionBar();
  }

  // ===== Gameplay helpers ==================================================
  const teamAvg  = (key) => team.members.reduce((s, m) => s + m.stats[key], 0) / team.members.length;
  const teamBest = (key) => team.members.reduce((b, m) => Math.max(b, m.stats[key]), 0);
  const attackDamage = () =>
    teamBest('strength') + (team.items.sword > 0 ? 4 : 0) + (team.items.frog > 0 ? 3 : 0);

  function pushVibration(node, strength, ttl) {
    state.vibrations.push({ ring: node.ring, spoke: node.spoke, ttl, strength });
    while (state.vibrations.length > 8) state.vibrations.shift();
  }
  function decayVibrations() {
    for (const v of state.vibrations) v.ttl--;
    state.vibrations = state.vibrations.filter(v => v.ttl > 0);
  }
  function dropGemIfCarrying() {
    if (team.carrying === 'main') {
      team.carrying = null;
      MAIN_TREASURE.atHub = true;
      logEvent(`The orange gem slips back into the spider's belly.`);
    }
  }
  function checkEngagement() {
    if (state.spider.defeated || state.runOutcome) return;
    if (!team.inBattle && sameNode({ ring: team.ring, spoke: team.spoke }, state.spider)) {
      team.inBattle = true;
      logEvent(`⚔ The giant spider lunges at the team!`);
    }
  }
  function damageTeam(dmg, cause) {
    team.hp = Math.max(0, team.hp - dmg);
    if (team.hp > 0) {
      logEvent(`${cause} hits the team for ${dmg}. (HP ${team.hp}/${team.maxHp})`);
      renderTeamPanel();
      return 'hit';
    }
    if (team.items.snail > 0) {
      team.items.snail--;
      team.hp = 6;
      team.inBattle = false;
      dropGemIfCarrying();
      const bs = BASE_SPOKES[Math.floor(Math.random() * BASE_SPOKES.length)];
      team.ring = RINGS; team.spoke = bs;
      logEvent(`🐌 Snail drags the team to base (HP 6).`);
      renderTeamPanel();
      return 'snail';
    }
    team.inBattle = false;
    team.hp = 0;
    dropGemIfCarrying();
    logEvent(`🕸 The team is cocooned!`);
    endRun(false);
    return 'down';
  }
  function defeatSpider() {
    state.spider.defeated = true;
    state.spider.hp = 0;
    state.totalGold += 50;
    team.inBattle = false;
    logEvent(`💥 The giant spider collapses! (+50g) The hub is yours.`);
  }
  function tryPickupTreasure() {
    const nd = currentND();
    if (!nd || nd.type !== 'treasure' || nd.taken) return;
    nd.taken = true;
    let bonus = 0;
    if (teamBest('wisdom') >= 7) bonus = 2;
    const gained = nd.value + bonus;
    state.totalGold += gained;
    logEvent(`💰 Glimmer claimed (+${gained}g${bonus ? ' wisdom' : ''}).`);
  }
  function hubInteractions() {
    if (team.ring !== 0) return;
    if (!state.spider.defeated && sameNode({ring:0,spoke:0}, state.spider)) return;
    if (MAIN_TREASURE.atHub && !team.carrying) {
      MAIN_TREASURE.atHub = false;
      team.carrying = 'main';
      logEvent(`🔶 The team seizes the orange gem!`);
    }
    if (COCOONS.length) {
      const gained = COCOONS.length * 15;
      state.saved += COCOONS.length;
      state.totalGold += gained;
      logEvent(`⭐ Freed ${COCOONS.length} sealed adventurer${COCOONS.length > 1 ? 's' : ''} (+${gained}g).`);
      COCOONS.length = 0;
    }
  }
  function checkEscape() {
    if (state.runOutcome) return;
    if (team.carrying === 'main' && team.ring === RINGS && BASE_SPOKES.includes(team.spoke)) {
      state.totalGold += 100;
      logEvent(`🏆 The team escapes with the gem! (+100g)`);
      endRun(true);
    }
  }
  function endRun(won) {
    state.runOutcome = won ? 'won' : 'lost';
    updateHUD();
    showBanner(won);
    setTimeout(() => {
      state.run++;
      startNewRun(false);
    }, 2400);
  }

  // ===== Actions ===========================================================
  function performMove(target) {
    if (state.runOutcome) return;
    if (!isAdjacent({ ring: team.ring, spoke: team.spoke }, target)) return;
    // Flee from a monster? It gets a parting hit on failed AGI check
    const nd = currentND();
    if (nd && nd.type === 'monster' && !nd.defeated) {
      const roll = Math.random() * 12;
      const success = roll < (teamAvg('agility') + (team.items.shoes > 0 ? 3 : 0));
      if (!success) {
        const res = damageTeam(nd.dmg, `🐾 The ${nd.name}`);
        if (res === 'down') return;
        if (res === 'snail') { advanceTurn(); return; }
        logEvent(`🏃 Breaking away from the ${nd.name}...`);
      } else {
        logEvent(`🏃 Slipped past the ${nd.name}.`);
      }
    }
    if (team.inBattle) {
      // Flee from spider
      if (sameNode(target, state.spider)) return;
      const roll = Math.random() * 12;
      const success = roll < (teamAvg('agility') + (team.items.shoes > 0 ? 3 : 0));
      if (!success) {
        const res = damageTeam(SPIDER_DMG, '🕷 The spider');
        if (res === 'down') return;
        if (res === 'snail') { advanceTurn(); return; }
        logEvent(`🏃 The team wrenches free, bleeding.`);
      } else {
        logEvent(`🏃 The team breaks away from the spider!`);
      }
      team.inBattle = false;
    }
    team.ring = target.ring; team.spoke = target.spoke;
    // AGI vibration check
    const shoesBonus = team.items.shoes > 0 ? 3 : 0;
    const silent = Math.random() * 12 < (teamAvg('agility') + shoesBonus - 2);
    if (!silent) {
      const ttl = team.items.shoes > 0 ? Math.max(1, VIBRATION_TTL - 1) : VIBRATION_TTL;
      pushVibration(target, 1, ttl);
    }
    state.sceneFade = 0;
    afterMove();
  }

  function performWait() {
    if (state.runOutcome) return;
    logEvent(`… The team holds still, listening.`);
    advanceTurn();
  }

  function performAttack() {
    if (state.runOutcome) return;
    if (!team.inBattle || state.spider.defeated) return;
    const dmg = attackDamage();
    state.spider.hp = Math.max(0, state.spider.hp - dmg);
    logEvent(`⚔ Team strikes for ${dmg}! (spider ${state.spider.hp}/${state.spider.maxHp})`);
    if (state.spider.hp <= 0) defeatSpider();
    renderTeamPanel(); updateHUD();
    advanceTurn();
  }

  function performFight() {
    if (state.runOutcome) return;
    const nd = currentND();
    if (!nd || nd.type !== 'monster' || nd.defeated) return;
    const dmg = attackDamage();
    nd.hp = Math.max(0, nd.hp - dmg);
    logEvent(`⚔ Team strikes ${nd.name} for ${dmg}! (${nd.hp}/${nd.maxHp})`);
    if (nd.hp <= 0) {
      nd.defeated = true;
      state.totalGold += nd.loot;
      logEvent(`💀 ${nd.name} falls! (+${nd.loot}g)`);
    } else {
      const res = damageTeam(nd.dmg, `🐾 The ${nd.name}`);
      if (res === 'down') return;
    }
    updateHUD(); renderTeamPanel();
    advanceTurn();
  }

  function performBuy(itemKey) {
    if (state.runOutcome) return;
    const nd = currentND();
    if (!nd || nd.type !== 'shop') return;
    const price = PRICES[itemKey];
    if (!nd.stock[itemKey] || nd.stock[itemKey] <= 0) return;
    if (state.totalGold < price) { logEvent(`Not enough gold for ${ITEM_GLYPH[itemKey]}.`); return; }
    state.totalGold -= price;
    nd.stock[itemKey]--;
    team.items[itemKey]++;
    logEvent(`🛒 Bought ${ITEM_GLYPH[itemKey]} (−${price}g).`);
    renderTeamPanel(); updateHUD(); updateActionBar();
  }

  function performRest() {
    if (state.runOutcome) return;
    const nd = currentND();
    const allowed = nd && (nd.type === 'village' || nd.type === 'base');
    if (!allowed) return;
    const healed = team.maxHp - team.hp;
    team.hp = team.maxHp;
    if (nd.type === 'village') nd.rested = true;
    logEvent(`🔥 Rested${healed ? ` (+${healed} HP)` : ''}.`);
    // Resting creates a vibration (restful noise)
    pushVibration({ ring: team.ring, spoke: team.spoke }, 1, VIBRATION_TTL);
    renderTeamPanel();
    advanceTurn();
  }

  function performEscape() {
    if (state.runOutcome) return;
    if (team.carrying !== 'main') return;
    if (!(team.ring === RINGS && BASE_SPOKES.includes(team.spoke))) return;
    state.totalGold += 100;
    logEvent(`🏆 The team escapes with the gem! (+100g)`);
    endRun(true);
  }

  function performHoney(target) {
    if (state.runOutcome) return;
    if (team.items.honey <= 0) return;
    team.items.honey--;
    pushVibration(target, HONEY_STRENGTH, HONEY_TTL);
    if (team.inBattle && !state.spider.defeated) {
      team.inBattle = false;
      logEvent(`🦋 Honey draws the spider away — the team slips free.`);
    } else {
      logEvent(`🦋 Honey hurled — the spider will chase.`);
    }
    state.honeyAim = false;
    updateAimBar();
    renderTeamPanel();
    advanceTurn();
  }

  function afterMove() {
    checkEngagement();
    if (state.runOutcome) return;
    tryPickupTreasure();
    hubInteractions();
    // Monsters: on arrival, nothing auto — player chooses Fight
    // Escape at base: only on button press (allows Rest first if needed)
    if (team.carrying === 'main' && team.ring === RINGS && BASE_SPOKES.includes(team.spoke)) {
      // Auto-escape if not intending otherwise? Let player press button.
      // Do nothing; they can press Escape.
    }
    advanceTurn();
  }

  function advanceTurn() {
    state.globalTurn++;
    decayVibrations();
    if (!state.spider.defeated && state.globalTurn % SPIDER_EVERY === 0) {
      doSpiderTurn(finalizeTurn);
      return;
    }
    finalizeTurn();
  }

  function finalizeTurn() {
    renderTeamPanel();
    updateHUD();
    updateActionBar();
  }

  function doSpiderTurn(done) {
    if (state.spider.defeated) { done(); return; }
    if (team.inBattle) {
      damageTeam(SPIDER_DMG, '🕷 The spider');
      updateHUD();
      done();
      return;
    }
    if (state.vibrations.length === 0) { done(); return; }
    const dFromSp = bfsFrom(state.spider);
    let target = null, bestScore = -Infinity;
    for (const v of state.vibrations) {
      const d = dFromSp.get(nodeKey(v));
      if (d === undefined) continue;
      const score = v.strength * 2 - d;
      if (score > bestScore) { bestScore = score; target = v; }
    }
    if (!target || dFromSp.get(nodeKey(target)) === 0) { done(); return; }
    const dFromTgt = bfsFrom(target);
    let bestAdj = null, bestD = Infinity;
    for (const a of adjacentNodes(state.spider)) {
      const d = dFromTgt.get(nodeKey(a));
      if (d !== undefined && d < bestD) { bestD = d; bestAdj = a; }
    }
    if (!bestAdj) { done(); return; }
    state.spider.ring = bestAdj.ring;
    state.spider.spoke = bestAdj.spoke;
    logEvent(`🕷 The spider lurches ${bestAdj.ring === 0 ? 'home to the hub' : 'along the silk'}.`);
    checkEngagement();
    done();
  }

  // ===== Scene rendering (left) ============================================
  // Stars for parallax-like void background (used in hub/monster scenes).
  const stars = [];
  for (let i = 0; i < 120; i++) {
    stars.push({ x: Math.random(), y: Math.random() * 0.65, p: Math.random() * Math.PI * 2, s: 0.4 + Math.random() * 1.1 });
  }

  function drawFigure(cx, footY, color, phase, scale) {
    const s = scale || 1;
    const [R, G, B] = color.map(v => Math.round(v * 255));
    const bodyH = 14 * s, bodyW = 6 * s, headR = 4.2 * s;
    const bodyTop = footY - bodyH;
    const armSway = Math.sin(phase) * 2.2 * s;
    const legSway = Math.sin(phase + Math.PI / 2) * 1.4 * s;
    // glow halo
    const grd = ctx.createRadialGradient(cx, footY - bodyH/2, 0, cx, footY - bodyH/2, 22 * s);
    grd.addColorStop(0, `rgba(${R},${G},${B},0.55)`);
    grd.addColorStop(1, `rgba(${R},${G},${B},0)`);
    ctx.fillStyle = grd;
    ctx.beginPath(); ctx.arc(cx, footY - bodyH/2, 22 * s, 0, Math.PI * 2); ctx.fill();
    // legs
    ctx.strokeStyle = `rgba(${Math.max(0,R-50)},${Math.max(0,G-50)},${Math.max(0,B-50)},0.95)`;
    ctx.lineWidth = 1.8 * s; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 1.8 * s, footY - 4 * s); ctx.lineTo(cx - 1.8 * s - legSway, footY);
    ctx.moveTo(cx + 1.8 * s, footY - 4 * s); ctx.lineTo(cx + 1.8 * s + legSway, footY);
    ctx.stroke();
    // body
    ctx.fillStyle = `rgb(${R},${G},${B})`;
    ctx.beginPath();
    ctx.moveTo(cx - bodyW/2, bodyTop);
    ctx.lineTo(cx + bodyW/2, bodyTop);
    ctx.lineTo(cx + bodyW/2 - 0.6 * s, footY - 4 * s);
    ctx.lineTo(cx - bodyW/2 + 0.6 * s, footY - 4 * s);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'; ctx.lineWidth = 1;
    ctx.stroke();
    // arms
    ctx.strokeStyle = `rgb(${R},${G},${B})`; ctx.lineWidth = 1.8 * s;
    ctx.beginPath();
    ctx.moveTo(cx - bodyW/2, bodyTop + 2.5 * s); ctx.lineTo(cx - bodyW/2 - 3.5 * s + armSway, bodyTop + 7 * s);
    ctx.moveTo(cx + bodyW/2, bodyTop + 2.5 * s); ctx.lineTo(cx + bodyW/2 + 3.5 * s - armSway, bodyTop + 7 * s);
    ctx.stroke();
    // head
    ctx.fillStyle = `rgb(${Math.min(255,R+40)},${Math.min(255,G+40)},${Math.min(255,B+40)})`;
    ctx.beginPath(); ctx.arc(cx, bodyTop - headR + s, headR, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)'; ctx.lineWidth = 1;
    ctx.stroke();
  }

  function drawGround(y, color1, color2) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const g = ctx.createLinearGradient(0, y, 0, h);
    g.addColorStop(0, color1);
    g.addColorStop(1, color2);
    ctx.fillStyle = g;
    ctx.fillRect(0, y, w, h - y);
  }

  function drawStarfield(alpha) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const t = performance.now() / 1000;
    for (const s of stars) {
      const a = (0.3 + 0.28 * Math.sin(t * 0.6 + s.p)) * alpha;
      ctx.fillStyle = `rgba(200, 220, 255, ${a * 0.5})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.s, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawBackdropSilk() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    ctx.strokeStyle = 'rgba(220, 230, 255, 0.06)';
    ctx.lineWidth = 1;
    const cx = w / 2, cy = h * 0.3;
    ctx.beginPath();
    for (let i = 0; i < 24; i++) {
      const a = i * Math.PI / 12;
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * w, cy + Math.sin(a) * h);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(220, 230, 255, 0.04)';
    for (let r = 1; r < 8; r++) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * 50, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // ----- Scene: hub -----
  function drawSceneHub() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const groundY = h - 140;
    // Cave walls (radial gradient)
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.4, 40, w * 0.5, h * 0.4, Math.max(w, h));
    bg.addColorStop(0, 'rgba(80, 12, 24, 0.95)');
    bg.addColorStop(0.5, 'rgba(40, 8, 18, 0.95)');
    bg.addColorStop(1, 'rgba(10, 3, 8, 1)');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    // Ceiling silk
    ctx.strokeStyle = 'rgba(180, 60, 70, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < 30; i++) {
      const x = (i / 29) * w;
      ctx.moveTo(x, 0); ctx.lineTo(x + Math.sin(i) * 14, 40 + Math.cos(i) * 8);
    }
    ctx.stroke();
    // Hanging cocoons (past-run captives)
    for (let i = 0; i < COCOONS.length; i++) {
      const c = COCOONS[i];
      const bx = 100 + ((i * 83) % (w - 180));
      const by = 30 + ((i * 53) % 70);
      ctx.strokeStyle = 'rgba(220, 220, 240, 0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(bx, 0); ctx.lineTo(bx, by); ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(bx, by + 16, 10, 16, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(220, 225, 240, 0.92)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    // Floor
    drawGround(groundY, 'rgba(40, 10, 15, 0.95)', 'rgba(10, 3, 6, 1)');
    // Stone slabs
    ctx.fillStyle = 'rgba(60, 22, 26, 0.6)';
    for (let i = 0; i < 8; i++) {
      const x = (i / 8) * w + Math.sin(i * 1.3) * 12;
      const rectW = 60 + Math.cos(i) * 18;
      ctx.fillRect(x - rectW / 2, groundY - 2, rectW, 10);
    }
    // Gem pedestal (if gem still here)
    if (MAIN_TREASURE.atHub) {
      const px = w / 2, py = groundY - 52;
      // Pedestal
      ctx.fillStyle = 'rgba(30, 10, 14, 0.95)';
      ctx.fillRect(px - 22, py + 18, 44, 28);
      ctx.fillStyle = 'rgba(60, 22, 30, 0.95)';
      ctx.fillRect(px - 26, py + 14, 52, 8);
      // Gem glow
      const t = performance.now() / 1000;
      const pulse = 0.5 + 0.5 * Math.sin(t * 1.6);
      const grd = ctx.createRadialGradient(px, py, 0, px, py, 60);
      grd.addColorStop(0, `rgba(255, 180, 60, ${0.55 + pulse * 0.35})`);
      grd.addColorStop(1, 'rgba(255, 150, 40, 0)');
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(px, py, 60, 0, Math.PI * 2); ctx.fill();
      // Gem
      ctx.fillStyle = 'rgba(255, 150, 40, 0.98)';
      ctx.beginPath();
      ctx.moveTo(px, py - 18);
      ctx.lineTo(px + 16, py - 6);
      ctx.lineTo(px + 12, py + 16);
      ctx.lineTo(px - 12, py + 16);
      ctx.lineTo(px - 16, py - 6);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 220, 150, 1)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }
  }

  // ----- Scene: base -----
  function drawSceneBase() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const groundY = h - 140;
    // Sky
    const sky = ctx.createLinearGradient(0, 0, 0, groundY);
    sky.addColorStop(0, 'rgba(14, 22, 40, 1)');
    sky.addColorStop(1, 'rgba(40, 48, 60, 0.9)');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, groundY);
    drawStarfield(1);
    // Distant tree silhouettes
    ctx.fillStyle = 'rgba(12, 28, 18, 0.9)';
    for (let i = 0; i < 14; i++) {
      const tx = (i / 13) * w;
      const ty = groundY - 50 - Math.sin(i * 1.7) * 20;
      ctx.beginPath();
      ctx.moveTo(tx - 18, groundY);
      ctx.lineTo(tx, ty);
      ctx.lineTo(tx + 18, groundY);
      ctx.closePath();
      ctx.fill();
    }
    // Ground
    drawGround(groundY, 'rgba(30, 60, 35, 0.95)', 'rgba(6, 16, 10, 1)');
    // Grass tufts
    ctx.fillStyle = 'rgba(60, 120, 70, 0.8)';
    for (let i = 0; i < 30; i++) {
      const gx = (i / 29) * w + Math.sin(i * 2.3) * 6;
      ctx.beginPath();
      ctx.moveTo(gx, groundY + 4);
      ctx.lineTo(gx + 3, groundY - 4);
      ctx.lineTo(gx + 6, groundY + 4);
      ctx.closePath();
      ctx.fill();
    }
    // Campfire
    const fx = w * 0.32, fy = groundY - 12;
    ctx.fillStyle = 'rgba(50, 25, 10, 1)';
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 4 + 0.3;
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(a);
      ctx.fillRect(-16, -2, 32, 4);
      ctx.restore();
    }
    const t = performance.now() / 1000;
    const firePulse = 0.8 + 0.2 * Math.sin(t * 8);
    const fireGrd = ctx.createRadialGradient(fx, fy - 10, 2, fx, fy - 10, 40);
    fireGrd.addColorStop(0, `rgba(255, 200, 100, ${0.8 * firePulse})`);
    fireGrd.addColorStop(1, 'rgba(255, 80, 20, 0)');
    ctx.fillStyle = fireGrd;
    ctx.beginPath(); ctx.arc(fx, fy - 10, 40, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `rgba(255, 160, 60, ${firePulse})`;
    ctx.beginPath();
    ctx.moveTo(fx - 7, fy - 2);
    ctx.quadraticCurveTo(fx - 2, fy - 20 + Math.sin(t * 10) * 2, fx, fy - 22);
    ctx.quadraticCurveTo(fx + 2, fy - 20, fx + 7, fy - 2);
    ctx.closePath(); ctx.fill();
    // Exit path sign (green pads)
    ctx.strokeStyle = 'rgba(120, 240, 160, 0.7)';
    ctx.lineWidth = 2;
    const signX = w * 0.72;
    ctx.beginPath();
    ctx.arc(signX, groundY - 16, 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(100, 240, 160, 0.35)';
    ctx.fill();
    ctx.fillStyle = 'rgba(180, 255, 200, 0.9)';
    ctx.font = '14px -apple-system, system-ui';
    ctx.textAlign = 'center';
    ctx.fillText('→', signX, groundY - 12);
    ctx.textAlign = 'start';
  }

  // ----- Scene: village -----
  function drawSceneVillage() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const groundY = h - 140;
    // Sky (twilight purple)
    const sky = ctx.createLinearGradient(0, 0, 0, groundY);
    sky.addColorStop(0, 'rgba(34, 22, 46, 1)');
    sky.addColorStop(1, 'rgba(55, 30, 55, 0.95)');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, groundY);
    drawBackdropSilk();
    // Ground
    drawGround(groundY, 'rgba(46, 32, 40, 0.95)', 'rgba(14, 8, 16, 1)');
    // Silk huts (rounded tents)
    const hut = (x, y, scale, warm) => {
      ctx.fillStyle = 'rgba(30, 20, 28, 0.95)';
      ctx.beginPath();
      ctx.moveTo(x - 40 * scale, y);
      ctx.quadraticCurveTo(x, y - 70 * scale, x + 40 * scale, y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(180, 140, 200, 0.6)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      // Door
      ctx.fillStyle = warm ? `rgba(255, 200, 120, 0.9)` : 'rgba(60, 50, 70, 1)';
      ctx.beginPath();
      ctx.moveTo(x - 8 * scale, y);
      ctx.lineTo(x - 8 * scale, y - 18 * scale);
      ctx.quadraticCurveTo(x, y - 26 * scale, x + 8 * scale, y - 18 * scale);
      ctx.lineTo(x + 8 * scale, y);
      ctx.closePath();
      ctx.fill();
      // Silk drape lines
      ctx.strokeStyle = 'rgba(220, 220, 240, 0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = -2; i <= 2; i++) {
        ctx.moveTo(x + i * 10 * scale, y - 60 * scale);
        ctx.lineTo(x + i * 10 * scale, y);
      }
      ctx.stroke();
    };
    hut(w * 0.22, groundY, 0.95, true);
    hut(w * 0.72, groundY, 1.1, false);
    hut(w * 0.48, groundY - 14, 0.75, true);
    // Lantern on a post
    const lx = w * 0.82, ly = groundY - 50;
    ctx.strokeStyle = 'rgba(120, 90, 60, 0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(lx, groundY); ctx.lineTo(lx, ly); ctx.stroke();
    const t = performance.now() / 1000;
    const lglow = 0.75 + 0.25 * Math.sin(t * 4);
    const lgrd = ctx.createRadialGradient(lx, ly, 0, lx, ly, 40);
    lgrd.addColorStop(0, `rgba(255, 200, 120, ${0.7 * lglow})`);
    lgrd.addColorStop(1, 'rgba(255, 200, 120, 0)');
    ctx.fillStyle = lgrd;
    ctx.beginPath(); ctx.arc(lx, ly, 40, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = `rgba(255, 220, 140, ${lglow})`;
    ctx.fillRect(lx - 4, ly - 6, 8, 10);
    // NPC villager
    drawNPC(w * 0.33, groundY, [0.8, 0.65, 0.5], 'VILLAGER');
  }

  function drawNPC(cx, footY, colorVec, label) {
    // Like drawFigure but still and different color
    drawFigure(cx, footY, colorVec, performance.now() / 700, 1.05);
    ctx.font = '10px -apple-system, system-ui';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, footY - 46);
    ctx.textAlign = 'start';
  }

  // ----- Scene: shop -----
  function drawSceneShop() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const groundY = h - 140;
    // Warm shop backdrop
    const bg = ctx.createLinearGradient(0, 0, 0, groundY);
    bg.addColorStop(0, 'rgba(60, 40, 35, 1)');
    bg.addColorStop(1, 'rgba(40, 22, 22, 0.95)');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, groundY);
    // Shelves behind counter
    ctx.fillStyle = 'rgba(28, 18, 16, 0.95)';
    const shelfX = w * 0.5 - 140, shelfY = groundY - 240;
    ctx.fillRect(shelfX, shelfY, 280, 180);
    ctx.strokeStyle = 'rgba(110, 70, 55, 0.8)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      const sy = shelfY + 40 + i * 48;
      ctx.beginPath(); ctx.moveTo(shelfX, sy); ctx.lineTo(shelfX + 280, sy); ctx.stroke();
    }
    // Item icons on shelves
    ctx.font = '20px -apple-system, system-ui';
    ctx.textBaseline = 'middle';
    const itemRow = ['👟', '⚔', '🦋', '🐌', '🐸'];
    for (let i = 0; i < itemRow.length; i++) {
      const gx = shelfX + 30 + i * 52;
      const gy = shelfY + 60;
      ctx.fillText(itemRow[i], gx, gy);
    }
    ctx.textBaseline = 'alphabetic';
    // Ground
    drawGround(groundY, 'rgba(60, 40, 35, 0.95)', 'rgba(16, 8, 8, 1)');
    // Counter
    ctx.fillStyle = 'rgba(100, 60, 40, 1)';
    ctx.fillRect(w * 0.28, groundY - 30, w * 0.44, 28);
    ctx.fillStyle = 'rgba(80, 45, 30, 1)';
    ctx.fillRect(w * 0.28, groundY - 8, w * 0.44, 8);
    // Shopkeeper behind counter
    const kX = w * 0.58, kFoot = groundY - 30;
    drawNPC(kX, kFoot, [0.9, 0.8, 0.5], 'SHOPKEEPER');
  }

  // ----- Scene: monster -----
  function drawSceneMonster() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const groundY = h - 140;
    // Ominous backdrop
    const bg = ctx.createRadialGradient(w * 0.7, h * 0.35, 20, w * 0.5, h * 0.5, Math.max(w, h));
    bg.addColorStop(0, 'rgba(70, 20, 30, 0.95)');
    bg.addColorStop(0.5, 'rgba(30, 10, 20, 0.98)');
    bg.addColorStop(1, 'rgba(6, 2, 8, 1)');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, groundY);
    drawBackdropSilk();
    // Ground
    drawGround(groundY, 'rgba(24, 14, 18, 0.95)', 'rgba(4, 2, 4, 1)');
    // Jagged thorn silhouettes in the back
    ctx.fillStyle = 'rgba(12, 6, 10, 1)';
    for (let i = 0; i < 10; i++) {
      const tx = (i / 9) * w;
      const ty = groundY - 40 - Math.sin(i * 1.9) * 20;
      ctx.beginPath();
      ctx.moveTo(tx - 10, groundY);
      ctx.lineTo(tx, ty);
      ctx.lineTo(tx + 10, groundY);
      ctx.closePath();
      ctx.fill();
    }
    // Monster — style varies with nd.variant
    const nd = currentND();
    if (nd && nd.type === 'monster' && !nd.defeated) {
      drawMonsterCreature(w * 0.68, groundY, nd);
    } else if (nd && nd.type === 'monster' && nd.defeated) {
      // corpse
      ctx.fillStyle = 'rgba(60, 20, 26, 0.85)';
      ctx.beginPath();
      ctx.ellipse(w * 0.68, groundY - 10, 46, 12, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawMonsterCreature(cx, groundY, nd) {
    const t = performance.now() / 1000;
    const sway = Math.sin(t * 2) * 4;
    const bob = Math.cos(t * 2.7) * 3;
    const footY = groundY - 2 + bob;
    const variant = nd.variant || 0;
    const hpPct = nd.hp / nd.maxHp;
    // Shadow under
    ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.beginPath();
    ctx.ellipse(cx, footY + 4, 34, 7, 0, 0, Math.PI * 2);
    ctx.fill();
    if (variant === 0) {
      // Silken drake — long body with leg-horns
      ctx.fillStyle = 'rgba(80, 20, 30, 0.98)';
      ctx.beginPath();
      ctx.ellipse(cx + sway, footY - 28, 36, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(220, 80, 80, 0.6)'; ctx.lineWidth = 1.4;
      ctx.stroke();
      // Neck + head
      ctx.beginPath();
      ctx.ellipse(cx + sway + 28, footY - 44, 18, 13, 0.3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(70, 18, 24, 0.98)';
      ctx.fill();
      ctx.stroke();
      // Eye
      ctx.fillStyle = `rgba(255, 90, 90, ${0.75 + 0.25 * Math.sin(t * 4)})`;
      ctx.beginPath(); ctx.arc(cx + sway + 36, footY - 46, 2.6, 0, Math.PI * 2); ctx.fill();
      // Legs
      ctx.strokeStyle = 'rgba(30, 8, 12, 0.9)'; ctx.lineWidth = 3;
      for (let i = -1; i <= 1; i += 2) {
        ctx.beginPath();
        ctx.moveTo(cx + sway + i * 16, footY - 20);
        ctx.lineTo(cx + sway + i * 20, footY);
        ctx.stroke();
      }
    } else if (variant === 1) {
      // Web rat
      ctx.fillStyle = 'rgba(50, 40, 35, 0.98)';
      ctx.beginPath();
      ctx.ellipse(cx + sway, footY - 18, 30, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(120, 100, 80, 0.7)'; ctx.lineWidth = 1.2;
      ctx.stroke();
      // Head
      ctx.beginPath();
      ctx.ellipse(cx + sway + 24, footY - 18, 12, 10, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(40, 32, 28, 0.98)';
      ctx.fill();
      ctx.stroke();
      // Ears
      ctx.beginPath();
      ctx.moveTo(cx + sway + 22, footY - 28); ctx.lineTo(cx + sway + 18, footY - 36); ctx.lineTo(cx + sway + 26, footY - 30); ctx.closePath();
      ctx.fill();
      // Eye
      ctx.fillStyle = `rgba(255, 200, 80, ${0.9})`;
      ctx.beginPath(); ctx.arc(cx + sway + 30, footY - 20, 1.8, 0, Math.PI * 2); ctx.fill();
      // Tail
      ctx.strokeStyle = 'rgba(100, 80, 60, 0.9)'; ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx - 30 + sway, footY - 14);
      ctx.quadraticCurveTo(cx - 48 + sway, footY - 30, cx - 60 + sway, footY - 20);
      ctx.stroke();
    } else if (variant === 2) {
      // Thread wraith — wispy silk phantom
      const pulse = 0.5 + 0.5 * Math.sin(t * 2);
      const grd = ctx.createRadialGradient(cx, footY - 30, 4, cx, footY - 30, 50);
      grd.addColorStop(0, `rgba(200, 220, 255, ${0.6 * pulse})`);
      grd.addColorStop(1, 'rgba(140, 180, 220, 0)');
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(cx, footY - 30, 50, 0, Math.PI * 2); ctx.fill();
      // Body ribbons
      ctx.strokeStyle = `rgba(200, 220, 255, ${0.55})`;
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.moveTo(cx - 20 + sway, footY);
        ctx.quadraticCurveTo(cx + i * 4, footY - 40, cx + 20 + sway, footY - 40 - i * 3);
        ctx.stroke();
      }
      // Hollow eyes
      ctx.fillStyle = 'rgba(30, 40, 60, 0.9)';
      ctx.beginPath(); ctx.arc(cx - 6, footY - 40, 3, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(cx + 6, footY - 40, 3, 0, Math.PI * 2); ctx.fill();
    } else {
      // Silt lurker — crouched, toothy
      ctx.fillStyle = 'rgba(30, 40, 20, 0.98)';
      ctx.beginPath();
      ctx.ellipse(cx + sway, footY - 14, 32, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(140, 160, 80, 0.7)'; ctx.lineWidth = 1.3;
      ctx.stroke();
      // Head with teeth
      ctx.beginPath();
      ctx.ellipse(cx + sway + 20, footY - 22, 14, 10, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(40, 54, 28, 0.98)';
      ctx.fill();
      ctx.stroke();
      // Teeth
      ctx.fillStyle = 'rgba(240, 240, 200, 0.9)';
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + sway + 12 + i * 4, footY - 16);
        ctx.lineTo(cx + sway + 14 + i * 4, footY - 10);
        ctx.lineTo(cx + sway + 16 + i * 4, footY - 16);
        ctx.closePath();
        ctx.fill();
      }
      // Eye
      ctx.fillStyle = `rgba(255, 220, 80, ${0.9})`;
      ctx.beginPath(); ctx.arc(cx + sway + 24, footY - 24, 2, 0, Math.PI * 2); ctx.fill();
      // Legs
      ctx.strokeStyle = 'rgba(20, 28, 10, 0.9)'; ctx.lineWidth = 3;
      for (let i = -2; i <= 2; i++) {
        if (i === 0) continue;
        ctx.beginPath();
        ctx.moveTo(cx + sway + i * 10, footY - 12);
        ctx.lineTo(cx + sway + i * 12, footY);
        ctx.stroke();
      }
    }
    // HP bar above
    const barW = 60, barY = footY - 78;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(cx - barW/2, barY, barW, 4);
    ctx.fillStyle = 'rgba(220, 70, 70, 0.9)';
    ctx.fillRect(cx - barW/2, barY, barW * hpPct, 4);
    ctx.font = '10px -apple-system, system-ui';
    ctx.fillStyle = 'rgba(255, 220, 220, 0.9)';
    ctx.textAlign = 'center';
    ctx.fillText(`${nd.name}  ${nd.hp}/${nd.maxHp}`, cx, barY - 4);
    ctx.textAlign = 'start';
  }

  // ----- Scene: treasure -----
  function drawSceneTreasure() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const groundY = h - 140;
    const bg = ctx.createLinearGradient(0, 0, 0, groundY);
    bg.addColorStop(0, 'rgba(24, 22, 36, 1)');
    bg.addColorStop(1, 'rgba(40, 30, 30, 0.95)');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, groundY);
    drawBackdropSilk();
    drawGround(groundY, 'rgba(30, 24, 30, 0.95)', 'rgba(6, 4, 8, 1)');
    const nd = currentND();
    if (nd && nd.type === 'treasure' && !nd.taken) {
      const t = performance.now() / 1000;
      const cx = w * 0.55, cy = groundY - 30;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
      const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, 50);
      grd.addColorStop(0, `rgba(255, 210, 100, ${0.45 + pulse * 0.35})`);
      grd.addColorStop(1, 'rgba(255, 210, 100, 0)');
      ctx.fillStyle = grd;
      ctx.beginPath(); ctx.arc(cx, cy, 50, 0, Math.PI * 2); ctx.fill();
      // Chest silhouette
      ctx.fillStyle = 'rgba(70, 45, 20, 1)';
      ctx.fillRect(cx - 28, cy - 14, 56, 26);
      ctx.fillStyle = 'rgba(120, 80, 40, 1)';
      ctx.fillRect(cx - 28, cy - 14, 56, 6);
      // Gold coins
      ctx.fillStyle = 'rgba(255, 210, 80, 0.95)';
      for (let i = 0; i < 6; i++) {
        const ax = cx - 20 + i * 8 + Math.sin(t + i) * 2;
        const ay = cy - 20 + Math.cos(t * 1.3 + i) * 2;
        ctx.beginPath(); ctx.arc(ax, ay, 4, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      // Empty chest / picked
      ctx.fillStyle = 'rgba(50, 34, 18, 0.85)';
      ctx.fillRect(canvas.clientWidth * 0.55 - 28, groundY - 14, 56, 14);
    }
  }

  // ----- Scene: empty -----
  function drawSceneEmpty() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const groundY = h - 140;
    const bg = ctx.createLinearGradient(0, 0, 0, groundY);
    bg.addColorStop(0, 'rgba(14, 16, 26, 1)');
    bg.addColorStop(1, 'rgba(20, 22, 32, 0.95)');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, groundY);
    drawBackdropSilk();
    drawGround(groundY, 'rgba(26, 26, 36, 0.95)', 'rgba(6, 6, 10, 1)');
    // A single long silk strand
    ctx.strokeStyle = 'rgba(220, 230, 255, 0.28)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, groundY - 46);
    for (let x = 0; x <= w; x += 12) {
      ctx.lineTo(x, groundY - 46 + Math.sin(x * 0.02) * 3);
    }
    ctx.stroke();
    // A couple of dewdrops
    ctx.fillStyle = 'rgba(220, 230, 255, 0.5)';
    for (let i = 0; i < 5; i++) {
      const dx = (i + 0.5) * w / 5;
      ctx.beginPath();
      ctx.arc(dx, groundY - 44, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // ----- Spider in scene (overlay when spider is on team's node) -----
  function drawSpiderInScene() {
    if (state.spider.defeated) return;
    if (!sameNode({ ring: team.ring, spoke: team.spoke }, state.spider)) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const groundY = h - 140;
    const cx = w * 0.72, footY = groundY - 10;
    const t = performance.now() / 1000;
    const R = 28;
    // Legs
    ctx.strokeStyle = 'rgba(30, 6, 10, 0.95)'; ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const side = i < 4 ? -1 : 1;
      const idx = i % 4;
      const upDown = idx < 2 ? -1 : 1;
      const wobble = Math.sin(t * 2.4 + i) * 0.25;
      const spread = 0.4 + idx * 0.18;
      const baseAng = Math.PI / 2 * upDown + side * spread + wobble * 0.25;
      const jointR = R + 6;
      const tipR   = R + 28;
      const bodyY = footY - R - 6;
      const jointX = cx + Math.cos(baseAng) * jointR * side;
      const jointY = bodyY + Math.sin(baseAng) * jointR;
      const tipX   = cx + Math.cos(baseAng + wobble) * tipR * side;
      const tipY   = bodyY + Math.sin(baseAng + wobble) * tipR + (upDown > 0 ? 10 : -4);
      ctx.beginPath();
      ctx.moveTo(cx + side * 6, bodyY);
      ctx.lineTo(jointX, jointY);
      ctx.lineTo(tipX, tipY);
      ctx.stroke();
    }
    const bodyY = footY - R - 6;
    ctx.beginPath();
    ctx.ellipse(cx, bodyY + 4, R * 1.2, R * 0.95, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(22, 4, 8, 0.98)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(200, 40, 50, 0.9)'; ctx.lineWidth = 2.2; ctx.stroke();
    ctx.beginPath(); ctx.arc(cx, bodyY - R * 0.55, R * 0.6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(30, 6, 10, 0.98)'; ctx.fill();
    ctx.stroke();
    // Eyes
    const eyePulse = 0.7 + 0.3 * Math.sin(t * 4);
    ctx.fillStyle = `rgba(255, 70, 70, ${eyePulse})`;
    for (const [dx, dy, rr] of [[-7, -R*0.7, 2.3], [7, -R*0.7, 2.3], [-3, -R*0.5, 1.4], [3, -R*0.5, 1.4]]) {
      ctx.beginPath(); ctx.arc(cx + dx, bodyY + dy, rr, 0, Math.PI * 2); ctx.fill();
    }
    // Big HP bar
    const barW = 180, barY = 30;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect((w - barW) / 2, barY, barW, 10);
    ctx.fillStyle = 'rgba(220, 70, 70, 0.95)';
    ctx.fillRect((w - barW) / 2, barY, barW * (state.spider.hp / state.spider.maxHp), 10);
    ctx.font = '11px -apple-system, system-ui'; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255, 220, 220, 0.95)';
    ctx.fillText(`GIANT SPIDER  ${state.spider.hp}/${state.spider.maxHp}`, w / 2, barY - 4);
    ctx.textAlign = 'start';
  }

  // ----- Scene composition -----
  function drawSceneLabel() {
    const w = canvas.clientWidth;
    const nd = currentND();
    if (!nd) return;
    const label = TYPE_LABEL[nd.type] || nd.type;
    ctx.font = '13px -apple-system, system-ui';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    const tw = ctx.measureText(label).width;
    ctx.fillRect(w / 2 - tw / 2 - 14, 10, tw + 28, 22);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.fillText(label, w / 2, 26);
    // Ring/spoke subtitle
    ctx.font = '10px -apple-system, system-ui';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    const sub = team.ring === 0 ? 'Hub' : `Ring ${team.ring}, Spoke ${team.spoke}`;
    ctx.fillText(sub, w / 2, 44);
    ctx.textAlign = 'start';
  }

  function renderScene() {
    const nd = currentND();
    const type = nd ? nd.type : 'empty';
    switch (type) {
      case 'hub':      drawSceneHub();      break;
      case 'base':     drawSceneBase();     break;
      case 'village':  drawSceneVillage();  break;
      case 'shop':     drawSceneShop();     break;
      case 'monster':  drawSceneMonster();  break;
      case 'treasure': drawSceneTreasure(); break;
      default:         drawSceneEmpty();    break;
    }
    drawSpiderInScene();
    drawTeamInScene();
    drawSceneLabel();
    drawSceneFade();
  }

  function drawTeamInScene() {
    if (!team) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const groundY = h - 140;
    const t = performance.now() / 1000;
    const cx = w * 0.34;
    // Halo/backdrop for state
    if (team.inBattle) {
      const pulse = 0.55 + 0.35 * Math.sin(t * 5);
      ctx.beginPath(); ctx.arc(cx, groundY - 16, 38, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 80, 80, ${pulse})`;
      ctx.lineWidth = 2; ctx.stroke();
    }
    if (team.carrying === 'main') {
      const pulse = 0.55 + 0.35 * Math.sin(t * 2.5);
      ctx.beginPath(); ctx.arc(cx, groundY - 18, 40, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 180, 60, ${pulse})`;
      ctx.lineWidth = 2; ctx.stroke();
    }
    // 3 figures side-by-side
    const spacing = 22;
    for (let i = 0; i < team.members.length; i++) {
      const m = team.members[i];
      const offsetX = (i - 1) * spacing;
      const bob = Math.sin(t * 1.7 + i * 1.2) * 1.2;
      drawFigure(cx + offsetX, groundY + bob, m.color, t * 1.7 + i, 1.2);
    }
  }

  function drawSceneFade() {
    if (state.sceneFade >= 1) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    ctx.fillStyle = `rgba(0, 0, 0, ${1 - state.sceneFade})`;
    ctx.fillRect(0, 0, w, h);
  }

  // ===== Minimap (travel UI) ===============================================
  const nodeTypeColor = {
    hub:      'rgba(255, 130, 130, 1)',
    base:     'rgba(100, 240, 160, 1)',
    village:  'rgba(200, 160, 240, 1)',
    shop:     'rgba(255, 210, 120, 1)',
    monster:  'rgba(220, 70, 70, 1)',
    treasure: 'rgba(255, 210, 90, 1)',
    empty:    'rgba(180, 190, 210, 0.55)',
  };
  const nodeTypeSize = {
    hub: 7, base: 5, village: 4.5, shop: 4.5, monster: 5.5, treasure: 4, empty: 2.2,
  };
  const nodeTypeGlyph = {
    hub: '🕷', base: '🏕', village: '🏘', shop: '🛒', monster: '👹', treasure: '💰', empty: '',
  };

  // Cache mapping of minimap screen pos per node (regenerated each draw).
  let miniNodePositions = [];

  function drawMinimap() {
    const w = miniCanvas.clientWidth, h = miniCanvas.clientHeight;
    miniCtx.clearRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2;
    const scale = (Math.min(w, h) / 2 - 40) / MAX_R;
    const toM = (x, y) => [cx + x * scale, cy - y * scale];

    // Outer glow
    miniCtx.fillStyle = 'rgba(255, 255, 255, 0.02)';
    miniCtx.beginPath(); miniCtx.arc(cx, cy, MAX_R * scale + 24, 0, Math.PI * 2); miniCtx.fill();

    // Threads
    for (let pass = 0; pass < 3; pass++) {
      miniCtx.lineWidth = [5, 2, 1][pass];
      miniCtx.strokeStyle = ['rgba(180,200,240,0.06)','rgba(210,225,255,0.16)','rgba(245,250,255,0.58)'][pass];
      miniCtx.beginPath();
      for (let s = 0; s < SPOKES; s++) {
        const a = s * sw - Math.PI;
        const [x1, y1] = toM(0, 0);
        const [x2, y2] = toM(MAX_R * Math.cos(a), MAX_R * Math.sin(a));
        miniCtx.moveTo(x1, y1); miniCtx.lineTo(x2, y2);
      }
      for (let r = 1; r <= RINGS; r++) {
        const rad = Math.pow(r / RINGS, RING_P) * MAX_R;
        for (let s = 0; s < SPOKES; s++) {
          const a1 = s * sw - Math.PI, a2 = (s + 1) * sw - Math.PI;
          const [x1, y1] = toM(rad * Math.cos(a1), rad * Math.sin(a1));
          const [x2, y2] = toM(rad * Math.cos(a2), rad * Math.sin(a2));
          miniCtx.moveTo(x1, y1); miniCtx.lineTo(x2, y2);
        }
      }
      miniCtx.stroke();
    }

    // Build node positions + render
    miniNodePositions = [];
    const nodes = [{ ring: 0, spoke: 0 }];
    for (let r = 1; r <= RINGS; r++) for (let s = 0; s < SPOKES; s++) nodes.push({ ring: r, spoke: s });

    const teamNode = team ? { ring: team.ring, spoke: team.spoke } : null;
    const adjSet = new Set();
    if (teamNode) for (const a of adjacentNodes(teamNode)) adjSet.add(nodeKey(a));

    for (const n of nodes) {
      const nd = nodeData.get(nodeKey(n));
      if (!nd) continue;
      const p = polarPos(n.ring, n.spoke);
      const [x, y] = toM(p[0], p[1]);
      miniNodePositions.push({ n, x, y });
      const isAdj = adjSet.has(nodeKey(n));
      const isCur = teamNode && sameNode(n, teamNode);
      const size = nodeTypeSize[nd.type] * (isCur ? 1.45 : 1);

      // Pulsing ring for adjacent nodes (travel invitation)
      if (isAdj && !state.runOutcome) {
        const t = performance.now() / 1000;
        const pulse = 0.4 + 0.4 * Math.sin(t * 3 + n.ring + n.spoke);
        miniCtx.beginPath();
        miniCtx.arc(x, y, size + 6 + pulse * 3, 0, Math.PI * 2);
        miniCtx.strokeStyle = `rgba(180, 230, 255, ${0.6 + pulse * 0.4})`;
        miniCtx.lineWidth = 1.4;
        miniCtx.stroke();
      }

      // Dim treasure/monster already cleared
      let fillCol = nodeTypeColor[nd.type];
      if (nd.type === 'treasure' && nd.taken) fillCol = 'rgba(120, 100, 60, 0.5)';
      if (nd.type === 'monster' && nd.defeated) fillCol = 'rgba(100, 60, 60, 0.5)';
      miniCtx.fillStyle = fillCol;
      miniCtx.beginPath(); miniCtx.arc(x, y, size, 0, Math.PI * 2); miniCtx.fill();
      miniCtx.strokeStyle = 'rgba(255, 255, 255, 0.7)';
      miniCtx.lineWidth = 1;
      miniCtx.stroke();

      if (isCur) {
        miniCtx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
        miniCtx.lineWidth = 2;
        miniCtx.beginPath(); miniCtx.arc(x, y, size + 5, 0, Math.PI * 2); miniCtx.stroke();
      }
    }

    // Vibrations overlay
    for (const v of state.vibrations) {
      const p = polarPos(v.ring, v.spoke);
      const [x, y] = toM(p[0], p[1]);
      miniCtx.fillStyle = `rgba(255, 235, 120, ${0.35 + v.strength * 0.12})`;
      miniCtx.beginPath();
      miniCtx.arc(x, y, 4 + v.strength * 0.8, 0, Math.PI * 2);
      miniCtx.fill();
    }

    // Main gem marker on hub
    if (MAIN_TREASURE.atHub) {
      const [x, y] = toM(0, 0);
      const t = performance.now() / 1000;
      const pulse = 0.5 + 0.5 * Math.sin(t * 1.8);
      miniCtx.strokeStyle = `rgba(255, 180, 60, ${0.5 + pulse * 0.4})`;
      miniCtx.lineWidth = 2;
      miniCtx.beginPath();
      miniCtx.arc(x, y, 12 + pulse * 3, 0, Math.PI * 2);
      miniCtx.stroke();
    }

    // Spider marker
    if (!state.spider.defeated) {
      const sp = polarPos(state.spider.ring, state.spider.spoke);
      const [x, y] = toM(sp[0], sp[1]);
      miniCtx.fillStyle = 'rgba(220, 50, 50, 1)';
      miniCtx.beginPath();
      miniCtx.arc(x, y, 8, 0, Math.PI * 2);
      miniCtx.fill();
      miniCtx.strokeStyle = 'rgba(255, 200, 200, 0.85)';
      miniCtx.lineWidth = 1.5;
      miniCtx.stroke();
      // 8-leg flourish
      miniCtx.strokeStyle = 'rgba(220, 70, 70, 0.65)';
      miniCtx.lineWidth = 1.2;
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        miniCtx.beginPath();
        miniCtx.moveTo(x, y);
        miniCtx.lineTo(x + Math.cos(a) * 13, y + Math.sin(a) * 13);
        miniCtx.stroke();
      }
    }

    // Team marker (with colored member dots)
    if (team) {
      const tp = polarPos(team.ring, team.spoke);
      const [x, y] = toM(tp[0], tp[1]);
      miniCtx.fillStyle = team.carrying === 'main' ? 'rgba(255, 190, 80, 1)' : 'rgba(140, 210, 255, 1)';
      miniCtx.beginPath(); miniCtx.arc(x, y, 7, 0, Math.PI * 2); miniCtx.fill();
      miniCtx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      miniCtx.lineWidth = 2; miniCtx.stroke();
      for (let i = 0; i < team.members.length; i++) {
        const m = team.members[i];
        const a = -Math.PI / 2 + i * (2 * Math.PI / 3);
        const [R, G, B] = m.color.map(v => Math.round(v * 255));
        miniCtx.fillStyle = `rgb(${R},${G},${B})`;
        miniCtx.beginPath();
        miniCtx.arc(x + Math.cos(a) * 3.4, y + Math.sin(a) * 3.4, 2.2, 0, Math.PI * 2);
        miniCtx.fill();
      }
    }

    // Legend (bottom of minimap)
    const legendY = h - 16;
    const legend = [
      ['🕷', 'Lair'], ['🏕', 'Base'], ['🏘', 'Village'],
      ['🛒', 'Shop'], ['👹', 'Monster'], ['💰', 'Glimmer'],
    ];
    miniCtx.font = '10px -apple-system, system-ui';
    miniCtx.textAlign = 'center';
    const lSpacing = w / (legend.length + 1);
    for (let i = 0; i < legend.length; i++) {
      const lx = (i + 1) * lSpacing;
      miniCtx.fillStyle = 'rgba(255, 255, 255, 0.75)';
      miniCtx.fillText(`${legend[i][0]} ${legend[i][1]}`, lx, legendY);
    }
    miniCtx.textAlign = 'start';
  }

  // ===== HUD / panels ======================================================
  const hudRun    = document.getElementById('hud-run');
  const hudTurn   = document.getElementById('hud-turn');
  const hudSpider = document.getElementById('hud-spider');
  const hudVibs   = document.getElementById('hud-vibs');
  const hudMain   = document.getElementById('hud-main');
  const hudGold   = document.getElementById('hud-gold');
  const logEl     = document.getElementById('log');
  const banner    = document.getElementById('banner');
  const teamEl    = document.getElementById('team');
  const actionsEl = document.getElementById('actions');
  const aimbar    = document.getElementById('aimbar');
  const aimText   = document.getElementById('aimText');
  const aimCancel = document.getElementById('aimCancel');

  function updateHUD() {
    hudRun.textContent = `Run ${state.run}`
      + (state.saved ? ` · saved ${state.saved}` : '')
      + (state.lost  ? ` · lost ${state.lost}`  : '');
    hudTurn.textContent = `Turn ${state.globalTurn + 1}`;
    if (state.spider.defeated) {
      hudSpider.textContent = 'Spider slain';
    } else {
      hudSpider.textContent = `Spider ${state.spider.hp}/${state.spider.maxHp} · acts every turn`;
    }
    hudVibs.textContent = state.vibrations.length
      ? `${state.vibrations.length} vibration${state.vibrations.length !== 1 ? 's' : ''} on the web`
      : 'No vibrations';
    if (team && team.carrying === 'main') {
      hudMain.textContent = 'Gem in hand — escape to a green pad!';
    } else if (MAIN_TREASURE.atHub) {
      hudMain.textContent = 'Gem in the spider\'s belly (hub)';
    } else {
      hudMain.textContent = 'Gem: dropped';
    }
    hudGold.textContent = `Party gold: ${state.totalGold}`;
  }

  function renderTeamPanel() {
    if (!team) { teamEl.innerHTML = ''; return; }
    const hpPct = Math.max(0, team.hp) / team.maxHp * 100;
    const hpCls = hpPct > 60 ? '' : (hpPct > 30 ? 'mid' : 'lo');
    const members = team.members.map(m => {
      const [r, g, b] = m.color.map(v => Math.round(v * 255));
      return `
        <div class="member">
          <div class="dot" style="background:rgb(${r},${g},${b});color:rgb(${r},${g},${b})"></div>
          <div>
            <div class="nm">${m.name}</div>
            <div class="rl">${m.role}</div>
            <div class="st">STR ${m.stats.strength} · AGI ${m.stats.agility} · WIS ${m.stats.wisdom}</div>
          </div>
        </div>`;
    }).join('');
    const pill = (key, label) => {
      const n = team.items[key];
      return `<span class="pill${n === 0 ? ' zero' : ''}">${label} ${n}</span>`;
    };
    teamEl.innerHTML = `
      <div class="hdr"><span>Team</span><span>3 adventurers</span></div>
      <div class="hprow">
        <div class="hpbar"><div class="hpfill ${hpCls}" style="width:${hpPct}%"></div></div>
        <div class="hptext">HP ${Math.max(0, team.hp)}/${team.maxHp}</div>
      </div>
      ${members}
      <div class="items">
        ${pill('shoes', '👟')}
        ${pill('sword', '⚔')}
        ${pill('honey', '🦋')}
        ${pill('snail', '🐌')}
        ${pill('frog',  '🐸')}
      </div>`;
  }

  function renderLog() {
    logEl.innerHTML = state.logLines.map(l => `<div class="line">${l}</div>`).join('');
  }

  function showBanner(won) {
    banner.classList.remove('hidden', 'win', 'lose');
    banner.classList.add(won ? 'win' : 'lose');
    banner.innerHTML = won
      ? `Heist successful!<span class="sub">A new party will enter the web...</span>`
      : `Party cocooned.<span class="sub">Sending new recruits to rescue them...</span>`;
  }
  function hideBanner() { banner.classList.add('hidden'); }

  function updateAimBar() {
    if (state.honeyAim) {
      aimText.textContent = `Throw honey: click any node on the minimap (${team.items.honey} left)`;
      aimbar.classList.remove('hidden');
    } else {
      aimbar.classList.add('hidden');
    }
  }

  // Contextual action bar based on the node type.
  function updateActionBar() {
    actionsEl.innerHTML = '';
    if (!team || state.runOutcome) return;
    const nd = currentND();

    // Universal: Wait + Honey aim
    actionsEl.append(makeBtn('⏳ Wait', performWait));
    const honeyBtn = makeBtn(
      `🦋 Honey (${team.items.honey})`,
      () => {
        if (team.items.honey <= 0) return;
        state.honeyAim = !state.honeyAim;
        updateAimBar(); updateActionBar();
      },
      team.items.honey <= 0
    );
    if (state.honeyAim) honeyBtn.classList.add('armed');
    actionsEl.append(honeyBtn);

    // Attack big spider (if engaged & alive)
    if (team.inBattle && !state.spider.defeated) {
      const ab = makeBtn('⚔ Attack Spider', performAttack);
      ab.classList.add('attack');
      actionsEl.append(ab);
    }

    if (!nd) return;
    switch (nd.type) {
      case 'shop': {
        for (const key of ['shoes','sword','honey','snail','frog']) {
          if (!nd.stock[key]) continue;
          const label = `${ITEM_GLYPH[key]} ${PRICES[key]}g ×${nd.stock[key]}`;
          const btn = makeBtn(label, () => performBuy(key), state.totalGold < PRICES[key]);
          btn.classList.add('shop');
          actionsEl.append(btn);
        }
        break;
      }
      case 'village':
      case 'base': {
        actionsEl.append(makeBtn('🔥 Rest (full HP)', performRest, team.hp === team.maxHp));
        if (nd.type === 'base' && team.carrying === 'main') {
          const eb = makeBtn('🏆 Escape with Gem', performEscape);
          eb.classList.add('win');
          actionsEl.append(eb);
        }
        break;
      }
      case 'monster': {
        if (!nd.defeated) {
          const fb = makeBtn(`⚔ Fight ${nd.name}`, performFight);
          fb.classList.add('attack');
          actionsEl.append(fb);
        }
        break;
      }
      // hub / treasure / empty: no extra buttons (hub auto-grabs gem;
      // treasure auto-picks up; empty has nothing).
    }
  }

  function makeBtn(label, onClick, disabled) {
    const b = document.createElement('button');
    b.textContent = label;
    b.disabled = !!disabled;
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    return b;
  }

  // ===== Input =============================================================
  aimCancel.addEventListener('click', () => {
    state.honeyAim = false; updateAimBar(); updateActionBar();
  });

  miniCanvas.addEventListener('click', (e) => {
    if (state.runOutcome) return;
    const rect = miniCanvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    let best = { d: Infinity, n: null };
    for (const mp of miniNodePositions) {
      const d = Math.hypot(mp.x - sx, mp.y - sy);
      if (d < best.d) best = { d, n: mp.n };
    }
    if (best.d > 22) return;
    if (state.honeyAim) {
      performHoney(best.n);
      return;
    }
    const teamNode = { ring: team.ring, spoke: team.spoke };
    if (!isAdjacent(teamNode, best.n)) return;
    performMove(best.n);
  });

  window.addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (k === 'escape' && state.honeyAim) { state.honeyAim = false; updateAimBar(); updateActionBar(); }
    if (k === 'w' && !state.runOutcome) performWait();
    if (k === 'a' && !state.runOutcome && team && team.inBattle) performAttack();
    if (k === 'h' && !state.runOutcome && team && team.items.honey > 0) {
      state.honeyAim = !state.honeyAim; updateAimBar(); updateActionBar();
    }
  });

  // ===== Boot & frame ======================================================
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const mw = Math.floor(canvas.clientWidth  * dpr);
    const mh = Math.floor(canvas.clientHeight * dpr);
    if (canvas.width !== mw || canvas.height !== mh) { canvas.width = mw; canvas.height = mh; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const ww = Math.floor(miniCanvas.clientWidth  * dpr);
    const hh = Math.floor(miniCanvas.clientHeight * dpr);
    if (miniCanvas.width !== ww || miniCanvas.height !== hh) { miniCanvas.width = ww; miniCanvas.height = hh; }
    miniCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);

  startNewRun(true);

  let lastFrame = performance.now();
  function frame() {
    resize();
    const now = performance.now();
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    // Scene fade ramp-in after a move
    if (state.sceneFade < 1) state.sceneFade = Math.min(1, state.sceneFade + dt * 3.2);
    renderScene();
    drawMinimap();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
