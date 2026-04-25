# Monster Gourmet — Floor Roster (Demo)

## Overall Order (1 → 6)

1. **슬라임 습지 (Slime Marsh)** — normal. Gentle on-ramp; teaches drop/freshness.
2. **버섯 정원 (Mushroom Grove)** — treasure. Low pressure, rewards exploration; stocks pantry before the grind.
3. **고기 도축장 (Meat Shambles)** — normal (ambush variant). Ramps combat pressure; dense food drops but fast decay forces cooking urgency.
4. **버려진 주방 (Abandoned Kitchen)** — shelter. Mid-run breather between Meat and Goblin; last safe prep before the boss arc.
5. **도깨비 갱도 (Goblin Mines)** — normal (ambush). Hardest non-boss floor; punishes unbuffed parties and thins the pantry.
6. **유령 연회장 (Ghost Banquet Hall)** — boss. Payoff floor; build-up from Goblins demanding evasion buffs cooked earlier.

Shelter sits between the two hardest normal floors. Treasure sits early so the party can stockpile for later rot-heavy floors.

---

## 1. 슬라임 습지 (Slime Marsh) — `normal`
- **Theme:** Damp cavern, dripping ceilings, pools of glowing jelly.
- **roomCount:** 4
- **biomeMix:** slime×3, mushroom×1
- **monsterBudget:** 6–8 total. Mostly slimes (2/room), one mushroom in room 3. No mini-boss.
- **chestContents:** Room keys. Final chest: exit key + 1× 특제 소금 (salt).
- **specialRules:** Slippery tiles in 1 room (reduced friction) — telegraphed by visual sheen.
- **difficultyNote:** Tutorial floor. Solo-survivable; teaches freshness (slime_jelly decays 1.5/s).

## 2. 버섯 정원 (Mushroom Grove) — `treasure`
- **Theme:** Bioluminescent fungal cathedral; spore dust hangs in the air.
- **roomCount:** 5
- **biomeMix:** mushroom×4, slime×1
- **monsterBudget:** 5 total, low density (1/room). Passive mushrooms; slow attack windup.
- **chestContents:** Every room has **2 chests** — one holds the door key, the other rolls loot: 요리사의 식칼, 보온 도시락, or a random recipe scroll (40/40/20). Final chest: exit key + guaranteed 레시피북 page.
- **specialRules:** Spore clouds in 2 rooms apply light hallucination (swapped A/D for 3s) if players linger — creates a cooking-rush incentive.
- **difficultyNote:** Low pressure, high reward. Herbalist shines here (collectible spots 2/room).

## 3. 고기 도축장 (Meat Shambles) — `normal` (ambush)
- **Theme:** Rusted hooks, blood-stained stone, swinging carcasses.
- **roomCount:** 5
- **biomeMix:** meat×4, goblin×1
- **monsterBudget:** 10–12. 2–3 meat_beasts/room; final room spawns a **second wave** when the chest is opened (3 extra meat_beasts).
- **chestContents:** Room keys + meat drops mid-floor. Final chest: exit key + 향신료 상자.
- **specialRules:** Hook platforms swing on a 2s cycle — timing jumps required. Ambush wave is announced by a visual growl cue (1s tell).
- **difficultyNote:** Meat drops are plentiful but decay 1.2/s — teams without 보온 도시락 feel time pressure to cook mid-floor.

## 4. 버려진 주방 (Abandoned Kitchen) — `shelter`
- **Theme:** The restaurant's forgotten prep kitchen. Warm lamps, working stoves, a stray cat.
- **roomCount:** 3
- **biomeMix:** none
- **monsterBudget:** 0. Zero combat.
- **chestContents:** Room 1 chest: free 보온 도시락. Room 2 chest: 3× random fresh ingredient (freshness=100). Room 3 chest: exit key + 1 guaranteed recipe scroll.
- **specialRules:** All pots/stoves pre-lit. Freshness decay paused in this floor only. 주방 고양이 pet spawns and follows one random player out of the floor.
- **difficultyNote:** Pure recovery. Forces the party to decide: cook now, or hoard for the boss?

## 5. 도깨비 갱도 (Goblin Mines) — `normal` (ambush)
- **Theme:** Narrow collapsing shafts, torchlight, goblin warhorns echoing.
- **roomCount:** 6
- **biomeMix:** goblin×5, meat×1
- **monsterBudget:** 14–16. 2–3 goblins/room; room 4 contains a **mini-boss (도깨비 우두머리)** — +150% hp of a goblin, spawns 2 goblin adds at 50% hp.
- **chestContents:** Room keys. Mini-boss chest: bonus 도깨비 뿔 ×3 (fresh). Final chest: exit key + 특제 소금.
- **specialRules:** 2 rooms have darkened lighting (shorter sight radius) — rangers drop aim quality. Ambush: doors lock behind the party for 4s after entry (no retreat).
- **difficultyNote:** The gauntlet. Unbuffed parties will bleed hp; 힘의 스튜 cooked beforehand is the expected answer.

## 6. 유령 연회장 (Ghost Banquet Hall) — `boss`
- **Theme:** A vast dining hall lit by cold blue candles; spectral diners applaud.
- **roomCount:** 3 (2 approach rooms + boss)
- **biomeMix:** ghost×2, ghost boss×1
- **monsterBudget:** Approach rooms: 2 ghosts each (evasive, high-value vapor drops). Boss: **대식가 유령 (Gourmand Ghost)** — one large enemy with 3 phases, telegraphed AoE, summons 2 ghost adds per phase.
- **chestContents:** Approach chests: keys + ghost_vapor ×2 each. Boss chest: run-complete flag + 레시피북 "비밀의 한 끼" entry.
- **specialRules:** Boss is immune to damage while any player lacks the buff layer from a cooked dish (design hook for cooking system — demo can stub as "half damage if no buff active"). Arena has 2 stoves for panic-cooking.
- **difficultyNote:** Peak pressure. Rewards parties who cooked 회피의 수프 on floors 2/4.

---

## Notes for implementer
- `floor.type` drives generator variants: shelter skips monster spawn, treasure doubles chest count, boss forces a fixed last-room template, ambush registers a post-door-open spawn hook.
- Mini-boss and boss reuse existing monster stat shape; scale hp/damage multipliers rather than new AI for the demo.
- Pet spawn (shelter) and recipe scrolls are forward-compat stubs — render as items even if effects are no-ops until cooking lands.
