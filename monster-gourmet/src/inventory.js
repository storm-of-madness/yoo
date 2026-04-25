// Per-player local inventory. Not shared with other peers.
// Provides DOM rendering into #inv-grid and toggle handling.
// Also holds equipment slots, learned recipes, and active buffs —
// since those are all per-player and local too.

import { ITEM_DEFS, freshnessGrade, tickFreshness } from './items.js';

export const INV_SIZE = 20;
export const EQUIP_SLOTS = ['tool1', 'tool2'];

export function createInventory() {
  return {
    slots: new Array(INV_SIZE).fill(null),
    equip: { tool1: null, tool2: null },
    learnedRecipes: new Set(),
    buffs: [],        // [{kind:'dmg'|'def', mult, remaining}]
    permanent: {      // permanent stat gains from legendary dishes
      dmgBonus: 0,
      hpMaxBonus: 0,
      defenseMult: 1.0,
    },
  };
}

export function addItem(inv, item) {
  for (let i = 0; i < inv.slots.length; i++) {
    if (!inv.slots[i]) { inv.slots[i] = item; return i; }
  }
  return -1; // full
}

export function removeItem(inv, slotIndex) {
  const it = inv.slots[slotIndex];
  inv.slots[slotIndex] = null;
  return it || null;
}

export function hasTool(inv, defId) {
  for (const it of inv.slots) if (it && it.defId === defId) return true;
  for (const s of EQUIP_SLOTS) {
    const it = inv.equip[s];
    if (it && it.defId === defId) return true;
  }
  return false;
}

// Equip an inventory item into a slot. Returns true on success.
// If the target slot already has an item, it's swapped back into the
// inventory slot the new one came from.
export function equipSlot(inv, slotKey, inventorySlotIndex) {
  const item = inv.slots[inventorySlotIndex];
  if (!item || item.kind !== 'equipment') return false;
  const prev = inv.equip[slotKey] || null;
  inv.equip[slotKey] = item;
  inv.slots[inventorySlotIndex] = prev;     // may be null
  return true;
}

export function unequipSlot(inv, slotKey) {
  const item = inv.equip[slotKey];
  if (!item) return false;
  const idx = addItem(inv, item);
  if (idx < 0) return false;   // inventory full
  inv.equip[slotKey] = null;
  return true;
}

// Aggregate equipment + buffs into a single stats object used by the host
// when computing damage and defense.
export function computeStats(inv) {
  let dmgBonus = 0;       // additive multiplier (0.2 = +20%)
  let defenseMult = 1.0;  // multiplicative
  let hpMaxBonus = 0;
  let freshnessDecayMult = 1.0;

  for (const s of EQUIP_SLOTS) {
    const it = inv.equip[s];
    if (!it || !it.stats) continue;
    if (it.stats.dmgBonus) dmgBonus += it.stats.dmgBonus;
    if (it.stats.defenseMult != null) defenseMult *= it.stats.defenseMult;
    if (it.stats.hpMaxBonus) hpMaxBonus += it.stats.hpMaxBonus;
    if (it.stats.freshnessDecayMult != null) freshnessDecayMult *= it.stats.freshnessDecayMult;
  }

  // Active buffs (temporary, from eaten dishes)
  for (const b of inv.buffs) {
    if (b.kind === 'dmg')   dmgBonus  += b.mult;
    if (b.kind === 'def')   defenseMult *= b.mult;
  }
  // Permanent gains from legendary dishes (don't expire, persist across floors)
  if (inv.permanent) {
    dmgBonus    += inv.permanent.dmgBonus || 0;
    hpMaxBonus  += inv.permanent.hpMaxBonus || 0;
    defenseMult *= inv.permanent.defenseMult ?? 1;
  }
  return { dmgBonus, defenseMult, hpMaxBonus, freshnessDecayMult };
}

export function tickBuffs(inv, dt) {
  for (const b of inv.buffs) b.remaining -= dt;
  inv.buffs = inv.buffs.filter(b => b.remaining > 0);
}

// Decay freshness for every food/dish item in the inventory.
// Uses nullish-coalesce so a zero decayPerSec (legendary dishes) means
// "never decays" and isn't mistaken for "missing → default 1".
export function tickInventoryFreshness(inv, dt) {
  const mult = computeStats(inv).freshnessDecayMult;
  for (const it of inv.slots) {
    if (!it) continue;
    if (it.kind !== 'food' && it.kind !== 'dish') continue;
    const rate = it.decayPerSec ?? 1;
    if (rate === 0) continue;
    it.freshness -= rate * mult * dt;
    if (it.freshness < -20) it.freshness = -20;
  }
}

// ----- DOM binding -----
// We re-render the inventory grid whenever the inventory changes OR
// every animation frame so freshness bars stay live. The cost is tiny
// (20 nodes) and avoids a diffing layer.

let _gridEl = null;
let _onSlotContext = () => {};
let _onEquipSlotContext = () => {};

export function bindInventoryUI(gridEl, onSlotContext, onEquipSlotContext) {
  _gridEl = gridEl;
  _onSlotContext = onSlotContext;
  _onEquipSlotContext = onEquipSlotContext || (() => {});

  gridEl.innerHTML = '';
  for (let i = 0; i < INV_SIZE; i++) {
    const slot = document.createElement('div');
    slot.className = 'inv-slot';
    slot.dataset.slot = String(i);

    const icon = document.createElement('div');
    icon.className = 'icon';
    slot.appendChild(icon);

    const fresh = document.createElement('div');
    fresh.className = 'fresh';
    const freshFill = document.createElement('i');
    fresh.appendChild(freshFill);
    slot.appendChild(fresh);

    slot.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      const i = Number(slot.dataset.slot);
      _onSlotContext(i, ev.clientX, ev.clientY);
    });

    gridEl.appendChild(slot);
  }

  // Equipment slot right-click
  document.querySelectorAll('.equip-slot').forEach(el => {
    el.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      _onEquipSlotContext(el.dataset.equip, ev.clientX, ev.clientY);
    });
  });
}

