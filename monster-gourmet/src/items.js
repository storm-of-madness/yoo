// Item definitions + freshness math. One source of truth for item names,
// icons, decay rates, and effect descriptions. Food items carry
// freshness; tool items do not.

export const ITEM_DEFS = {
  // ---- Food (from concept.txt) — decay rates lowered so food keeps longer ----
  slime_jelly: {
    name: '슬라임 젤리', kind: 'food', icon: '🟢',
    decayPerSec: 0.45,
    desc: '회복 조합의 기본 재료. 혼자 먹기엔 밍밍하다.',
  },
  mushroom_cap: {
    name: '버섯 갓', kind: 'food', icon: '🍄',
    decayPerSec: 0.25,
    desc: '환각 조합의 재료. 잘못 쓰면 아군을 적으로 볼 수 있다.',
  },
  meat_leg: {
    name: '고기괴물 다리', kind: 'food', icon: '🍖',
    decayPerSec: 0.35,
    desc: '힘 버프의 핵심 재료.',
  },
  goblin_horn: {
    name: '도깨비 뿔', kind: 'food', icon: '🦴',
    decayPerSec: 0.1,
    desc: '공격력 버프 조합. 보존이 매우 잘 된다.',
  },
  ghost_vapor: {
    name: '유령 증기', kind: 'food', icon: '💨',
    decayPerSec: 0.6,
    desc: '회피 버프. 불안정해 비교적 빠르게 상한다.',
  },

  // ---- Equipment (equip into tool slots via right-click → 장착) ----
  chefs_knife: {
    name: '요리사의 식칼', kind: 'equipment', icon: '🔪',
    slot: 'any',
    stats: { dmgBonus: 0.20 },
    desc: '근접 공격 피해 +20%.',
  },
  warm_lunchbox: {
    name: '보온 도시락', kind: 'equipment', icon: '🍱',
    slot: 'any',
    stats: { freshnessDecayMult: 0.3 },
    desc: '소지 중인 식재료의 신선도 감소 속도 ×0.3.',
  },
  spice_box: {
    name: '향신료 상자', kind: 'equipment', icon: '🧂',
    slot: 'any',
    stats: { hpMaxBonus: 25 },
    desc: '최대 HP +25.',
  },
  special_salt: {
    name: '특제 소금', kind: 'equipment', icon: '🧪',
    slot: 'any',
    stats: { defenseMult: 0.8 },
    desc: '받는 피해 20% 감소.',
  },

  // ---- Recipes (tokens — also auto-learned on pickup) ----
  recipe_healing_jelly: {
    name: '레시피: 치유 젤리', kind: 'recipe', icon: '📜',
    recipeId: 'healing_jelly',
    desc: '슬라임 젤리로 만드는 회복 요리 레시피.',
  },
  recipe_strength_stew: {
    name: '레시피: 힘의 스튜', kind: 'recipe', icon: '📜',
    recipeId: 'strength_stew',
    desc: '고기 + 도깨비 뿔로 힘 버프 요리.',
  },
  recipe_avoid_soup: {
    name: '레시피: 회피의 수프', kind: 'recipe', icon: '📜',
    recipeId: 'avoid_soup',
    desc: '유령 증기 + 버섯으로 회피 버프 요리.',
  },

  // ---- Boss essences (no freshness, never decay — reagents for legendary crafting) ----
  goblin_essence: {
    name: '도깨비 정수', kind: 'essence', icon: '💠',
    desc: '미니 보스가 남긴 결정. 시간이 흘러도 상하지 않는다. 전설급 재료.',
  },
  ghost_essence: {
    name: '유령 정수', kind: 'essence', icon: '✨',
    desc: '보스 유령이 남긴 핵. 시간이 흘러도 상하지 않는다. 전설급 재료.',
  },

  // ---- Legendary items (permanent, never decay) ----
  legendary_sword: {
    name: '전설의 식칼', kind: 'equipment', icon: '⚔️',
    slot: 'any', legendary: true,
    stats: { dmgBonus: 0.50 },
    desc: '근접 피해 +50%. 전설 등급 장비.',
  },
  legendary_armor: {
    name: '전설의 앞치마', kind: 'equipment', icon: '🛡️',
    slot: 'any', legendary: true,
    stats: { defenseMult: 0.5, hpMaxBonus: 40 },
    desc: '받는 피해 50% 감소, 최대 HP +40. 전설 등급 장비.',
  },
  legendary_meal: {
    name: '비밀의 한 끼', kind: 'dish', icon: '🍽️',
    decayPerSec: 0,         // never decays
    legendary: true,
    effect: { heal: 50, permanentHpMax: 30, permanentDmg: 0.15 },
    desc: '먹으면 HP +50 즉시 회복, 최대 HP 영구 +30, 근접 피해 영구 +15%.',
  },

  // ---- Dishes (cooked — edible via inventory right-click → 먹기) ----
  dish_healing_jelly: {
    name: '치유 젤리 요리', kind: 'dish', icon: '🍮',
    decayPerSec: 0.2,
    effect: { heal: 40 },
    desc: 'HP +40 회복.',
  },
  dish_strength_stew: {
    name: '힘의 스튜', kind: 'dish', icon: '🍲',
    decayPerSec: 0.2,
    effect: { heal: 25, buffDmg: 0.30, buffDur: 30 },
    desc: 'HP +25, 30초간 피해 +30%.',
  },
  dish_avoid_soup: {
    name: '회피의 수프', kind: 'dish', icon: '🥣',
    decayPerSec: 0.2,
    effect: { heal: 15, buffDef: 0.6, buffDur: 30 },
    desc: 'HP +15, 30초간 피해 40% 감소.',
  },

  // ---- Keys ----
  door_key: {
    name: '문 열쇠', kind: 'key', icon: '🗝',
    desc: '해당하는 방의 문을 여는 데 사용.',
  },
  exit_key: {
    name: '층 탈출 열쇠', kind: 'key', icon: '🔑',
    desc: '다음 층으로 통하는 출구를 연다.',
  },
};

