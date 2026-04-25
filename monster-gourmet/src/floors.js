// Floor roster. See docs/floors.md for the full design spec.
// Each floor is a linear sequence of rooms; clearing all active monsters
// in a room spawns a chest containing the key for the next door.
// The final room's chest contains the EXIT key that opens the door to
// the next floor.
//
// rooms[i] fields:
//   biome        — slime | mushroom | meat | goblin | ghost
//   monsters     — count of monsters (0 for safe / shelter rooms)
//   bossMult     — optional hp/damage multiplier for the last-room monster (boss floors)
//   extraLoot    — defIds added to this room's chest alongside the key
//   miniBoss     — optional: makes one monster a mini-boss (scaled stats)
//   extraChests  — optional int: additional loot-only chests in this room

export const FLOORS = [
  {
    id: 'slime-marsh',
    name: '슬라임 습지', nameEn: 'Slime Marsh', type: 'normal',
    theme: '축축한 동굴, 천장에서 떨어지는 젤리 물방울.',
    tint: '#4fbf76',
    rooms: [
      { biome: 'slime',    monsters: 0 },                              // safe start
      { biome: 'slime',    monsters: 2 },
      { biome: 'slime',    monsters: 2 },
      { biome: 'mushroom', monsters: 2 },                              // final
    ],
    finalLoot: ['special_salt'],
  },

  {
    id: 'mushroom-grove',
    name: '버섯 정원', nameEn: 'Mushroom Grove', type: 'treasure',
    theme: '발광 포자가 떠다니는 버섯 대성당.',
    tint: '#b26bd0',
    rooms: [
      { biome: 'mushroom', monsters: 0, extraChests: 1, extraLoot: ['recipe_healing_jelly'] },
      { biome: 'mushroom', monsters: 1, extraChests: 1 },
      { biome: 'mushroom', monsters: 1, extraChests: 1, extraLoot: ['recipe_avoid_soup'] },
      { biome: 'slime',    monsters: 1, extraChests: 1 },
      { biome: 'mushroom', monsters: 1, extraChests: 1 },              // final
    ],
    bonusLootPool: ['chefs_knife', 'warm_lunchbox'],
    finalLoot: ['warm_lunchbox'],
  },

  {
    id: 'meat-shambles',
    name: '고기 도축장', nameEn: 'Meat Shambles', type: 'normal',
    theme: '녹슨 갈고리와 핏자국, 흔들리는 고기 덩어리.',
    tint: '#c25a5a',
    rooms: [
      { biome: 'meat',   monsters: 0, extraLoot: ['recipe_strength_stew'] },
      { biome: 'meat',   monsters: 2 },
      { biome: 'meat',   monsters: 2 },
      { biome: 'goblin', monsters: 2 },
      { biome: 'meat',   monsters: 3 },
    ],
    finalLoot: ['spice_box'],
  },

  {
    id: 'abandoned-kitchen',
    name: '버려진 주방', nameEn: 'Abandoned Kitchen', type: 'shelter',
    theme: '잊혀진 레스토랑 주방. 따뜻한 조명과 작동하는 화로.',
    tint: '#d4c16a',
    rooms: [
      { biome: 'slime',    monsters: 0, extraLoot: ['warm_lunchbox'] },
      { biome: 'mushroom', monsters: 0, extraLoot: ['meat_leg', 'mushroom_cap', 'slime_jelly', 'ghost_vapor'] },
      { biome: 'slime',    monsters: 0, extraLoot: ['special_salt'] },
    ],
    freshnessPaused: true,    // food doesn't decay on this floor
    cookPotsPerRoom: 1,       // one 🍲 cook pot placed in every room
    finalLoot: ['warm_lunchbox'],
  },

  {
    id: 'goblin-mines',
    name: '도깨비 갱도', nameEn: 'Goblin Mines', type: 'normal',
    theme: '무너져가는 좁은 갱도, 횃불과 도깨비 울부짖음.',
    tint: '#d09c4b',
    rooms: [
      { biome: 'goblin', monsters: 0 },
      { biome: 'goblin', monsters: 2 },
      { biome: 'goblin', monsters: 3 },
      { biome: 'goblin', monsters: 2, miniBoss: true },
      { biome: 'meat',   monsters: 2 },
      { biome: 'goblin', monsters: 3 },                                // final
    ],
    finalLoot: ['special_salt'],
  },

  {
    id: 'ghost-banquet',
    name: '유령 연회장', nameEn: 'Ghost Banquet Hall', type: 'boss',
    theme: '차가운 푸른 촛불이 타오르는 거대한 만찬장. 단 하나의 방, 단 하나의 적.',
    tint: '#b0c8ee',
    rooms: [
      // Single-room boss fight — no approach rooms. You spawn in, boss is there.
      { biome: 'ghost', monsters: 1, bossMult: 4.0 },
    ],
    cookPotsPerRoom: 1,        // cook pot in the boss arena — craft legendaries on-site
    finalLoot: [],
    finalFloor: true,
  },
];

export function getFloor(index) {
  return FLOORS[Math.max(0, Math.min(FLOORS.length - 1, index))];
}