export function renderInventory(inv) {
  if (!_gridEl) return;
  const kids = _gridEl.children;
  for (let i = 0; i < INV_SIZE; i++) {
    const slotEl = kids[i];
    const item = inv.slots[i];
    const iconEl = slotEl.firstChild;
    const freshEl = slotEl.children[1];
    const fillEl = freshEl.firstChild;

    if (!item) {
      slotEl.classList.remove('has-item');
      iconEl.textContent = '';
      freshEl.style.display = 'none';
      continue;
    }

    slotEl.classList.add('has-item');
    iconEl.textContent = item.icon || '?';

    if (item.kind === 'food' || item.kind === 'dish') {
      freshEl.style.display = '';
      const f = Math.max(0, Math.min(100, item.freshness));
      fillEl.style.width = f + '%';
      const grade = freshnessGrade(item.freshness);
      fillEl.style.background = ({
        fresh: '#4caf50', good: '#d4c04a', stale: '#d48c4a', rotten: '#a84a4a',
      })[grade];
    } else {
      freshEl.style.display = 'none';
    }

    slotEl.title = item.name;
  }

  // Equipment slots
  for (const key of EQUIP_SLOTS) {
    const el = document.querySelector(`.equip-slot[data-equip="${key}"]`);
    if (!el) continue;
    const it = inv.equip[key];
    const icoEl = el.querySelector('.equip-ico');
    const nameEl = el.querySelector('.equip-name');
    if (it) {
      el.classList.add('has-item');
      icoEl.textContent = it.icon || '?';
      nameEl.textContent = it.name;
      el.title = it.name + '\n' + (describeStats(it.stats) || '');
    } else {
      el.classList.remove('has-item');
      icoEl.textContent = '';
      nameEl.textContent = '비어 있음';
      el.title = '';
    }
  }

  // Recipes list
  const rList = document.getElementById('recipe-list');
  if (rList) {
    rList.innerHTML = '';
    if (!inv.learnedRecipes || inv.learnedRecipes.size === 0) {
      const empty = document.createElement('div');
      empty.className = 'r-empty';
      empty.textContent = '아직 없음';
      rList.appendChild(empty);
    } else {
      for (const rid of inv.learnedRecipes) {
        const r = document.createElement('div');
        r.className = 'r-item';
        r.textContent = rid;
        rList.appendChild(r);
      }
    }
  }
}

function describeStats(stats) {
  if (!stats) return '';
  const parts = [];
  if (stats.dmgBonus) parts.push('DMG +' + (stats.dmgBonus * 100).toFixed(0) + '%');
  if (stats.defenseMult != null) parts.push('DEF ×' + stats.defenseMult.toFixed(2));
  if (stats.hpMaxBonus) parts.push('HP_MAX +' + stats.hpMaxBonus);
  if (stats.freshnessDecayMult != null) parts.push('신선도 감소 ×' + stats.freshnessDecayMult.toFixed(2));
  return parts.join(', ');
}

export function renderStatus(player, inv, className) {
  const hpEl = document.getElementById('stat-hp-fill');
  const hpNumEl = document.getElementById('stat-hp-num');
  const dmgEl = document.getElementById('stat-dmg');
  const defEl = document.getElementById('stat-def');
  const buffEl = document.getElementById('stat-buffs');
  const classEl = document.getElementById('stat-class');
  if (classEl) classEl.textContent = className || '—';
  if (!player) return;
  const st = computeStats(inv);
  const maxHp = (player.maxHp || 100) + (st.hpMaxBonus || 0);
  const pct = Math.max(0, Math.min(100, (player.hp / maxHp) * 100));
  if (hpEl) hpEl.style.width = pct + '%';
  if (hpNumEl) hpNumEl.textContent = Math.round(player.hp) + ' / ' + maxHp;
  if (dmgEl) dmgEl.textContent = '+' + (st.dmgBonus * 100).toFixed(0) + '%';
  if (defEl) defEl.textContent = '×' + st.defenseMult.toFixed(2);
  if (buffEl) {
    if (!inv.buffs.length) buffEl.textContent = '—';
    else buffEl.textContent = inv.buffs.map(b => {
      const kind = b.kind === 'dmg' ? 'DMG+' + (b.mult * 100).toFixed(0) + '%' :
                   b.kind === 'def' ? 'DEF×' + b.mult.toFixed(2) : '';
      return `${kind} (${Math.ceil(b.remaining)}s)`;
    }).join('  ');
  }
  const permEl = document.getElementById('stat-permanent');
  if (permEl) {
    const p = inv.permanent || {};
    const parts = [];
    if (p.dmgBonus)    parts.push('DMG +' + (p.dmgBonus * 100).toFixed(0) + '%');
    if (p.hpMaxBonus)  parts.push('HP +' + p.hpMaxBonus);
    if (p.defenseMult != null && p.defenseMult !== 1) parts.push('DEF ×' + p.defenseMult.toFixed(2));
    permEl.textContent = parts.length ? parts.join('  ') : '—';
    permEl.style.color = parts.length ? '#ffd866' : '';
  }
}
