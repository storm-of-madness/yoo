// Recipes. Each recipe maps a list of ingredient item defIds → a result
// dish defId. Recipes must be "learned" (recipe-item picked up) before a
// player can cook from a pot.

export const RECIPES = {
  healing_jelly: {
    id: 'healing_jelly',
    name: '치유 젤리',
    icon: '🍮',
    ingredients: ['slime_jelly'],
    result: 'dish_healing_jelly',
  },
  strength_stew: {
    id: 'strength_stew',
    name: '힘의 스튜',
    icon: '🍲',
    ingredients: ['meat_leg', 'goblin_horn'],
    result: 'dish_strength_stew',
  },
  avoid_soup: {
    id: 'avoid_soup',
    name: '회피의 수프',
    icon: '🥣',
    ingredients: ['ghost_vapor', 'mushroom_cap'],
    result: 'dish_avoid_soup',
  },

  // ---- Legendary recipes — require boss essence reagents ----
  legendary_sword: {
    id: 'legendary_sword', legendary: true,
    name: '전설의 식칼', icon: '⚔️',
    ingredients: ['ghost_essence', 'meat_leg', 'meat_leg'],
    result: 'legendary_sword',
  },
  legendary_armor: {
    id: 'legendary_armor', legendary: true,
    name: '전설의 앞치마', icon: '🛡️',
    ingredients: ['goblin_essence', 'goblin_horn', 'goblin_horn'],
    result: 'legendary_armor',
  },
  legendary_meal: {
    id: 'legendary_meal', legendary: true,
    name: '비밀의 한 끼', icon: '🍽️',
    ingredients: ['ghost_essence', 'goblin_essence', 'slime_jelly'],
    result: 'legendary_meal',
  },
};

export const LEGENDARY_RECIPE_IDS = Object.values(RECIPES)
  .filter(r => r.legendary)
  .map(r => r.id);

// Check if the player has all ingredients in inventory.
// Returns the slot indices to consume, or null if missing.
export function findIngredientSlots(inventorySlots, recipe) {
  const needed = [...recipe.ingredients];
  const picked = [];
  const taken = new Set();
  for (const defId of needed) {
    let found = -1;
    for (let i = 0; i < inventorySlots.length; i++) {
      if (taken.has(i)) continue;
      const it = inventorySlots[i];
      if (it && it.defId === defId) { found = i; break; }
    }
    if (found < 0) return null;
    taken.add(found);
    picked.push(found);
  }
  return picked;
}