let _itemCounter = 1;
export function newItemId() { return 'it' + (_itemCounter++) + '_' + Math.floor(Math.random() * 1e6); }

export function createItem(defId) {
  const def = ITEM_DEFS[defId];
  if (!def) throw new Error('unknown item ' + defId);
  const item = {
    id: newItemId(),
    defId,
    name: def.name,
    kind: def.kind,
    icon: def.icon,
  };
  if (def.kind === 'food' || def.kind === 'dish') {
    item.freshness = 100;
    item.decayPerSec = def.decayPerSec;
  }
  if (def.kind === 'recipe') item.recipeId = def.recipeId;
  if (def.kind === 'equipment') {
    item.slot = def.slot;
    item.stats = { ...def.stats };
  }
  if (def.kind === 'dish') item.effect = def.effect;
  return item;
}

// Convenience factory for keys — attaches the door id the key opens.
// doorId 'exit' is used for the floor-exit door.
export function createKey(targetDoorId, labelSuffix) {
  const defId = targetDoorId === 'exit' ? 'exit_key' : 'door_key';
  const it = createItem(defId);
  it.targetDoorId = targetDoorId;
  if (labelSuffix) it.name = it.name + ' — ' + labelSuffix;
  return it;
}

// Returns one of: 'fresh' | 'good' | 'stale' | 'rotten'
export function freshnessGrade(f) {
  if (f >= 80) return 'fresh';
  if (f >= 50) return 'good';
  if (f >= 20) return 'stale';
  return 'rotten';
}

export function gradeLabel(g) {
  return { fresh: '신선함', good: '보통', stale: '시듦', rotten: '상함' }[g] || g;
}

export function efficiencyFor(f) {
  return ({ fresh: 1.0, good: 0.75, stale: 0.4, rotten: 0.1 })[freshnessGrade(f)];
}

// Color for bar fills.
export function freshColor(f) {
  return ({ fresh: '#4caf50', good: '#d4c04a', stale: '#d48c4a', rotten: '#a84a4a' })[freshnessGrade(f)];
}

// Apply decay to one item. Returns true if the item changed.
export function tickFreshness(item, dt, opts = {}) {
  if (item.kind !== 'food') return false;
  const { inInventory = false, hasWarmLunchbox = false } = opts;
  let rate = item.decayPerSec;
  if (inInventory && hasWarmLunchbox) rate *= 0.3;
  item.freshness -= rate * dt;
  if (item.freshness < -20) item.freshness = -20; // floor so world drops eventually despawn
  return true;
}

export function secondsUntilRotten(item) {
  if (item.kind !== 'food') return Infinity;
  const over = item.freshness - 20;
  if (over <= 0) return 0;
  return over / Math.max(0.001, item.decayPerSec);
}
