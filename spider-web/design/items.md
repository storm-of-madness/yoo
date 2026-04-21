# Spider-Web — Items & Equipment

Design vocabulary: `{ str, agi, wis, hp, dmg_bonus, skill_bonus }`. Only non-zero fields listed.
`dmg_bonus` is added flat to any damaging skill the class can cast.
`skill_bonus` is a named scalar (e.g. `{ mend: +3 }` = Mend heals +3).
Base stats (rolled) sit in 3-9; base HP is 14/8/10. Treat each stat point as roughly ~1 damage.

---

## 1. Weapons — 3 tiers x 3 classes

Tier power budget (approx total stat points): **T1 = 3**, **T2 = 6**, **T3 = 12**.

### Fighter (STR)

| Tier | Name | Stats | Flavor |
|---|---|---|---|
| 1 | Chipped Saber | `str +2, dmg_bonus +1` | Taken from a fallen base guard. |
| 2 | Silkcutter Axe | `str +3, dmg_bonus +3` | Shears web strands on a miss. |
| 3 | Fang Cleaver | `str +4, dmg_bonus +5, skill_bonus {powerStrike: +3}` | Forged from a nymph-spider fang. |

### Magician (WIS)

| Tier | Name | Stats | Flavor |
|---|---|---|---|
| 1 | Dew Rod | `wis +2, dmg_bonus +1` | Condenses mist into static. |
| 2 | Amber Focus | `wis +3, dmg_bonus +2, skill_bonus {emberBurst: +2}` | A wasp fossilised mid-scream. |
| 3 | Stormpetal Staff | `wis +4, dmg_bonus +4, skill_bonus {arcBolt: +3}` | Bolts chain along silk. |

### Healer (WIS)

| Tier | Name | Stats | Flavor |
|---|---|---|---|
| 1 | Bone Whistle | `wis +2, skill_bonus {mend: +1}` | One note; very old. |
| 2 | Silk-Bound Censer | `wis +3, skill_bonus {mend: +3}` | Smoke closes wounds. |
| 3 | Choir Reed | `wis +4, skill_bonus {mend: +4, barrier: +1 ttl}` | Hummed prayer lingers. |

---

## 2. Armor / Equipment (1–2 per class)

Slot convention: **body** (defensive), **trinket** (utility). Max one per slot per character.

### Fighter

| Slot | Name | Stats | Effect |
|---|---|---|---|
| body | Chitin Plate | `hp +6, agi -1` | Soak hits so Healer can burn CD on others. |
| trinket | Battle Pulse | `str +1, skill_bonus {powerStrike_cd: -1}` | Power Strike cooldown 2 -> 1. **Utility synergy.** |

### Magician

| Slot | Name | Stats | Effect |
|---|---|---|---|
| body | Gossamer Robe | `wis +1, hp +3` | Light but woven tight. |
| trinket | Ashglass Lens | `wis +1, skill_bonus {emberBurst_radius: +1}` | Ember Burst also hits all adjacent-web monsters next turn (carry-over tick). **Utility synergy.** |

### Healer

| Slot | Name | Stats | Effect |
|---|---|---|---|
| body | Moth-Silk Shawl | `hp +4, agi +1` | Flees first, tends after. |
| trinket | Tideheart Locket | `wis +1, skill_bonus {barrier_ttl: +2}` | Weave Barrier lasts 5 ticks instead of 3. **Utility synergy.** |

---

## 3. Shared Consumables (any class, integer count in `team.items`)

| Id | Glyph | Effect | Notes |
|---|---|---|---|
| salve | 🩹 | Heal target ally +6 HP (out-of-battle or in-battle action) | Weaker than Mend but no CD / no caster. |
| moth | 🦋 | Lay a decoy vibration at current node, `ttl 4, strength 2` | Redirects spider BFS — party tool. |
| ember | 🜂 | Deal 5 dmg to all enemies in current battle | Single-use AoE for no-Magician rooms. |
| cocoon_sap | 🍯 | +3 to one stat (random) for the current run, one member | Rare; permanent within run. |

Existing `shoes, sword, honey, snail, frog` remain; `honey` already serves as lure — `moth` is a weaker, cheaper variant.

---

## 4. Shop Stock (expand shelf from 5 -> 8 slots)

Each shop rolls 8 slots from the table. **Always** = every shop carries at least 1. **Rotating** = appears with listed probability per shop.

