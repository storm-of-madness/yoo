// Character classes and their weapons. One class per player, chosen in the lobby.
// Stat balance is tuned for a demo — tweak freely.
//
// Weapon shape:
//   name, icon, type: 'melee' | 'ranged', damage, cooldown
//   melee:  reach (px), w (hitbox px), h (hitbox px), swingDuration (s)
//   ranged: projectileSpeed (px/s), projectileLife (s), projectileRadius (px)

export const CLASS_DEFS = {
  mercenary: {
    name: '용병', subtitle: 'Mercenary', color: '#e28a8a',
    stats: { 완력: 3, 정확: 2, 미각: 1, 속도: 2, 집중: 1 },
    weapon: {
      name: '검', icon: '⚔️', type: 'melee',
      damage: 18, reach: 52, w: 54, h: 36,
      swingDuration: 0.18, cooldown: 0.45,
    },
    blurb: '거친 사냥꾼. 검 한 자루로 큰 몬스터도 혼자 상대 가능.',
  },
  ranger: {
    name: '궁수', subtitle: 'Ranger', color: '#8cd07a',
    stats: { 완력: 2, 정확: 3, 미각: 1, 속도: 2, 집중: 2 },
    weapon: {
      name: '활', icon: '🏹', type: 'ranged',
      damage: 14, cooldown: 0.55,
      projectileSpeed: 780, projectileLife: 0.75, projectileRadius: 6,
    },
    blurb: '원거리 정밀 사냥. 부위를 노려 양질 재료를 뽑는다.',
  },
  apprentice: {
    name: '견습 셰프', subtitle: 'Apprentice Chef', color: '#e6cf5e',
    stats: { 완력: 1, 정확: 1, 미각: 3, 속도: 3, 집중: 2 },
    weapon: {
      name: '프라이팬', icon: '🍳', type: 'melee',
      damage: 10, reach: 40, w: 46, h: 32,
      swingDuration: 0.12, cooldown: 0.22,
    },
    blurb: '요리 속도 최상. 전투는 빠르지만 데미지 낮음.',
  },
  gourmet: {
    name: '미식가', subtitle: 'Gourmet', color: '#c28dd8',
    stats: { 완력: 1, 정확: 1, 미각: 3, 속도: 1, 집중: 3 },
    weapon: {
      name: '국자', icon: '🥄', type: 'melee',
      damage: 8, reach: 38, w: 42, h: 28,
      swingDuration: 0.16, cooldown: 0.32,
    },
    blurb: '3재료 이상 복잡한 조합의 안정성 최상. 느림.',
  },
  wanderer: {
    name: '식도락 모험가', subtitle: 'Wanderer', color: '#7cbfec',
    stats: { 완력: 2, 정확: 2, 미각: 2, 속도: 2, 집중: 2 },
    weapon: {
      name: '단검', icon: '🗡️', type: 'melee',
      damage: 12, reach: 42, w: 46, h: 30,
      swingDuration: 0.14, cooldown: 0.28,
    },
    blurb: '만능. 어떤 상황에도 무난한 기본 성능.',
  },
  berserker: {
    name: '광전사', subtitle: 'Berserker', color: '#ea5e4e',
    stats: { 완력: 3, 정확: 1, 미각: 1, 속도: 3, 집중: 1 },
    weapon: {
      name: '큰 식칼', icon: '🔪', type: 'melee',
      damage: 22, reach: 46, w: 56, h: 40,
      swingDuration: 0.22, cooldown: 0.6,
    },
    blurb: '몬스터를 쓸어버리지만 부위 품질이 떨어진다.',
  },
  herbalist: {
    name: '약초학자', subtitle: 'Herbalist', color: '#86d1ab',
    stats: { 완력: 1, 정확: 2, 미각: 2, 속도: 1, 집중: 3 },
    weapon: {
      name: '낫', icon: '🥀', type: 'melee',
      damage: 9, reach: 38, w: 42, h: 28,
      swingDuration: 0.13, cooldown: 0.26,
    },
    blurb: '채집 특화. 희귀 레시피 접근, 전투는 약함.',
  },
};

export const CLASS_LIST = Object.keys(CLASS_DEFS);

export function classDef(key) {
  return CLASS_DEFS[key] || CLASS_DEFS.wanderer;
}
