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
  const SPIDER_EVERY   = 2;
  const VIBRATION_TTL  = 3;
  const HONEY_STRENGTH = 3;
  const HONEY_TTL      = 5;
  const SPIDER_MAX_HP  = 400;
  const SPIDER_SPEED   = 90;
  const MONSTER_SPEED  = 50;
  const ATB_THRESHOLD  = 100;
  const RUN_SUCCESS    = 0.30;
  const BASE_SPOKES    = [0, 1, 15, 2, 14];
  const MAX_COCOONS    = 9;

  // ===== Classes & skills ==================================================
  // Fixed 3-member party: slot 0 Fighter (phys), 1 Magician (mag), 2 Healer.
  const CLASSES = {
    fighter:  { role: 'Fighter',  color: [0.92, 0.30, 0.20], bias: 'STR', hp: 14, speed: 80, skills: ['slash', 'powerStrike'], starter: 'sword' },
    magician: { role: 'Magician', color: [0.55, 0.50, 1.00], bias: 'WIS', hp:  8, speed: 60, skills: ['arcBolt', 'emberBurst'], starter: 'honey' },
    healer:   { role: 'Healer',   color: [0.50, 0.95, 0.85], bias: 'WIS', hp: 10, speed: 70, skills: ['mend', 'barrier', 'whisperStrike'], starter: 'snail' },
  };
  const CLASS_ORDER = ['fighter', 'magician', 'healer'];

  // Skill defs. target: 'enemy' | 'allEnemies' | 'ally' | 'self'.
  // execute(actor, target) returns a log line; mutates state via helpers.
  const SKILLS = {
    slash: {
      name: 'Slash', glyph: '⚔', target: 'enemy', cooldown: 0,
      describe: (m) => `1 enemy · ${effStat(m,'str') + 3 + getDmgBonus(m) + getSkillBonus(m,'slash')} dmg`,
      execute: (actor, target) => {
        spawnAttackFx(memberRef(actor), enemyRefFor(target), 'rgba(255, 120, 100, %A%)', 'line');
        const dmg = effStat(actor, 'str') + 3 + getDmgBonus(actor) + getSkillBonus(actor, 'slash');
        return damageEnemy(target, dmg, `${actor.name}'s Slash`);
      },
    },
    powerStrike: {
      name: 'Power Strike', glyph: '💥', target: 'enemy', cooldown: 2,
      describe: (m) => {
        const cd = Math.max(1, 2 + (skillParam(m, 'powerStrike_cd') || 0));
        return `1 enemy · ${effStat(m,'str') + 8 + getDmgBonus(m) + getSkillBonus(m,'powerStrike')} dmg · CD ${cd}`;
      },
      execute: (actor, target) => {
        spawnAttackFx(memberRef(actor), enemyRefFor(target), 'rgba(255, 180, 80, %A%)', 'line');
        const dmg = effStat(actor, 'str') + 8 + getDmgBonus(actor) + getSkillBonus(actor, 'powerStrike');
        return damageEnemy(target, dmg, `${actor.name}'s Power Strike`);
      },
    },
    arcBolt: {
      name: 'Arc Bolt', glyph: '⚡', target: 'enemy', cooldown: 0,
      describe: (m) => `1 enemy · ${effStat(m,'wis') + 4 + getDmgBonus(m) + getSkillBonus(m,'arcBolt')} dmg`,
      execute: (actor, target) => {
        spawnAttackFx(memberRef(actor), enemyRefFor(target), 'rgba(140, 200, 255, %A%)', 'line');
        const dmg = effStat(actor, 'wis') + 4 + getDmgBonus(actor) + getSkillBonus(actor, 'arcBolt');
        return damageEnemy(target, dmg, `${actor.name}'s Arc Bolt`);
      },
    },
    emberBurst: {
      name: 'Ember Burst', glyph: '🔥', target: 'allEnemies', cooldown: 3,
      describe: (m) => `all enemies · ${effStat(m,'wis') + 3 + getDmgBonus(m) + getSkillBonus(m,'emberBurst')} each · CD 3`,
      execute: (actor) => {
        // AoE ring at the caster + one line per enemy
        spawnAttackFx(memberRef(actor), null, 'rgba(255, 180, 80, %A%)', 'aoe');
        if (state.battle) {
          for (const p of state.battle.participants) {
            if (p.kind === 'enemy' && !enemyDefeated(p.enemy)) {
              spawnAttackFx(memberRef(actor), enemyRefFor(p.enemy), 'rgba(255, 160, 100, %A%)', 'line');
            }
          }
        }
        const dmg = effStat(actor, 'wis') + 3 + getDmgBonus(actor) + getSkillBonus(actor, 'emberBurst');
        return damageAllEnemies(dmg, `${actor.name}'s Ember Burst`);
      },
    },
    mend: {
      name: 'Mend', glyph: '✨', target: 'ally', cooldown: 0,
      describe: (m) => `ally · +${8 + getSkillBonus(m,'mend')} HP`,
      execute: (actor, target) => {
        spawnAttackFx(memberRef(actor), memberRef(target), 'rgba(130, 255, 170, %A%)', 'heal');
        return healMember(target, 8 + getSkillBonus(actor, 'mend'), `${actor.name}'s Mend`);
      },
    },
    barrier: {
      name: 'Weave Barrier', glyph: '🛡', target: 'ally', cooldown: 3,
      describe: (m) => `ally · next hit halved · ${3 + (skillParam(m,'barrier_ttl') || 0)}t · CD 3`,
      execute: (actor, target) => {
        spawnAttackFx(memberRef(actor), memberRef(target), 'rgba(160, 210, 255, %A%)', 'shield');
        target.statusEffects = target.statusEffects.filter(s => s.type !== 'barrier');
        const ttl = 3 + (skillParam(actor, 'barrier_ttl') || 0);
        target.statusEffects.push({ type: 'barrier', ttl });
        return `🛡 ${target.name} is warded by silk.`;
      },
    },
    whisperStrike: {
      name: 'Whisper Strike', glyph: '🌬', target: 'enemy', cooldown: 0,
      describe: (m) => `1 enemy · ${effStat(m,'wis') + 1 + getDmgBonus(m) + getSkillBonus(m,'whisperStrike')} dmg`,
      execute: (actor, target) => {
        spawnAttackFx(memberRef(actor), enemyRefFor(target), 'rgba(200, 160, 255, %A%)', 'line');
        const dmg = effStat(actor, 'wis') + 1 + getDmgBonus(actor) + getSkillBonus(actor, 'whisperStrike');
        return damageEnemy(target, dmg, `${actor.name}'s Whisper Strike`);
      },
    },
  };

  // Big-spider attack cycle. Picked in order each time the spider acts.
  const SPIDER_SKILLS = [
    { name: 'Fang Rake',  glyph: '🦷', target: 'random',     dmg: 6 },
    { name: 'Silk Sweep', glyph: '🕸', target: 'all',        dmg: 3 },
    { name: 'Venom Bite', glyph: '☠',  target: 'highestHp', dmg: 8 },
  ];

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
  // ===== Items registry ====================================================
  // kind = 'consumable' | 'weapon' | 'body' | 'trinket'.
  // stats = flat deltas applied while equipped. dmgBonus adds to damaging skills
  // the class can cast. skillBonus is a named scalar (e.g. {mend:+3}).
  const ITEMS = {
    shoes: { kind: 'consumable', glyph: '👟', price: 15, name: 'Silk Shoes' },
    sword: { kind: 'consumable', glyph: '⚔',  price: 30, name: 'Edge Kit' },
    honey: { kind: 'consumable', glyph: '🦋', price: 10, name: 'Honey' },
    snail: { kind: 'consumable', glyph: '🐌', price: 25, name: 'Snail' },
    frog:  { kind: 'consumable', glyph: '🐸', price: 20, name: 'Frog' },
    salve: { kind: 'consumable', glyph: '🩹', price: 12, name: 'Salve', heal: 6 },
    moth:  { kind: 'consumable', glyph: '🪰', price: 14, name: 'Moth Decoy', decoyTtl: 4, decoyStrength: 2 },
    ember: { kind: 'consumable', glyph: '🔥', price: 22, name: 'Ember Vial', aoe: 5 },
    cocoon_sap: { kind: 'consumable', glyph: '🍯', price: 70, name: 'Cocoon Sap', buff: 3 },

    chipped_saber:    { kind: 'weapon', glyph: '🗡', cls: 'fighter',  tier: 1, price: 40, name: 'Chipped Saber',    stats: { str: 2 }, dmgBonus: 1 },
    silkcutter_axe:   { kind: 'weapon', glyph: '🪓', cls: 'fighter',  tier: 2, price: 95, name: 'Silkcutter Axe',   stats: { str: 3 }, dmgBonus: 3 },
    fang_cleaver:     { kind: 'weapon', glyph: '🗡', cls: 'fighter',  tier: 3, price: 0,  name: 'Fang Cleaver',     stats: { str: 4 }, dmgBonus: 5, skillBonus: { powerStrike: 3 } },
    dew_rod:          { kind: 'weapon', glyph: '🪄', cls: 'magician', tier: 1, price: 40, name: 'Dew Rod',          stats: { wis: 2 }, dmgBonus: 1 },
    amber_focus:      { kind: 'weapon', glyph: '🔮', cls: 'magician', tier: 2, price: 95, name: 'Amber Focus',      stats: { wis: 3 }, dmgBonus: 2, skillBonus: { emberBurst: 2 } },
    stormpetal_staff: { kind: 'weapon', glyph: '⚡', cls: 'magician', tier: 3, price: 0,  name: 'Stormpetal Staff', stats: { wis: 4 }, dmgBonus: 4, skillBonus: { arcBolt: 3 } },
    bone_whistle:     { kind: 'weapon', glyph: '🪈', cls: 'healer',   tier: 1, price: 40, name: 'Bone Whistle',     stats: { wis: 2 }, skillBonus: { mend: 1 } },
    silk_censer:      { kind: 'weapon', glyph: '🫖', cls: 'healer',   tier: 2, price: 95, name: 'Silk-Bound Censer',stats: { wis: 3 }, skillBonus: { mend: 3 } },
    choir_reed:       { kind: 'weapon', glyph: '🎺', cls: 'healer',   tier: 3, price: 0,  name: 'Choir Reed',       stats: { wis: 4 }, skillBonus: { mend: 4, barrier_ttl: 1 } },

    chitin_plate:     { kind: 'body', glyph: '🛡', cls: 'fighter',  price: 60, name: 'Chitin Plate',    stats: { hp: 6, agi: -1 } },
    gossamer_robe:    { kind: 'body', glyph: '👕', cls: 'magician', price: 60, name: 'Gossamer Robe',   stats: { wis: 1, hp: 3 } },
    moth_silk_shawl:  { kind: 'body', glyph: '🧣', cls: 'healer',   price: 60, name: 'Moth-Silk Shawl', stats: { hp: 4, agi: 1 } },

    battle_pulse:     { kind: 'trinket', glyph: '💢', cls: 'fighter',  price: 80, name: 'Battle Pulse',     stats: { str: 1 }, skillBonus: { powerStrike_cd: -1 } },
    ashglass_lens:    { kind: 'trinket', glyph: '🔍', cls: 'magician', price: 80, name: 'Ashglass Lens',    stats: { wis: 1 }, skillBonus: { emberBurst_carryover: 1 } },
    tideheart_locket: { kind: 'trinket', glyph: '🌀', cls: 'healer',   price: 80, name: 'Tideheart Locket', stats: { wis: 1 }, skillBonus: { barrier_ttl: 2 } },
  };
  const CONSUMABLE_IDS = Object.keys(ITEMS).filter(k => ITEMS[k].kind === 'consumable');
  const CONSUMABLE_CAP = 9;
  // Back-compat aliases used elsewhere:
  const PRICES = {};
  const ITEM_GLYPH = {};
  for (const k of Object.keys(ITEMS)) { PRICES[k] = ITEMS[k].price; ITEM_GLYPH[k] = ITEMS[k].glyph; }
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
        stock: rollShopStock(),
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
  let nameCursor = 0;
  const pickName = () => NAME_POOL[(nameCursor++) % NAME_POOL.length];
  function rollStat(bias, key) {
    const base = 3 + Math.floor(Math.random() * 4);
    return bias === key ? base + 3 : base;
  }
  const STARTER_WEAPON = { fighter: 'chipped_saber', magician: 'dew_rod', healer: 'bone_whistle' };

  // Shop stock: "always" items always appear; others roll per-shop.
  const SHOP_STOCK_TABLE = [
    { id: 'shoes', always: true, count: [1, 2] },
    { id: 'honey', always: true, count: [1, 3] },
    { id: 'salve', always: true, count: [1, 2] },
    { id: 'sword', p: 0.60, count: [1, 1] },
    { id: 'snail', p: 0.50, count: [1, 1] },
    { id: 'frog',  p: 0.50, count: [1, 1] },
    { id: 'moth',  p: 0.70, count: [1, 2] },
    { id: 'ember', p: 0.40, count: [1, 1] },
    { id: 'chipped_saber', p: 0.35 }, { id: 'dew_rod',     p: 0.35 }, { id: 'bone_whistle', p: 0.35 },
    { id: 'silkcutter_axe', p: 0.12 }, { id: 'amber_focus', p: 0.12 }, { id: 'silk_censer',  p: 0.12 },
    { id: 'cocoon_sap',     p: 0.08 },
  ];
  function rollShopStock() {
    const stock = {};
    for (const entry of SHOP_STOCK_TABLE) {
      if (entry.always || Math.random() < entry.p) {
        const [lo, hi] = entry.count || [1, 1];
        stock[entry.id] = (stock[entry.id] || 0) + rand(lo, hi);
      }
    }
    return stock;
  }

  // Drop tables per monster variant (0=drake,1=rat,2=wraith,3=lurker).
  const DROP_TABLES = {
    0: {
      common:   ['shoes', 'salve'],
      uncommon: ['sword', 'chipped_saber'],
      rare:     ['silkcutter_axe', 'chitin_plate'],
    },
    1: {
      common:   ['shoes', 'moth'],
      uncommon: ['battle_pulse', 'moth_silk_shawl'],
      rare:     ['ashglass_lens', 'tideheart_locket'],
    },
    2: {
      common:   ['honey', 'moth'],
      uncommon: ['dew_rod', 'gossamer_robe', 'ember'],
      rare:     ['amber_focus', 'silk_censer'],
    },
    3: {
      common:   ['honey', 'salve', 'frog'],
      uncommon: ['snail', 'frog', 'cocoon_sap'],
      rare:     ['cocoon_sap', 'silkcutter_axe', 'amber_focus', 'silk_censer'],
    },
  };
  // T3 weapons: 100% from spider boss (one per class), 2% overflow on any rare roll.
  const T3_BY_CLASS = { fighter: 'fang_cleaver', magician: 'stormpetal_staff', healer: 'choir_reed' };
  function rollMonsterDrop(enemy) {
    const variant = enemy.ref && enemy.ref.variant != null ? enemy.ref.variant : 0;
    const table = DROP_TABLES[variant] || DROP_TABLES[0];
    const r = Math.random();
    let bucket, goldLo, goldHi;
    if (r < 0.60)      { bucket = 'common';   goldLo = 3;  goldHi = 6; }
    else if (r < 0.90) { bucket = 'uncommon'; goldLo = 6;  goldHi = 12; }
    else               { bucket = 'rare';     goldLo = 12; goldHi = 20; }
    let drops = [...(table[bucket] || [])];
    // Rare-roll 2% overflow: sprinkle a random T3 weapon in.
    if (bucket === 'rare' && Math.random() < 0.02) drops.push(T3_BY_CLASS[CLASS_ORDER[rand(0, 2)]]);
    const pickedId = drops[rand(0, drops.length - 1)];
    const goldBonus = rand(goldLo, goldHi);
    return { id: pickedId, gold: goldBonus, bucket };
  }
  function rollSpiderDrop() {
    // One T3 for each class, guaranteed, plus a chunk of gold.
    return { ids: Object.values(T3_BY_CLASS), gold: rand(30, 60) };
  }
  function makeMember(classKey) {
    const cls = CLASSES[classKey];
    return {
      name: pickName(), role: cls.role, color: cls.color.slice(),
      cls: classKey,
      hp: cls.hp, maxHp: cls.hp,
      speed: cls.speed,
      stats: {
        strength: rollStat(cls.bias, 'STR'),
        agility:  rollStat(cls.bias, 'AGI'),
        wisdom:   rollStat(cls.bias, 'WIS'),
      },
      cooldowns: {},     // skillId -> turns remaining
      statusEffects: [], // [{ type, ttl }]
      starter: cls.starter,
      equipped: { weapon: STARTER_WEAPON[classKey] || null, body: null, trinket: null },
    };
  }
  function newTeam() {
    const members = CLASS_ORDER.map(makeMember);
    const items = {};
    for (const k of CONSUMABLE_IDS) items[k] = 0;
    for (const m of members) if (items[m.starter] !== undefined) items[m.starter]++;
    items.honey += 1;
    return {
      members,
      ring: RINGS, spoke: 0,
      items, carrying: null,
    };
  }

  // ===== Equipment helpers =================================================
  function equippedDefs(m) {
    const out = [];
    for (const slot of ['weapon', 'body', 'trinket']) {
      const id = m.equipped && m.equipped[slot];
      if (id && ITEMS[id]) out.push(ITEMS[id]);
    }
    return out;
  }
  function statDelta(m, key) {
    let d = 0;
    for (const def of equippedDefs(m)) if (def.stats && def.stats[key]) d += def.stats[key];
    return d;
  }
  function effStat(m, key) {
    const base = key === 'str' ? m.stats.strength : key === 'agi' ? m.stats.agility : key === 'wis' ? m.stats.wisdom : 0;
    return Math.max(0, base + statDelta(m, key));
  }
  function getDmgBonus(m) {
    let b = 0;
    for (const def of equippedDefs(m)) if (def.dmgBonus) b += def.dmgBonus;
    return b;
  }
  function getSkillBonus(m, skillId) {
    let b = 0;
    for (const def of equippedDefs(m)) {
      if (def.skillBonus && def.skillBonus[skillId]) b += def.skillBonus[skillId];
    }
    return b;
  }
  function skillParam(m, key) {
    let v = 0;
    for (const def of equippedDefs(m)) {
      if (def.skillBonus && def.skillBonus[key]) v += def.skillBonus[key];
    }
    return v;
  }
  // Does adding/swapping item `id` on member `m` violate the stack ceiling?
  // Rules: +6 any single stat, +8 hp.
  function wouldOverflow(m, slot, id) {
    const proposed = { ...m.equipped, [slot]: id };
    const tmp = { ...m, equipped: proposed };
    for (const k of ['str', 'agi', 'wis']) if (statDelta(tmp, k) > 6) return true;
    if (statDelta(tmp, 'hp') > 8) return true;
    return false;
  }
  // Equip to the correct slot. Returns true if equipped, false if rejected.
  function equipItem(m, id) {
    const def = ITEMS[id]; if (!def) return false;
    if (def.cls && def.cls !== m.cls) return false;
    const slot = def.kind; // 'weapon' | 'body' | 'trinket'
    if (!['weapon','body','trinket'].includes(slot)) return false;
    if (wouldOverflow(m, slot, id)) return false;
    // Apply hp max change on equip/unequip.
    const prevHpBonus = statDelta(m, 'hp');
    m.equipped[slot] = id;
    const nextHpBonus = statDelta(m, 'hp');
    const diff = nextHpBonus - prevHpBonus;
    m.maxHp = CLASSES[m.cls].hp + nextHpBonus;
    m.hp = Math.min(m.maxHp, m.hp + Math.max(0, diff));
    return true;
  }
  // Pick the best party member to receive a class-gated item; skip if overflow.
  function grantItem(id, opts) {
    const def = ITEMS[id]; if (!def) return false;
    if (def.kind === 'consumable') {
      if ((team.items[id] || 0) >= CONSUMABLE_CAP) return false;
      team.items[id] = (team.items[id] || 0) + 1;
      return true;
    }
    // Class-gated gear: auto-equip to the matching alive member (living preferred).
    const candidates = team.members.filter(m => (!def.cls || m.cls === def.cls));
    if (!candidates.length) return false;
    // Prefer alive with empty slot; else alive; else any.
    const alive = candidates.filter(m => m.hp > 0);
    const pool = alive.length ? alive : candidates;
    const slot = def.kind;
    const empty = pool.filter(m => !m.equipped[slot]);
    const m = (empty[0] || pool[0]);
    return equipItem(m, id);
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
      speed: SPIDER_SPEED,
      attackIdx: 0,
    },
    battle: null,     // { active, enemy, participants, pendingInput, awaitTarget }
    honeyAim: false,
    runOutcome: null,
    logLines: [],
    sceneFade: 1,
    fx: {
      damageNumbers: [], // {ref, text, color, t0, duration, big}
      attacks: [],       // {from, to, color, style, t0, duration}
    },
  };

  function inBattle() { return !!(state.battle && state.battle.active); }

  // ===== FX (damage numbers + attack lines) ================================
  const memberRef = (m) => ({ kind: 'member', idx: team.members.indexOf(m) });
  const enemyRefFor = (enemy) => ({ kind: 'enemy', enemy });
  function spawnDamageNumber(ref, text, color, big) {
    state.fx.damageNumbers.push({ ref, text, color, big: !!big, t0: performance.now(), duration: 950 });
  }
  function spawnAttackFx(from, to, color, style) {
    state.fx.attacks.push({ from, to, color, style: style || 'line', t0: performance.now(), duration: 400 });
  }

  const actionLog = []; // {text, t0}
  function logEvent(msg) {
    state.logLines.push(msg);
    while (state.logLines.length > 20) state.logLines.shift();
    actionLog.push({ text: msg, t0: performance.now() });
    if (actionLog.length > 5) actionLog.shift();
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
      speed: SPIDER_SPEED,
      attackIdx: 0,
    };
    state.battle = null;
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
  const teamAvg      = (key) => team.members.reduce((s, m) => s + m.stats[key], 0) / team.members.length;
  const teamBest     = (key) => team.members.reduce((b, m) => Math.max(b, m.stats[key]), 0);
  const livingMembers = () => team.members.filter(m => m.hp > 0);
  const teamWiped    = () => team.members.every(m => m.hp <= 0);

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

  // ----- Per-member HP / targeting -----------------------------------------
  function damageMember(member, dmg, cause) {
    if (member.hp <= 0) return;
    const barrierIdx = member.statusEffects.findIndex(s => s.type === 'barrier');
    let finalDmg = dmg;
    if (barrierIdx >= 0) {
      finalDmg = Math.ceil(dmg / 2);
      member.statusEffects.splice(barrierIdx, 1);
      logEvent(`🛡 ${member.name}'s barrier softens the blow.`);
    }
    member.hp = Math.max(0, member.hp - finalDmg);
    logEvent(`${cause} hits ${member.name} for ${finalDmg}. (${member.hp}/${member.maxHp})`);
    spawnDamageNumber(memberRef(member), `-${finalDmg}`, 'rgba(255, 120, 120, %A%)', true);
    if (member.hp <= 0) logEvent(`💥 ${member.name} falls!`);
  }
  function healMember(member, amt, cause) {
    if (member.hp <= 0) return `${cause} fails — ${member.name} is down.`;
    const before = member.hp;
    member.hp = Math.min(member.maxHp, member.hp + amt);
    const gained = member.hp - before;
    if (gained > 0) spawnDamageNumber(memberRef(member), `+${gained}`, 'rgba(130, 255, 170, %A%)', false);
    return `✨ ${cause}: ${member.name} +${gained} HP (${member.hp}/${member.maxHp}).`;
  }
  function pickRandomLiving() {
    const alive = livingMembers();
    return alive.length ? alive[Math.floor(Math.random() * alive.length)] : null;
  }
  function pickHighestHp() {
    const alive = livingMembers();
    return alive.length ? alive.reduce((b, m) => m.hp > b.hp ? m : b, alive[0]) : null;
  }

  // ----- Enemy accessors (uniform over spider + ambush monster) ------------
  const getEnemyHp    = (e) => e.kind === 'spider' ? state.spider.hp    : e.ref.hp;
  const getEnemyMaxHp = (e) => e.kind === 'spider' ? state.spider.maxHp : e.ref.maxHp;
  const setEnemyHp    = (e, hp) => { if (e.kind === 'spider') state.spider.hp = hp; else e.ref.hp = hp; };
  const enemyName     = (e) => e.kind === 'spider' ? 'Giant Spider' : e.ref.name;
  const enemyDefeated = (e) => e.kind === 'spider' ? state.spider.defeated : e.ref.defeated;

  function damageEnemy(enemy, dmg, cause) {
    const hp = Math.max(0, getEnemyHp(enemy) - dmg);
    setEnemyHp(enemy, hp);
    let line = `${cause} hits ${enemyName(enemy)} for ${dmg}. (${hp}/${getEnemyMaxHp(enemy)})`;
    spawnDamageNumber(enemyRefFor(enemy), `-${dmg}`, 'rgba(255, 210, 100, %A%)', true);
    if (hp <= 0) {
      if (enemy.kind === 'spider') {
        state.spider.defeated = true;
        state.totalGold += 50;
        line += ` 💥 The giant spider collapses! (+50g)`;
        // Boss drops: one T3 weapon per class, guaranteed.
        const drop = rollSpiderDrop();
        state.totalGold += drop.gold;
        const picked = [];
        for (const id of drop.ids) if (grantItem(id)) picked.push(ITEMS[id].name);
        if (picked.length) line += ` Loot: ${picked.join(', ')} (+${drop.gold}g)`;
      } else {
        enemy.ref.defeated = true;
        state.totalGold += enemy.ref.loot;
        line += ` 💀 ${enemy.ref.name} falls! (+${enemy.ref.loot}g)`;
        const drop = rollMonsterDrop(enemy);
        state.totalGold += drop.gold;
        if (drop.id && grantItem(drop.id)) {
          const rarity = drop.bucket === 'rare' ? '★★★' : drop.bucket === 'uncommon' ? '★★' : '★';
          line += ` Drop: ${rarity} ${ITEMS[drop.id].name} (+${drop.gold}g)`;
        } else if (drop.gold) {
          line += ` (+${drop.gold}g bonus)`;
        }
      }
    }
    return line;
  }
  function damageAllEnemies(dmg, cause) {
    if (!state.battle) return '';
    const lines = [];
    for (const p of state.battle.participants) {
      if (p.kind !== 'enemy' || enemyDefeated(p.enemy)) continue;
      lines.push(damageEnemy(p.enemy, dmg, cause));
    }
    return lines.join('\n');
  }
  function anyEnemyAlive() {
    return !!state.battle && state.battle.participants.some(p => p.kind === 'enemy' && !enemyDefeated(p.enemy));
  }
  function spiderEngagedInBattle() {
    return !!state.battle && state.battle.participants.some(p => p.kind === 'enemy' && p.enemy.kind === 'spider');
  }

  function handleTeamWipe() {
    if (team.items.snail > 0) {
      team.items.snail--;
      for (const m of team.members) m.hp = Math.max(m.hp, Math.ceil(m.maxHp / 3));
      dropGemIfCarrying();
      const bs = BASE_SPOKES[Math.floor(Math.random() * BASE_SPOKES.length)];
      team.ring = RINGS; team.spoke = bs;
      endBattle('snail');
      logEvent(`🐌 Snail drags the team to base (revived, ~${Math.ceil(team.members[0].maxHp/3)} HP each).`);
      return true;
    }
    dropGemIfCarrying();
    logEvent(`🕸 The team is cocooned!`);
    endRun(false);
    return false;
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
  function endRun(won) {
    state.runOutcome = won ? 'won' : 'lost';
    state.battle = null;
    updateHUD();
    showBanner(won);
    setTimeout(() => {
      state.run++;
      startNewRun(false);
    }, 2400);
  }

  // ===== Battle engine (ATB) ===============================================
  function startBattle(enemy) {
    const participants = [];
    for (let i = 0; i < team.members.length; i++) {
      const m = team.members[i];
      if (m.hp <= 0) continue;
      participants.push({ kind: 'member', idx: i, speed: m.speed, gauge: 0 });
    }
    const speed = enemy.kind === 'spider' ? SPIDER_SPEED : MONSTER_SPEED;
    participants.push({ kind: 'enemy', enemy, speed, gauge: 0 });
    state.battle = { active: true, participants, pendingInput: null, awaitTarget: null };
    logEvent(`⚔ ${enemyName(enemy)} engaged!`);
    renderTeamPanel(); updateHUD();
    advanceBattle();
  }

  function joinSpiderToBattle() {
    if (!state.battle || !state.battle.active) return;
    if (spiderEngagedInBattle()) return;
    state.battle.participants.push({ kind: 'enemy', enemy: { kind: 'spider' }, speed: SPIDER_SPEED, gauge: 0 });
    logEvent(`🕷 The giant spider arrives — she joins the fight!`);
  }

  function removeDeadFromBattle() {
    if (!state.battle) return;
    state.battle.participants = state.battle.participants.filter(p => {
      if (p.kind === 'member') return team.members[p.idx].hp > 0;
      if (p.kind === 'enemy')  return !enemyDefeated(p.enemy);
      return true;
    });
  }

  function endBattle(/*reason*/) {
    state.battle = null;
    renderTeamPanel(); updateHUD(); updateActionBar();
  }

  function advanceBattle() {
    if (!state.battle || !state.battle.active) return;
    removeDeadFromBattle();
    if (teamWiped()) { handleTeamWipe(); return; }
    if (!anyEnemyAlive()) { logEvent(`✅ Battle won.`); endBattle('won'); return; }

    const ps = state.battle.participants;
    let bestP = null, bestTime = Infinity;
    for (const p of ps) {
      const t = p.gauge >= ATB_THRESHOLD ? 0 : (ATB_THRESHOLD - p.gauge) / p.speed;
      if (t < bestTime || (t === bestTime && bestP && p.speed > bestP.speed)) {
        bestTime = t; bestP = p;
      }
    }
    if (!bestP) { endBattle('dry'); return; }
    if (bestTime > 0) for (const p of ps) p.gauge += p.speed * bestTime;

    if (bestP.kind === 'member') {
      // Tick this member's cooldowns at the start of their turn
      const m = team.members[bestP.idx];
      for (const k of Object.keys(m.cooldowns)) {
        if (m.cooldowns[k] > 0) m.cooldowns[k]--;
        if (m.cooldowns[k] <= 0) delete m.cooldowns[k];
      }
      state.battle.pendingInput = bestP;
      state.battle.awaitTarget = null;
      renderTeamPanel(); updateHUD(); updateActionBar();
    } else {
      state.battle.pendingInput = null;
      updateActionBar();
      setTimeout(() => enemyAct(bestP), 450);
    }
  }

  function consumeGauge(actor) {
    actor.gauge -= ATB_THRESHOLD;
    if (actor.gauge < 0) actor.gauge = 0;
  }

  function afterBattleAction(actor) {
    consumeGauge(actor);
    advanceGlobalTurn({ duringBattle: true });
    if (!state.battle || !state.battle.active) return;
    advanceBattle();
  }

  function enemyAct(actor) {
    if (!state.battle || !state.battle.active) return;
    const e = actor.enemy;
    if (enemyDefeated(e)) { afterBattleAction(actor); return; }
    if (e.kind === 'spider') {
      const sk = SPIDER_SKILLS[state.spider.attackIdx % SPIDER_SKILLS.length];
      state.spider.attackIdx++;
      logEvent(`🕷 Spider uses ${sk.name}!`);
      applySpiderSkill(sk);
    } else {
      const target = pickRandomLiving();
      if (target) {
        spawnAttackFx(enemyRefFor(e), memberRef(target), 'rgba(255, 110, 100, %A%)', 'line');
        damageMember(target, e.ref.dmg, `🐾 ${e.ref.name}`);
      }
    }
    renderTeamPanel(); updateHUD();
    if (teamWiped()) { handleTeamWipe(); return; }
    afterBattleAction(actor);
  }

  function applySpiderSkill(sk) {
    const spiderFrom = enemyRefFor({ kind: 'spider' });
    if (sk.target === 'all') {
      spawnAttackFx(spiderFrom, null, 'rgba(255, 80, 80, %A%)', 'aoe');
      for (const m of team.members) {
        if (m.hp > 0) {
          spawnAttackFx(spiderFrom, memberRef(m), 'rgba(255, 100, 100, %A%)', 'line');
          damageMember(m, sk.dmg, `🕷 ${sk.name}`);
        }
      }
    } else if (sk.target === 'highestHp') {
      const t = pickHighestHp();
      if (t) {
        spawnAttackFx(spiderFrom, memberRef(t), 'rgba(200, 80, 220, %A%)', 'line');
        damageMember(t, sk.dmg, `🕷 ${sk.name}`);
      }
    } else {
      const t = pickRandomLiving();
      if (t) {
        spawnAttackFx(spiderFrom, memberRef(t), 'rgba(255, 80, 80, %A%)', 'line');
        damageMember(t, sk.dmg, `🕷 ${sk.name}`);
      }
    }
  }

  // ===== Player actions ====================================================
  function performSkill(skillId, targetRef) {
    if (!state.battle || !state.battle.pendingInput) return;
    const actor = state.battle.pendingInput;
    if (actor.kind !== 'member') return;
    const member = team.members[actor.idx];
    const skill = SKILLS[skillId];
    if (!skill) return;
    if ((member.cooldowns[skillId] || 0) > 0) return;

    let target = null;
    if (skill.target === 'enemy') {
      if (targetRef && targetRef.kind === 'enemy') target = targetRef.enemy;
      else {
        const p = state.battle.participants.find(pp => pp.kind === 'enemy' && !enemyDefeated(pp.enemy));
        target = p ? p.enemy : null;
      }
      if (!target) return;
    } else if (skill.target === 'ally') {
      target = targetRef || member;
      if (!target || target.hp <= 0) return;
    } else if (skill.target === 'allEnemies') {
      target = null;
    }

    const lines = skill.execute(member, target);
    if (lines) for (const part of String(lines).split('\n')) if (part) logEvent(part);
    const cdMod = skillParam(member, `${skillId}_cd`) || 0;
    const cd = Math.max(1, skill.cooldown + cdMod);
    if (skill.cooldown > 0) member.cooldowns[skillId] = cd + 1;

    renderTeamPanel(); updateHUD();
    state.battle.pendingInput = null;
    state.battle.awaitTarget = null;
    if (!anyEnemyAlive()) { logEvent(`✅ Battle won.`); endBattle('won'); afterBattleAction(actor); return; }
    afterBattleAction(actor);
  }

  function performRun() {
    if (!state.battle || !state.battle.active) return;
    const actor = state.battle.pendingInput;
    if (!actor || actor.kind !== 'member') return;
    state.battle.pendingInput = null;
    state.battle.awaitTarget = null;
    const success = Math.random() < RUN_SUCCESS;
    if (success) {
      const adj = adjacentNodes({ ring: team.ring, spoke: team.spoke });
      const pick = adj[Math.floor(Math.random() * adj.length)];
      team.ring = pick.ring; team.spoke = pick.spoke;
      state.sceneFade = 0;
      logEvent(`🏃 Run succeeded — team scrambles to a nearby strand.`);
      endBattle('fled');
      advanceGlobalTurn({ duringBattle: false });
      return;
    }
    logEvent(`🏃 Run failed — the enemy surges in for a free hit!`);
    consumeGauge(actor);
    const enemyP = state.battle.participants.find(p => p.kind === 'enemy' && !enemyDefeated(p.enemy));
    if (enemyP) {
      const e = enemyP.enemy;
      if (e.kind === 'spider') {
        const sk = SPIDER_SKILLS[state.spider.attackIdx % SPIDER_SKILLS.length];
        state.spider.attackIdx++;
        logEvent(`🕷 Spider uses ${sk.name}!`);
        applySpiderSkill(sk);
      } else {
        const t = pickRandomLiving();
        if (t) {
          spawnAttackFx(enemyRefFor(e), memberRef(t), 'rgba(255, 110, 100, %A%)', 'line');
          damageMember(t, e.ref.dmg, `🐾 ${e.ref.name}`);
        }
      }
      renderTeamPanel(); updateHUD();
      if (teamWiped()) { handleTeamWipe(); return; }
    }
    advanceGlobalTurn({ duringBattle: true });
    if (state.battle && state.battle.active) advanceBattle();
  }

  function performMove(target) {
    if (state.runOutcome || inBattle()) return;
    if (!isAdjacent({ ring: team.ring, spoke: team.spoke }, target)) return;
    // Overworld flee past an ambush (no Fight yet): agility check, parting shot on fail
    const nd = currentND();
    if (nd && nd.type === 'monster' && !nd.defeated) {
      const roll = Math.random() * 12;
      const success = roll < (teamAvg('agility') + (team.items.shoes > 0 ? 3 : 0));
      if (!success) {
        const t = pickRandomLiving();
        if (t) damageMember(t, nd.dmg, `🐾 The ${nd.name}`);
        if (teamWiped()) { handleTeamWipe(); return; }
        logEvent(`🏃 Breaking away from the ${nd.name}...`);
      } else {
        logEvent(`🏃 Slipped past the ${nd.name}.`);
      }
    }
    team.ring = target.ring; team.spoke = target.spoke;
    const shoesBonus = team.items.shoes > 0 ? 3 : 0;
    const silent = Math.random() * 12 < (teamAvg('agility') + shoesBonus - 2);
    if (!silent) {
      const ttl = team.items.shoes > 0 ? Math.max(1, VIBRATION_TTL - 1) : VIBRATION_TTL;
      pushVibration(target, 1, ttl);
    }
    state.sceneFade = 0;
    tryPickupTreasure();
    hubInteractions();
    if (state.runOutcome) return;
    advanceGlobalTurn({ duringBattle: false });
  }

  function performWait() {
    if (state.runOutcome || inBattle()) return;
    logEvent(`… The team holds still, listening.`);
    advanceGlobalTurn({ duringBattle: false });
  }

  function performFight() {
    if (state.runOutcome || inBattle()) return;
    const nd = currentND();
    if (!nd || nd.type !== 'monster' || nd.defeated) return;
    startBattle({ kind: 'monster', ref: nd });
  }

  function performBuy(itemKey) {
    if (state.runOutcome || inBattle()) return;
    const nd = currentND();
    if (!nd || nd.type !== 'shop') return;
    const def = ITEMS[itemKey];
    if (!def) return;
    const price = def.price;
    if (!nd.stock[itemKey] || nd.stock[itemKey] <= 0) return;
    if (state.totalGold < price) { logEvent(`Not enough gold for ${def.glyph}.`); return; }
    if (!grantItem(itemKey)) {
      logEvent(`Can't equip ${def.name} (no valid member or stat cap reached).`);
      return;
    }
    state.totalGold -= price;
    nd.stock[itemKey]--;
    logEvent(`🛒 Bought ${def.glyph} ${def.name} (−${price}g).`);
    renderTeamPanel(); updateHUD(); updateActionBar();
  }

  function performRest() {
    if (state.runOutcome || inBattle()) return;
    const nd = currentND();
    const allowed = nd && (nd.type === 'village' || nd.type === 'base');
    if (!allowed) return;
    let totalHealed = 0;
    for (const m of team.members) {
      const before = m.hp;
      m.hp = m.maxHp;
      totalHealed += m.hp - before;
    }
    if (nd.type === 'village') nd.rested = true;
    logEvent(`🔥 Rested${totalHealed ? ` (+${totalHealed} HP total)` : ''}.`);
    pushVibration({ ring: team.ring, spoke: team.spoke }, 1, VIBRATION_TTL);
    renderTeamPanel();
    advanceGlobalTurn({ duringBattle: false });
  }

  function performEscape() {
    if (state.runOutcome || inBattle()) return;
    if (team.carrying !== 'main') return;
    if (!(team.ring === RINGS && BASE_SPOKES.includes(team.spoke))) return;
    state.totalGold += 100;
    logEvent(`🏆 The team escapes with the gem! (+100g)`);
    endRun(true);
  }

  function performHoney(target) {
    if (state.runOutcome) return;
    if (team.items.honey <= 0) return;
    const actor = inBattle() ? state.battle.pendingInput : null;
    if (inBattle() && (!actor || actor.kind !== 'member')) return;
    team.items.honey--;
    pushVibration(target, HONEY_STRENGTH, HONEY_TTL);
    if (inBattle() && spiderEngagedInBattle() && !state.spider.defeated) {
      state.battle.participants = state.battle.participants.filter(p => !(p.kind === 'enemy' && p.enemy.kind === 'spider'));
      logEvent(`🦋 Honey draws the spider away — she retreats.`);
    } else {
      logEvent(`🦋 Honey hurled — the spider will chase.`);
    }
    state.honeyAim = false;
    updateAimBar();
    renderTeamPanel();
    if (actor) {
      consumeGauge(actor);
      advanceGlobalTurn({ duringBattle: true });
      if (inBattle()) {
        if (!anyEnemyAlive()) { endBattle('honey'); return; }
        advanceBattle();
      }
    } else {
      advanceGlobalTurn({ duringBattle: false });
    }
  }

  // ===== Turn advancement (global + spider overworld) =======================
  function advanceGlobalTurn(/*opts*/) {
    state.globalTurn++;
    decayVibrations();
    const spiderInBattle = spiderEngagedInBattle();
    if (!state.spider.defeated && !spiderInBattle && state.globalTurn % SPIDER_EVERY === 0) {
      doSpiderOverworldMove();
    }
    checkEngagement();
    if (!inBattle()) finalizeTurn();
  }

  function checkEngagement() {
    if (state.spider.defeated || state.runOutcome) return;
    if (!sameNode({ ring: team.ring, spoke: team.spoke }, state.spider)) return;
    if (inBattle()) joinSpiderToBattle();
    else startBattle({ kind: 'spider' });
  }

  function finalizeTurn() {
    renderTeamPanel();
    updateHUD();
    updateActionBar();
  }

  function doSpiderOverworldMove() {
    if (state.vibrations.length === 0) return;
    const dFromSp = bfsFrom(state.spider);
    let target = null, bestScore = -Infinity;
    for (const v of state.vibrations) {
      const d = dFromSp.get(nodeKey(v));
      if (d === undefined) continue;
      const score = v.strength * 2 - d;
      if (score > bestScore) { bestScore = score; target = v; }
    }
    if (!target || dFromSp.get(nodeKey(target)) === 0) return;
    const dFromTgt = bfsFrom(target);
    let bestAdj = null, bestD = Infinity;
    for (const a of adjacentNodes(state.spider)) {
      const d = dFromTgt.get(nodeKey(a));
      if (d !== undefined && d < bestD) { bestD = d; bestAdj = a; }
    }
    if (!bestAdj) return;
    state.spider.ring = bestAdj.ring;
    state.spider.spoke = bestAdj.spoke;
    logEvent(`🕷 The spider lurches ${bestAdj.ring === 0 ? 'home to the hub' : 'along the silk'}.`);
  }

  // ===== Scene rendering (left) ============================================
  // Stars for parallax-like void background (used in hub/monster scenes).
  const stars = [];
  for (let i = 0; i < 120; i++) {
    stars.push({ x: Math.random(), y: Math.random() * 0.65, p: Math.random() * Math.PI * 2, s: 0.4 + Math.random() * 1.1 });
  }

  // ===== Art assets ========================================================
  // Painted backdrops + portraits generated via Stability AI. Each image is
  // preloaded; scenes fall back to primitive gradients until the image is ready.
  function loadImg(src) {
    const img = new Image();
    img.src = src;
    return img;
  }
  const ART = {
    hub:      loadImg('art/scene_hub.png'),
    base:     loadImg('art/scene_base.png'),
    village:  loadImg('art/scene_village.png'),
    shop:     loadImg('art/scene_base.png'),
    monster:  loadImg('art/scene_monster.png'),
    treasure: loadImg('art/scene_treasure.png'),
    empty:    loadImg('art/scene_empty.png'),
    fighter:  loadImg('art/portrait_fighter.png'),
    magician: loadImg('art/portrait_magician.png'),
    healer:   loadImg('art/portrait_healer.png'),
    spider:   loadImg('art/portrait_spider.png'),
    cocooned: loadImg('art/banner_cocooned.png'),
  };
  // Cover-fit a loaded image to the left canvas above groundY. Returns true on draw.
  function paintBg(img, groundY) {
    if (!img || !img.complete || !img.naturalWidth) return false;
    const w = canvas.clientWidth, h = groundY != null ? groundY : canvas.clientHeight;
    const ir = img.naturalWidth / img.naturalHeight;
    const cr = w / h;
    let dw, dh, dx, dy;
    if (ir > cr) { dh = h; dw = h * ir; dx = (w - dw) / 2; dy = 0; }
    else         { dw = w; dh = w / ir; dx = 0;            dy = (h - dh) / 2; }
    ctx.drawImage(img, dx, dy, dw, dh);
    return true;
  }

  // Full-body character/monster sprites. PNGs are already alpha-masked (rembg
  // via Python), so we just preload and draw.
  const SPRITES = { fighter: null, magician: null, healer: null, spider: null, bigspider: null };
  function initSprite(key, src) {
    const img = loadImg(src);
    const ready = () => { if (img.naturalWidth) SPRITES[key] = img; };
    if (img.complete) ready();
    else img.addEventListener('load', ready);
  }
  initSprite('fighter',   'art/sprite_fighter.png');
  initSprite('magician',  'art/sprite_magician.png');
  initSprite('healer',    'art/sprite_healer.png');
  initSprite('spider',    'art/sprite_spider.png');
  initSprite('bigspider', 'art/sprite_bigspider.png');

  // Draw a sprite with its feet at (cx, footY), at a target height in px.
  function drawSprite(sprite, cx, footY, targetH) {
    if (!sprite) return false;
    const iw = sprite.naturalWidth || sprite.width;
    const ih = sprite.naturalHeight || sprite.height;
    if (!iw || !ih) return false;
    const h = targetH, w = targetH * (iw / ih);
    ctx.drawImage(sprite, cx - w / 2, footY - h, w, h);
    return true;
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
    if (!paintBg(ART.hub, h)) {
      // Cave walls (radial gradient)
      const bg = ctx.createRadialGradient(w * 0.5, h * 0.4, 40, w * 0.5, h * 0.4, Math.max(w, h));
      bg.addColorStop(0, 'rgba(80, 12, 24, 0.95)');
      bg.addColorStop(0.5, 'rgba(40, 8, 18, 0.95)');
      bg.addColorStop(1, 'rgba(10, 3, 8, 1)');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    }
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
    if (!paintBg(ART.base, groundY)) {
      // Sky
      const sky = ctx.createLinearGradient(0, 0, 0, groundY);
      sky.addColorStop(0, 'rgba(14, 22, 40, 1)');
      sky.addColorStop(1, 'rgba(40, 48, 60, 0.9)');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, w, groundY);
      drawStarfield(1);
    }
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
    if (!paintBg(ART.village, groundY)) {
      // Sky (twilight purple)
      const sky = ctx.createLinearGradient(0, 0, 0, groundY);
      sky.addColorStop(0, 'rgba(34, 22, 46, 1)');
      sky.addColorStop(1, 'rgba(55, 30, 55, 0.95)');
      ctx.fillStyle = sky; ctx.fillRect(0, 0, w, groundY);
      drawBackdropSilk();
    }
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
    if (!paintBg(ART.shop, groundY)) {
      // Warm shop backdrop
      const bg = ctx.createLinearGradient(0, 0, 0, groundY);
      bg.addColorStop(0, 'rgba(60, 40, 35, 1)');
      bg.addColorStop(1, 'rgba(40, 22, 22, 0.95)');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, groundY);
    }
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
    if (!paintBg(ART.monster, groundY)) {
      // Ominous backdrop
      const bg = ctx.createRadialGradient(w * 0.7, h * 0.35, 20, w * 0.5, h * 0.5, Math.max(w, h));
      bg.addColorStop(0, 'rgba(70, 20, 30, 0.95)');
      bg.addColorStop(0.5, 'rgba(30, 10, 20, 0.98)');
      bg.addColorStop(1, 'rgba(6, 2, 8, 1)');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, groundY);
      drawBackdropSilk();
    }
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
    ctx.ellipse(cx + sway, footY + 4, 60, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    // Real monster art takes priority over the procedural variant silhouettes.
    if (drawSprite(SPRITES.spider, cx + sway, footY, 220)) {
      // Draw HP bar and skip the legacy variant shapes.
      const barW = 80, barY = footY - 220 - 10;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      ctx.fillRect(cx - barW/2, barY, barW, 4);
      ctx.fillStyle = 'rgba(220, 70, 70, 0.9)';
      ctx.fillRect(cx - barW/2, barY, barW * hpPct, 4);
      ctx.font = '10px -apple-system, system-ui';
      ctx.fillStyle = 'rgba(255, 220, 220, 0.9)';
      ctx.textAlign = 'center';
      ctx.fillText(`${nd.name}  ${nd.hp}/${nd.maxHp}`, cx, barY - 4);
      ctx.textAlign = 'start';
      return;
    }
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
    if (!paintBg(ART.treasure, groundY)) {
      const bg = ctx.createLinearGradient(0, 0, 0, groundY);
      bg.addColorStop(0, 'rgba(24, 22, 36, 1)');
      bg.addColorStop(1, 'rgba(40, 30, 30, 0.95)');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, groundY);
      drawBackdropSilk();
    }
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
    if (!paintBg(ART.empty, groundY)) {
      const bg = ctx.createLinearGradient(0, 0, 0, groundY);
      bg.addColorStop(0, 'rgba(14, 16, 26, 1)');
      bg.addColorStop(1, 'rgba(20, 22, 32, 0.95)');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, w, groundY);
      drawBackdropSilk();
    }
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
    const bob = Math.sin(t * 1.2) * 2;
    // Big spider = 4× character height (192 * 4 = 768).
    if (!drawSprite(SPRITES.bigspider, cx, footY + bob, 768)) {
      // Fallback: procedural spider if sprite not yet keyed
      const R = 28;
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
      const eyePulse = 0.7 + 0.3 * Math.sin(t * 4);
      ctx.fillStyle = `rgba(255, 70, 70, ${eyePulse})`;
      for (const [dx, dy, rr] of [[-7, -R*0.7, 2.3], [7, -R*0.7, 2.3], [-3, -R*0.5, 1.4], [3, -R*0.5, 1.4]]) {
        ctx.beginPath(); ctx.arc(cx + dx, bodyY + dy, rr, 0, Math.PI * 2); ctx.fill();
      }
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
    drawFxAttacks();
    drawFxDamageNumbers();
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
    if (inBattle()) {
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
    const spacing = 100;
    const activeIdx = state.battle && state.battle.pendingInput && state.battle.pendingInput.kind === 'member'
      ? state.battle.pendingInput.idx : -1;
    for (let i = 0; i < team.members.length; i++) {
      const m = team.members[i];
      const offsetX = (i - 1) * spacing;
      const bob = Math.sin(t * 1.7 + i * 1.2) * 1.2;
      if (m.hp <= 0) {
        // Down: grey silhouette
        drawFigure(cx + offsetX, groundY + bob, [0.35, 0.35, 0.4], t * 1.7 + i, 1.0);
        ctx.fillStyle = 'rgba(255, 80, 80, 0.85)';
        ctx.font = '10px -apple-system, system-ui'; ctx.textAlign = 'center';
        ctx.fillText('✕', cx + offsetX, groundY - 28);
        ctx.textAlign = 'start';
      } else if (!drawSprite(SPRITES[m.cls], cx + offsetX, groundY + bob, 192)) {
        drawFigure(cx + offsetX, groundY + bob, m.color, t * 1.7 + i, 1.2);
      }
      // Active turn marker
      if (i === activeIdx) {
        const pulse = 0.55 + 0.45 * Math.sin(t * 6);
        ctx.strokeStyle = `rgba(255, 230, 120, ${pulse})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cx + offsetX, groundY - 14, 20, 0, Math.PI * 2); ctx.stroke();
      }
      // Barrier halo
      if (m.statusEffects.some(s => s.type === 'barrier')) {
        ctx.strokeStyle = 'rgba(140, 200, 255, 0.75)';
        ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(cx + offsetX, groundY - 14, 24, 0, Math.PI * 2); ctx.stroke();
      }
    }
  }

  function drawSceneFade() {
    if (state.sceneFade >= 1) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    ctx.fillStyle = `rgba(0, 0, 0, ${1 - state.sceneFade})`;
    ctx.fillRect(0, 0, w, h);
  }

  // Screen position of an FX target (member or enemy).
  function getEntityScreenPos(ref) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const groundY = h - 140;
    if (!ref) return [w * 0.5, groundY - 30];
    if (ref.kind === 'member') {
      const spacing = 22;
      return [w * 0.34 + (ref.idx - 1) * spacing, groundY - 16];
    }
    if (ref.kind === 'enemy') {
      if (ref.enemy && ref.enemy.kind === 'spider') return [w * 0.72, groundY - 44];
      return [w * 0.68, groundY - 28];
    }
    return [w * 0.5, groundY - 30];
  }

  function applyAlpha(tpl, a) {
    return tpl.replace('%A%', a.toFixed(3));
  }

  function drawFxAttacks() {
    const now = performance.now();
    state.fx.attacks = state.fx.attacks.filter(fx => now - fx.t0 < fx.duration);
    for (const fx of state.fx.attacks) {
      const age = (now - fx.t0) / fx.duration; // 0..1
      const alpha = 1 - age;
      if (fx.style === 'heal') {
        const [tx, ty] = getEntityScreenPos(fx.to);
        ctx.strokeStyle = applyAlpha(fx.color, alpha);
        ctx.lineWidth = 2;
        for (let i = 0; i < 5; i++) {
          const a = i * Math.PI * 0.4 + age * Math.PI * 2;
          const rr = 20 + age * 8;
          ctx.beginPath();
          ctx.arc(tx, ty - 4, rr, a, a + 0.6);
          ctx.stroke();
        }
        // Inner glow
        const grd = ctx.createRadialGradient(tx, ty - 4, 0, tx, ty - 4, 30);
        grd.addColorStop(0, applyAlpha(fx.color, alpha * 0.8));
        grd.addColorStop(1, applyAlpha(fx.color, 0));
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(tx, ty - 4, 30, 0, Math.PI * 2); ctx.fill();
      } else if (fx.style === 'shield') {
        const [tx, ty] = getEntityScreenPos(fx.to);
        ctx.strokeStyle = applyAlpha(fx.color, alpha);
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(tx, ty - 8, 22 + age * 14, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.arc(tx, ty - 8, 12 + age * 6, 0, Math.PI * 2); ctx.stroke();
      } else if (fx.style === 'aoe') {
        const [cx, cy] = getEntityScreenPos(fx.from);
        ctx.strokeStyle = applyAlpha(fx.color, alpha);
        ctx.lineWidth = 3;
        const r = 20 + age * 70;
        ctx.beginPath(); ctx.arc(cx, cy - 6, r, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = applyAlpha(fx.color, alpha * 0.5);
        ctx.beginPath(); ctx.arc(cx, cy - 6, r * 0.6, 0, Math.PI * 2); ctx.stroke();
      } else {
        // 'line' — projectile-style beam from attacker to target
        const [fx1, fy1] = getEntityScreenPos(fx.from);
        const [fx2, fy2] = getEntityScreenPos(fx.to);
        const ay1 = fy1 - 14, ay2 = fy2 - 14;
        ctx.strokeStyle = applyAlpha(fx.color, alpha);
        ctx.lineWidth = 3 - age * 1.5;
        ctx.beginPath();
        ctx.moveTo(fx1, ay1); ctx.lineTo(fx2, ay2);
        ctx.stroke();
        // Impact flash at target
        const flashR = 10 + age * 18;
        const grd = ctx.createRadialGradient(fx2, ay2, 0, fx2, ay2, flashR);
        grd.addColorStop(0, applyAlpha(fx.color, alpha * 0.9));
        grd.addColorStop(1, applyAlpha(fx.color, 0));
        ctx.fillStyle = grd;
        ctx.beginPath(); ctx.arc(fx2, ay2, flashR, 0, Math.PI * 2); ctx.fill();
      }
    }
  }

  function drawFxDamageNumbers() {
    const now = performance.now();
    state.fx.damageNumbers = state.fx.damageNumbers.filter(d => now - d.t0 < d.duration);
    for (const d of state.fx.damageNumbers) {
      const age = (now - d.t0) / d.duration; // 0..1
      const alpha = age < 0.7 ? 1 : Math.max(0, 1 - (age - 0.7) / 0.3);
      const [ex, ey] = getEntityScreenPos(d.ref);
      const yOffset = 42 + age * 40;
      const size = d.big ? 20 : 15;
      ctx.font = `bold ${size}px -apple-system, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.strokeStyle = `rgba(0, 0, 0, ${alpha})`;
      ctx.lineWidth = 3.5;
      ctx.strokeText(d.text, ex, ey - yOffset);
      ctx.fillStyle = applyAlpha(d.color, alpha);
      ctx.fillText(d.text, ex, ey - yOffset);
      ctx.textAlign = 'start';
    }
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
  const actionTextEl = document.getElementById('actionText');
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
    let spiderText;
    if (state.spider.defeated) {
      spiderText = 'Spider slain';
    } else if (inBattle() && spiderEngagedInBattle()) {
      spiderText = `Spider ${state.spider.hp}/${state.spider.maxHp} · ENGAGED`;
    } else {
      spiderText = `Spider ${state.spider.hp}/${state.spider.maxHp} · speed ${SPIDER_SPEED}`;
    }
    hudSpider.innerHTML = `<span class="face"></span><span>${spiderText}</span>`;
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
    const activeIdx = state.battle && state.battle.pendingInput && state.battle.pendingInput.kind === 'member'
      ? state.battle.pendingInput.idx : -1;
    const members = team.members.map((m, i) => {
      const [r, g, b] = m.color.map(v => Math.round(v * 255));
      const hpPct = Math.max(0, m.hp) / m.maxHp * 100;
      const hpCls = m.hp <= 0 ? 'down' : (hpPct > 60 ? '' : (hpPct > 30 ? 'mid' : 'lo'));
      const activeTag = (i === activeIdx) ? `<span class="turn">▶ TURN</span>` : '';
      const downTag   = (m.hp <= 0) ? `<span class="down">DOWN</span>` : '';
      const barrier = m.statusEffects.some(s => s.type === 'barrier') ? `<span class="status">🛡</span>` : '';
      const portraitSrc = `art/portrait_${m.cls}.png`;
      const gearBits = ['weapon', 'body', 'trinket'].map(slot => {
        const id = m.equipped && m.equipped[slot];
        if (!id) return `<span class="gear empty">${slot[0].toUpperCase()}</span>`;
        const def = ITEMS[id];
        return `<span class="gear" title="${def.name}">${def.glyph}</span>`;
      }).join('');
      const statDeltas = ['str','agi','wis'].map(k => {
        const d = statDelta(m, k);
        return d ? ` <span class="gd">${d>0?'+':''}${d}</span>` : '';
      });
      return `
        <div class="member ${i === activeIdx ? 'active' : ''} ${m.hp <= 0 ? 'dead' : ''}">
          <div class="portrait" style="border-color:rgb(${r},${g},${b});box-shadow:0 0 8px rgba(${r},${g},${b},0.55)">
            <img src="${portraitSrc}" alt="${m.role}">
          </div>
          <div class="mbody">
            <div class="nm">${m.name} ${activeTag}${downTag}${barrier}</div>
            <div class="rl">${m.role} · spd ${m.speed}</div>
            <div class="mhprow">
              <div class="mhpbar"><div class="mhpfill ${hpCls}" style="width:${hpPct}%"></div></div>
              <div class="mhptext">${Math.max(0, m.hp)}/${m.maxHp}</div>
            </div>
            <div class="st">STR ${m.stats.strength}${statDeltas[0]} · AGI ${m.stats.agility}${statDeltas[1]} · WIS ${m.stats.wisdom}${statDeltas[2]}</div>
            <div class="gear-row">${gearBits}</div>
          </div>
        </div>`;
    }).join('');
    const pill = (key) => {
      const n = team.items[key] || 0;
      const def = ITEMS[key];
      return `<span class="pill${n === 0 ? ' zero' : ''}" title="${def.name}">${def.glyph} ${n}</span>`;
    };
    teamEl.innerHTML = `
      <div class="hdr"><span>Party</span><span>${livingMembers().length}/3 alive</span></div>
      ${members}
      <div class="items">
        ${CONSUMABLE_IDS.map(pill).join('')}
      </div>`;
  }

  // Action-text ticker: fade recent lines near the top-center of the scene.
  let lastActionHtml = '';
  function tickActionText() {
    const now = performance.now();
    // Prune expired
    while (actionLog.length && now - actionLog[0].t0 > 3200) actionLog.shift();
    let html = '';
    // Render newest first; CSS uses flex column-reverse, so DOM order = oldest→newest
    for (let i = 0; i < actionLog.length; i++) {
      const a = actionLog[i];
      const age = now - a.t0;
      // Fade begins at 1800ms, done at 3200ms
      const alpha = age < 1800 ? 1 : Math.max(0, 1 - (age - 1800) / 1400);
      const isLatest = i === actionLog.length - 1;
      html += `<div class="action-line${isLatest ? ' latest' : ''}" style="opacity:${alpha.toFixed(2)}">${a.text}</div>`;
    }
    if (html !== lastActionHtml) {
      actionTextEl.innerHTML = html;
      lastActionHtml = html;
    }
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

  // Contextual action bar.
  function updateActionBar() {
    actionsEl.innerHTML = '';
    if (!team || state.runOutcome) return;

    if (inBattle()) {
      renderBattleActions();
      return;
    }

    const nd = currentND();

    // Universal out-of-battle: Wait + Honey aim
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

    if (!nd) return;
    switch (nd.type) {
      case 'shop': {
        // Order stock: consumables first, then gear by tier/price.
        const stockIds = Object.keys(nd.stock).filter(k => nd.stock[k] > 0);
        stockIds.sort((a, b) => {
          const A = ITEMS[a], B = ITEMS[b];
          const ka = A.kind === 'consumable' ? 0 : 1;
          const kb = B.kind === 'consumable' ? 0 : 1;
          if (ka !== kb) return ka - kb;
          return A.price - B.price;
        });
        for (const key of stockIds) {
          const def = ITEMS[key];
          const label = `${def.glyph} ${def.name} · ${def.price}g ×${nd.stock[key]}`;
          const disabled = state.totalGold < def.price
            || (def.cls && !team.members.some(m => m.cls === def.cls && m.hp > 0));
          const btn = makeBtn(label, () => performBuy(key), disabled);
          btn.classList.add('shop');
          if (def.cls) btn.title = `${def.name} · ${def.cls} only`;
          actionsEl.append(btn);
        }
        break;
      }
      case 'village':
      case 'base': {
        const allFull = team.members.every(m => m.hp === m.maxHp);
        actionsEl.append(makeBtn('🔥 Rest (full HP)', performRest, allFull));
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
    }
  }

  function renderBattleActions() {
    const pending = state.battle.pendingInput;
    if (!pending || pending.kind !== 'member') {
      const label = document.createElement('div');
      label.className = 'battle-wait';
      label.textContent = '… enemy acting';
      actionsEl.append(label);
      return;
    }
    const member = team.members[pending.idx];

    // Ally target selection mode
    if (state.battle.awaitTarget) {
      const { skillId } = state.battle.awaitTarget;
      const sk = SKILLS[skillId];
      const label = document.createElement('div');
      label.className = 'battle-label';
      label.textContent = `${sk.name}: pick ally →`;
      actionsEl.append(label);
      for (const ally of team.members) {
        if (ally.hp <= 0) continue;
        const btn = makeBtn(`${ally.name} (${ally.hp}/${ally.maxHp})`, () => performSkill(skillId, ally));
        btn.classList.add('ally');
        actionsEl.append(btn);
      }
      const cancel = makeBtn('Cancel', () => { state.battle.awaitTarget = null; updateActionBar(); });
      actionsEl.append(cancel);
      return;
    }

    // Header: whose turn
    const hdr = document.createElement('div');
    hdr.className = 'battle-label';
    hdr.textContent = `${member.name} (${member.role})`;
    actionsEl.append(hdr);

    // Skill buttons
    const cls = CLASSES[member.cls];
    for (const skillId of cls.skills) {
      const sk = SKILLS[skillId];
      const cd = member.cooldowns[skillId] || 0;
      const desc = sk.describe ? sk.describe(member) : '';
      const label = cd > 0 ? `${sk.glyph} ${sk.name} · CD ${cd}` : `${sk.glyph} ${sk.name}`;
      const btn = makeBtn(label, () => {
        if (sk.target === 'ally') {
          state.battle.awaitTarget = { skillId, actorIdx: pending.idx };
          updateActionBar();
        } else {
          performSkill(skillId);
        }
      }, cd > 0);
      btn.title = desc;
      btn.classList.add('skill');
      if (sk.target === 'ally') btn.classList.add('ally');
      else btn.classList.add('attack');
      actionsEl.append(btn);
    }

    // Run
    const runBtn = makeBtn(`🏃 Run (30%)`, performRun);
    runBtn.classList.add('run');
    actionsEl.append(runBtn);

    // Honey still available in battle
    if (team.items.honey > 0) {
      const honeyBtn = makeBtn(
        `🦋 Honey (${team.items.honey})`,
        () => {
          state.honeyAim = !state.honeyAim;
          updateAimBar(); updateActionBar();
        }
      );
      if (state.honeyAim) honeyBtn.classList.add('armed');
      actionsEl.append(honeyBtn);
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
    if (k === 'w' && !state.runOutcome && !inBattle()) performWait();
    if (k === 'r' && !state.runOutcome && inBattle()) performRun();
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
    tickActionText();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