| Item | Gold | Gating | Stocking |
|---|---|---|---|
| shoes | 15 | open | always |
| honey | 10 | open | always |
| salve | 12 | open | always |
| sword | 30 | open | rotating 60% |
| snail | 25 | open | rotating 50% |
| frog | 20 | open | rotating 50% |
| moth | 14 | open | rotating 70% |
| ember | 22 | open | rotating 40% |
| Chipped Saber (T1) | 40 | Fighter only | rotating 35% |
| Dew Rod (T1) | 40 | Magician only | rotating 35% |
| Bone Whistle (T1) | 40 | Healer only | rotating 35% |
| Silkcutter Axe (T2) | 95 | Fighter only | rotating 12% |
| Amber Focus (T2) | 95 | Magician only | rotating 12% |
| Silk-Bound Censer (T2) | 95 | Healer only | rotating 12% |
| cocoon_sap | 70 | open | rotating 8% |

T3 weapons are **not** sold — they only drop from the spider or from `cocoon` loot nodes (see drop table).

---

## 5. Battle Drop Table

After `enemyDefeated` on the last enemy in a fight, roll one bucket per defeated enemy.
Variant tags: 0=drake (armored, drops metal), 1=rat (fast, drops trinkets), 2=wraith (ethereal, drops magic), 3=lurker (hoarder, drops gold/consumables).

| Bucket | P | Gold bonus (party total) | Candidates by variant |
|---|---|---|---|
| common | 60% | +3 to +6 | drake: shoes, salve · rat: shoes, moth · wraith: honey, moth · lurker: honey, salve, frog |
| uncommon | 30% | +6 to +12 | drake: sword, Chipped Saber · rat: Battle Pulse, Moth-Silk Shawl · wraith: Dew Rod, Gossamer Robe, ember · lurker: snail, frog, cocoon_sap |
| rare | 10% | +12 to +20 | drake: Silkcutter Axe, Chitin Plate · rat: Ashglass Lens, Tideheart Locket · wraith: Amber Focus, Silk-Bound Censer · lurker: cocoon_sap, random T2 weapon |

T3 weapons (Fang Cleaver, Stormpetal Staff, Choir Reed): 100% drop from the **big spider** (one each, guaranteed) and 2% drop from any rare roll.

---

## 6. Power Budget Guardrails

- **Weapon stat ceiling:** no weapon grants more than **+4** of any single stat. T3 is the cap.
- **Stack ceiling:** a character's worn gear (weapon + body + trinket) must not exceed **+6** in any single stat or **+8 hp**. Enforce at equip time; refuse the swap if it overflows.
- **Damage doubling rule:** a fully T3-kitted character should roughly **double** base damage, not triple. Slash base = `str+3` (~6-12); T3 fighter Slash = `(str+4)+3+5` = ~15-21. OK.
- **Spider fight integrity:** spider has 400 HP. Even full T3 party outputs ~20 dmg/turn each on basic skills (~60/turn), needing ~7 turns minimum. Silk Sweep (3 all) and Venom Bite (8) must still be lethal to an 8-HP unshielded Magician; **no item may grant flat damage reduction** (barriers only halve *next* hit — already the existing rule). Chitin Plate adds HP, not DR — keeps the boss a threat.
- **No CD elimination:** `*_cd: -1` trinkets are capped at one per character and cannot take a cooldown below **1**. Never to 0 (would trivialise Power Strike).
- **No AoE stacking:** only one Magician trinket active; Ashglass carry-over tick runs at half damage (`wis/2 + 1`), not full.
- **Consumable caps:** team may hold at most **9** of any single consumable (matches `MAX_COCOONS` visual budget).

---

## Open Questions (for architect / implementer)

1. **Equip slot storage:** currently `team.items` is a flat integer dict. Equipment needs per-member slots — extend `member` with `equipped: { weapon, body, trinket }`? Or a separate `team.equipment[memberIdx]`?
2. **Class gating in shop UI:** shop grid needs a class filter or greying. Do we expose a "give to" submenu per purchase, or auto-assign on buy?
3. **Skill bonus resolution:** where do `skill_bonus {mend: +3}` deltas merge into the skill's damage/heal formula? A `getSkillBonus(actor, skillId)` helper in `SKILLS.execute`?
4. **Drop UI:** does loot appear on the battle end screen as a picker (pick 1 of 3) or auto-added to inventory? Picker creates more decisions; auto is faster.
5. **T3 weapon uniqueness:** if the spider is re-fightable across runs, is the T3 drop per-run or per-lifetime? Rogue-like mandate suggests per-run.
