// combat.js — pure turn-based combat sim. No DOM, no GL, no net.
// Combat is now PER-ENCOUNTER (spawned from a map node), not wave-based.
// Heroes + relics persist across combats via the shared run state.
//
// Dice: d6. 1-3 = miss, 4-6 = hit. No crits in v1.
// Focus: refilled to FOCUS_START at the start of every combat.
(function () {
  'use strict';

  const DICE_HIT_MIN = 4;
  const FOCUS_START = 2;
  const FOCUS_CAP = 3;

  // ---------- action catalog ----------
  const ACTIONS = {
    bowShot:    { actor:'hunter',     name:'Bow Shot',     kind:'attack', slots:3, dmg:3, target:'enemy', desc:'Roll 3 dice at a chosen enemy. Each hit deals 3.' },
    quickStep:  { actor:'hunter',     name:'Quick Step',   kind:'defend', slots:0, target:'self',
      desc:'Skip turn. Gain 1 focus. Halve next incoming hit.' },
    hammerSwing:{ actor:'blacksmith', name:'Hammer Swing', kind:'attack', slots:2, dmg:5, target:'enemy', desc:'Roll 2 dice at a chosen enemy. Each hit deals 5.' },
    bulwark:    { actor:'blacksmith', name:'Bulwark',      kind:'protect', slots:0, target:'ally', desc:'Protect an ally. Next hit on them halved and redirected to self.' },
    arcaneBolt: { actor:'scholar',    name:'Arcane Bolt',  kind:'attack', slots:3, dmg:4, target:'enemy', desc:'Roll 3 dice at a chosen enemy. Each hit deals 4.' },
    mend:       { actor:'scholar',    name:'Mend',         kind:'heal',   slots:0, target:'ally', amount:8, desc:'Heal an ally for 8.' },
  };

  // ---------- hero & enemy catalogs ----------
  const HERO_DEFS = {
    hunter:     { name:'Hunter',     maxHp:20, actions:['bowShot','quickStep'] },
    blacksmith: { name:'Blacksmith', maxHp:30, actions:['hammerSwing','bulwark'] },
    scholar:    { name:'Scholar',    maxHp:16, actions:['arcaneBolt','mend'] },
  };

  const ENEMY_DEFS = {
    bandit: { name:'Bandit', maxHp:12, slots:2, dmg:3, hitMin:4, targetRule:'random' },
    archer: { name:'Archer', maxHp:10, slots:3, dmg:2, hitMin:4, targetRule:'lowHp' },
    ogre:   { name:'Ogre',   maxHp:40, slots:3, dmg:6, hitMin:4, targetRule:'random' },
  };

  // ---------- encounter catalog ----------
  // Encounter types referenced by map nodes. Each spawn is a list of enemy types.
  // `loot: 'relic'` means win drops a 2-relic draft; `null` means no loot.
  const ENCOUNTERS = {
    skirmish:   { name:'Skirmish',       spawn:['bandit','bandit'],            loot:null,    flavor:'A pair of roadsmen test the party.' },
    ambush:     { name:'Bandit Gang',    spawn:['bandit','bandit','bandit'],   loot:'relic', flavor:'Three closing in from the treeline.' },
    patrol:     { name:'Archer Patrol',  spawn:['archer','archer'],            loot:'relic', flavor:'Arrows whistle from the thicket.' },
    mixed:      { name:'Mixed Band',     spawn:['bandit','bandit','archer'],   loot:'relic', flavor:'Steel and bowmen, moving together.' },
    bossOgre:   { name:'The Ogre Lord',  spawn:['ogre'],                       loot:'relic', flavor:'It smells the crown on you.' },
  };

  const RELICS = {
    lens:   { name:'Cracked Focusing Lens', desc:'+1 focus to all heroes at the start of each combat.' },
    clasp:  { name:'Dwarfforged Clasp',     desc:'+4 max HP to all heroes. Refills to new max.' },
    tally:  { name:"Bowyer's Tally",        desc:"Hunter's Bow Shot rolls 1 extra die." },
    runeM:  { name:'Silver Mend Rune',      desc:"Scholar's Mend also grants a defended status." },
    brick:  { name:'Brick of Blood-Iron',   desc:"Blacksmith's Hammer Swing rolls 1 extra die." },
  };

  // ---------- RNG ----------
  function defaultRng() { return Math.random(); }
  function rollD6(rng) { return Math.floor((rng ? rng() : Math.random()) * 6) + 1; }

  // ---------- run bootstrap ----------
  // Build a fresh state. Map is populated by callers (map.js) — combat.js doesn't
  // know the map layout, just the heroes and relics.
  function startRun(assignments) {
    const heroes = ['hunter','blacksmith','scholar'].map((cls, idx) => {
      const def = HERO_DEFS[cls];
      return {
        idx, class: cls,
        name: def.name,
        maxHp: def.maxHp,
        hp: def.maxHp,
        focus: FOCUS_START,
        alive: true,
        assignedTo: assignments[cls] || null,
        defendMul: 1.0,
        shieldedBy: null,
      };
    });
    return {
      tick: 0,
      phase: 'intro',              // intro -> map -> combat -> loot -> (map|won|lost)
      heroes,
      relics: [],
      enemies: [],
      turnOrder: [],
      turnIndex: 0,
      current: null,
      actionState: null,
      enemyActionState: null,
      currentEncounter: null,      // {nodeId, type, def} while phase === 'combat' or 'loot'
      lootPool: [],
      log: [],
      result: null,
    };
  }

  // ---------- combat lifecycle ----------
  // Called by map.js when the party steps on a combat node.
  function startEncounter(state, nodeId, encType) {
    const enc = ENCOUNTERS[encType];
    if (!enc) throw new Error('unknown encounter: ' + encType);
    state.enemies = enc.spawn.map((type, idx) => {
      const def = ENEMY_DEFS[type];
      return { idx, type, name:def.name, maxHp:def.maxHp, hp:def.maxHp, alive:true };
    });
    // refill focus at encounter start (standard FTK-ish feel)
    const bonus = state.relics.includes('lens') ? 1 : 0;
    for (const h of state.heroes) {
      if (!h.alive) continue;
      h.focus = Math.min(FOCUS_CAP, FOCUS_START + bonus);
      h.defendMul = 1.0;
      h.shieldedBy = null;
    }
    rebuildTurnOrder(state);
    state.turnIndex = 0;
    state.phase = 'combat';
    state.actionState = null;
    state.enemyActionState = null;
    state.currentEncounter = { nodeId, type: encType, def: enc };
    setCurrentFromIndex(state);
    pushLog(state, `${enc.name} — ${enc.flavor}`);
  }

  // Called by map.js for rest nodes: fully heal + top-up focus, no combat.
  function restAtNode(state) {
    for (const h of state.heroes) {
      if (!h.alive) continue;
      h.hp = h.maxHp;
      h.focus = Math.min(FOCUS_CAP, h.focus + 1);
    }
    pushLog(state, 'The party camps and regains strength.');
  }

  function rebuildTurnOrder(state) {
    const order = [];
    for (const h of state.heroes) if (h.alive) order.push({kind:'hero', idx:h.idx});
    for (const e of state.enemies) if (e.alive) order.push({kind:'enemy', idx:e.idx});
    state.turnOrder = order;
  }
  function setCurrentFromIndex(state) {
    if (state.turnOrder.length === 0) { state.current = null; return; }
    state.turnIndex = ((state.turnIndex % state.turnOrder.length) + state.turnOrder.length) % state.turnOrder.length;
    state.current = state.turnOrder[state.turnIndex];
  }

  // ---------- hero input handlers ----------
  function pickAction(state, heroIdx, actionId) {
    if (state.phase !== 'combat') return {ok:false, err:'not in combat'};
    if (!state.current || state.current.kind !== 'hero' || state.current.idx !== heroIdx) return {ok:false, err:'not your turn'};
    if (state.actionState) return {ok:false, err:'already acting'};
    const hero = state.heroes[heroIdx];
    const def = HERO_DEFS[hero.class];
    if (!def.actions.includes(actionId)) return {ok:false, err:'action not available'};
    const action = ACTIONS[actionId];
    const as = {
      phase: action.target === 'self' ? 'ready' : 'pickTarget',
      heroIdx, actionId,
      targetIdx: null,
      dice: [],
      focusSpent: 0,
      confirmed: false,
    };
    state.actionState = as;
    return {ok:true};
  }

  function pickTarget(state, heroIdx, targetIdx) {
    const as = state.actionState;
    if (!as || as.phase !== 'pickTarget' || as.heroIdx !== heroIdx) return {ok:false, err:'no target needed'};
    const action = ACTIONS[as.actionId];
    if (action.target === 'enemy') {
      const e = state.enemies[targetIdx];
      if (!e || !e.alive) return {ok:false, err:'invalid enemy'};
    } else if (action.target === 'ally') {
      const a = state.heroes[targetIdx];
      if (!a || !a.alive) return {ok:false, err:'invalid ally'};
    }
    as.targetIdx = targetIdx;
    rollAllDice(state, state.rng || defaultRng);
    as.phase = 'ready';
    return {ok:true};
  }

  function rollAllDice(state, rng) {
    const as = state.actionState;
    const action = ACTIONS[as.actionId];
    let slots = action.slots;
    if (as.actionId === 'bowShot' && state.relics.includes('tally')) slots++;
    if (as.actionId === 'hammerSwing' && state.relics.includes('brick')) slots++;
    as.dice = [];
    for (let i = 0; i < slots; i++) as.dice.push({ value: rollD6(rng), locked: false });
  }

  function toggleLock(state, heroIdx, slot) {
    const as = state.actionState;
    if (!as || as.phase !== 'ready' || as.heroIdx !== heroIdx) return {ok:false};
    if (slot < 0 || slot >= as.dice.length) return {ok:false};
    as.dice[slot].locked = !as.dice[slot].locked;
    return {ok:true};
  }

  function rerollUnlocked(state, heroIdx) {
    const as = state.actionState;
    if (!as || as.phase !== 'ready' || as.heroIdx !== heroIdx) return {ok:false, err:'cannot reroll now'};
    const hero = state.heroes[heroIdx];
    if (as.dice.every(d => d.locked)) return {ok:false, err:'all dice are locked'};
    if (hero.focus <= 0) return {ok:false, err:'out of focus'};
    hero.focus -= 1;
    as.focusSpent += 1;
    const rng = state.rng || defaultRng;
    for (const d of as.dice) if (!d.locked) d.value = rollD6(rng);
    return {ok:true};
  }

  function confirmAction(state, heroIdx) {
    const as = state.actionState;
    if (!as || as.phase !== 'ready' || as.heroIdx !== heroIdx) return {ok:false};
    as.confirmed = true;
    const hero = state.heroes[heroIdx];
    const action = ACTIONS[as.actionId];
    if (action.kind === 'attack') {
      const hits = as.dice.filter(d => d.value >= DICE_HIT_MIN).length;
      const dmg = hits * action.dmg;
      const enemy = state.enemies[as.targetIdx];
      if (enemy && enemy.alive && dmg > 0) {
        enemy.hp = Math.max(0, enemy.hp - dmg);
        if (enemy.hp === 0) { enemy.alive = false; pushLog(state, `${enemy.name} falls.`); }
        pushLog(state, `${hero.name} hits ${enemy.name} for ${dmg} (${hits}/${as.dice.length}).`);
      } else if (dmg === 0) {
        pushLog(state, `${hero.name}'s ${action.name} misses.`);
      }
    } else if (action.kind === 'heal') {
      const ally = state.heroes[as.targetIdx];
      if (ally && ally.alive) {
        const before = ally.hp;
        ally.hp = Math.min(ally.maxHp, ally.hp + action.amount);
        pushLog(state, `${hero.name} mends ${ally.name} (+${ally.hp - before}).`);
        if (state.relics.includes('runeM')) { ally.defendMul = Math.min(ally.defendMul, 0.5); }
      }
    } else if (action.kind === 'defend') {
      hero.focus = Math.min(FOCUS_CAP, hero.focus + 1);
      hero.defendMul = Math.min(hero.defendMul, 0.5);
      pushLog(state, `${hero.name} steps back, focus restored.`);
    } else if (action.kind === 'protect') {
      const ally = state.heroes[as.targetIdx];
      if (ally && ally.alive) {
        ally.shieldedBy = hero.idx;
        pushLog(state, `${hero.name} shields ${ally.name}.`);
      }
    }
    state.actionState = null;
    const anyEnemyAlive = state.enemies.some(e => e.alive);
    if (!anyEnemyAlive) {
      endCombat(state);
    } else {
      advanceTurn(state);
    }
    return {ok:true};
  }

  // ---------- enemy turn ----------
  function enemyAct(state, enemyIdx, rng) {
    if (state.phase !== 'combat') return;
    const enemy = state.enemies[enemyIdx];
    if (!enemy || !enemy.alive) { advanceTurn(state); return; }
    const def = ENEMY_DEFS[enemy.type];
    const aliveHeroes = state.heroes.filter(h => h.alive);
    if (aliveHeroes.length === 0) return;
    let target;
    if (def.targetRule === 'lowHp') target = aliveHeroes.slice().sort((a,b)=>a.hp-b.hp)[0];
    else target = aliveHeroes[Math.floor((rng || Math.random)() * aliveHeroes.length)];
    const dice = [];
    for (let i = 0; i < def.slots; i++) dice.push({ value: rollD6(rng || Math.random) });
    const hits = dice.filter(d => d.value >= def.hitMin).length;
    let dmg = hits * def.dmg;
    state.enemyActionState = { enemyIdx, targetHeroIdx: target.idx, dice, hits, dmg, preMul: dmg };
    let victim = target;
    if (target.shieldedBy !== null) {
      const guard = state.heroes[target.shieldedBy];
      if (guard && guard.alive) {
        dmg = Math.floor(dmg * 0.5);
        victim = guard;
        target.shieldedBy = null;
      }
    }
    if (victim.defendMul < 1.0) {
      dmg = Math.floor(dmg * victim.defendMul);
      victim.defendMul = 1.0;
    }
    victim.hp = Math.max(0, victim.hp - dmg);
    if (victim.hp === 0) { victim.alive = false; pushLog(state, `${victim.name} is downed.`); }
    if (dmg > 0) pushLog(state, `${enemy.name} hits ${victim.name} for ${dmg} (${hits}/${def.slots}).`);
    else pushLog(state, `${enemy.name} misses.`);
    state.enemyActionState.appliedDmg = dmg;
    state.enemyActionState.appliedTo = victim.idx;
    if (!state.heroes.some(h => h.alive)) {
      state.phase = 'lost';
      state.result = 'lost';
      pushLog(state, 'The party is wiped. The realm mourns.');
      return;
    }
    advanceTurn(state);
  }
  function clearEnemyAction(state) { state.enemyActionState = null; }

  function advanceTurn(state) {
    if (state.phase !== 'combat') return;
    rebuildTurnOrder(state);
    if (state.turnOrder.length === 0) return;
    for (let i = 0; i < state.turnOrder.length; i++) {
      state.turnIndex = (state.turnIndex + 1) % state.turnOrder.length;
      const t = state.turnOrder[state.turnIndex];
      if (t.kind === 'hero' && state.heroes[t.idx].alive) break;
      if (t.kind === 'enemy' && state.enemies[t.idx].alive) break;
    }
    setCurrentFromIndex(state);
  }

  function endCombat(state) {
    const enc = state.currentEncounter;
    if (enc) pushLog(state, `Victorious at ${enc.def.name}.`);
    // Boss clear is a flat run win regardless of loot.
    if (enc && enc.type === 'bossOgre') {
      state.phase = 'won';
      state.result = 'won';
      pushLog(state, 'The Ogre Lord falls. The realm is safe.');
      return;
    }
    if (enc && enc.def.loot === 'relic') {
      const taken = new Set(state.relics);
      const available = Object.keys(RELICS).filter(r => !taken.has(r));
      shuffleInPlace(available);
      state.lootPool = available.slice(0, 2);
      if (state.lootPool.length > 0) {
        state.phase = 'loot';
        return;
      }
    }
    // No loot → mark node done and return to map.
    returnToMap(state);
  }

  function pickLoot(state, relicId) {
    if (state.phase !== 'loot') return {ok:false};
    if (!state.lootPool.includes(relicId)) return {ok:false};
    state.relics.push(relicId);
    if (relicId === 'clasp') {
      for (const h of state.heroes) { h.maxHp += 4; h.hp = h.maxHp; }
    }
    pushLog(state, `Took the ${RELICS[relicId].name}.`);
    state.lootPool = [];
    returnToMap(state);
    return {ok:true};
  }

  // Clears the combat slice and sets phase to 'map'. Caller (map.js/main.js)
  // marks the node completed.
  function returnToMap(state) {
    state.phase = 'map';
    state.enemies = [];
    state.turnOrder = [];
    state.turnIndex = 0;
    state.current = null;
    state.actionState = null;
    state.enemyActionState = null;
    // keep state.currentEncounter around for one tick so main.js knows which
    // node we just cleared; the map layer will consume it.
  }

  // ---------- utils ----------
  function pushLog(state, msg) {
    state.log.push({t: state.tick, msg});
    if (state.log.length > 12) state.log.shift();
  }
  function shuffleInPlace(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i+1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }

  // ---------- snapshot ----------
  function snapshot(state) {
    const {rng, ...rest} = state;
    return JSON.parse(JSON.stringify(rest));
  }

  window.Combat = {
    ACTIONS, HERO_DEFS, ENEMY_DEFS, ENCOUNTERS, RELICS,
    DICE_HIT_MIN, FOCUS_START, FOCUS_CAP,
    startRun, startEncounter, restAtNode,
    pickAction, pickTarget, toggleLock, rerollUnlocked, confirmAction,
    enemyAct, clearEnemyAction,
    advanceTurn, pickLoot, returnToMap,
    snapshot,
  };
})();
