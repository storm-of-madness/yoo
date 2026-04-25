// Misc DOM glue: item status modal, toast, HUD updates, class picker,
// level map panel.

import { freshnessGrade, gradeLabel, efficiencyFor, freshColor,
         secondsUntilRotten, ITEM_DEFS } from './items.js';
import { CLASS_DEFS, CLASS_LIST, classDef } from './classes.js';

// ---- Status modal ----
const modal    = document.getElementById('status-modal');
const elName   = document.getElementById('status-name');
const elKind   = document.getElementById('status-kind');
const elFill   = document.getElementById('status-fresh-fill');
const elFnum   = document.getElementById('status-fresh-num');
const elGrade  = document.getElementById('status-grade');
const elEff    = document.getElementById('status-eff');
const elDesc   = document.getElementById('status-desc');
const elTTR    = document.getElementById('status-ttr');
const elClose  = document.getElementById('status-close');

let _liveItem = null;
let _liveRaf = 0;

function refreshStatus() {
  const item = _liveItem;
  if (!item) return;
  elName.textContent = item.name;
  elKind.textContent = item.kind === 'food' ? '식재료 (food)' : '도구 (tool)';
  const def = ITEM_DEFS[item.defId] || {};
  elDesc.textContent = def.desc || '—';

  if (item.kind === 'food') {
    const f = Math.max(0, Math.min(100, item.freshness));
    elFill.style.width = f + '%';
    elFill.style.background = freshColor(item.freshness);
    elFnum.textContent = item.freshness.toFixed(0);
    const g = freshnessGrade(item.freshness);
    elGrade.textContent = gradeLabel(g);
    elEff.textContent = (efficiencyFor(item.freshness) * 100).toFixed(0) + ' %';
    const s = secondsUntilRotten(item);
    elTTR.textContent = Number.isFinite(s) ? s.toFixed(0) + ' 초' : '—';
  } else {
    elFill.style.width = '100%';
    elFill.style.background = '#777';
    elFnum.textContent = '—';
    elGrade.textContent = '—';
    elEff.textContent = '—';
    elTTR.textContent = '—';
  }
}

export function openStatusModal(item) {
  _liveItem = item;
  modal.classList.remove('hidden');
  refreshStatus();
  cancelAnimationFrame(_liveRaf);
  const tick = () => {
    if (!_liveItem) return;
    refreshStatus();
    _liveRaf = requestAnimationFrame(tick);
  };
  _liveRaf = requestAnimationFrame(tick);
}
export function closeStatusModal() {
  _liveItem = null;
  cancelAnimationFrame(_liveRaf);
  modal.classList.add('hidden');
}

elClose.addEventListener('click', closeStatusModal);
modal.addEventListener('click', (ev) => { if (ev.target === modal) closeStatusModal(); });
window.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && !modal.classList.contains('hidden')) closeStatusModal();
});

// ---- Toast ----
const toastEl = document.getElementById('toast');
let toastTimer = 0;
export function toast(msg, ms = 1600) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), ms);
}

// ---- HUD ----
const hud       = document.getElementById('hud');
const hudFloor  = document.getElementById('hud-floor');
const hudRoom   = document.getElementById('hud-room');
const hudHp     = document.getElementById('hud-hp');
const hudPeers  = document.getElementById('hud-peers');
const hudMapBtn = document.getElementById('hud-map-btn');
const hudNextBtn = document.getElementById('hud-next-btn');
export function showHud() { hud.classList.remove('hidden'); }
export function setHudHp(n)    { hudHp.textContent = Math.max(0, Math.round(n)); }
export function setHudPeers(n) { hudPeers.textContent = n; }
export function setHudFloor(n) { hudFloor.textContent = n; }
export function setHudRoom(n)  { if (hudRoom) hudRoom.textContent = n; }
export function setHudMapPulse(on) {
  if (hudMapBtn) hudMapBtn.classList.toggle('pulse', !!on);
}
export function bindHudMapBtn(onClick) {
  hudMapBtn?.addEventListener('click', onClick);
}
export function setHudNextVisible(visible, label) {
  if (!hudNextBtn) return;
  hudNextBtn.classList.toggle('hidden', !visible);
  if (visible && label) hudNextBtn.textContent = label;
}
export function bindHudNextBtn(onClick) {
  hudNextBtn?.addEventListener('click', onClick);
}

// ---- Class picker (lobby) ----
// Caller passes an onChange(classKey) callback. Returns initial selection.
export function bindClassPicker(onChange) {
  const grid = document.getElementById('class-grid');
  const detail = document.getElementById('class-detail');
  let selected = 'wanderer';

  function refresh() {
    const cls = classDef(selected);
    const stats = cls.stats || {};
    const statLine = Object.entries(stats)
      .map(([k, v]) => `<span class="stat">${k} ${'★'.repeat(v)}</span>`).join('');
    const w = cls.weapon;
    const rangeStr = w.type === 'ranged'
      ? `사거리 ~${Math.round(w.projectileSpeed * w.projectileLife)}px`
      : `사거리 ${w.reach}px`;
    detail.innerHTML = `
      <div><b>${cls.name}</b> <span style="color:rgba(255,255,255,0.4)">· ${cls.subtitle}</span></div>
      <div>${statLine}</div>
      <div class="weapon-line">${w.icon} ${w.name} · 데미지 ${w.damage} · ${rangeStr} · 쿨다운 ${w.cooldown.toFixed(2)}s</div>
      <div style="margin-top:4px;color:rgba(255,255,255,0.55);font-size:10px">${cls.blurb || ''}</div>
    `;
    grid.querySelectorAll('.class-card').forEach(el => {
      el.classList.toggle('selected', el.dataset.cls === selected);
    });
  }

  grid.innerHTML = '';
  for (const key of CLASS_LIST) {
    const cls = CLASS_DEFS[key];
    const card = document.createElement('div');
    card.className = 'class-card';
    card.dataset.cls = key;
    card.innerHTML = `
      <div class="icon">${cls.weapon.icon}</div>
      <div class="name">${cls.name}</div>
      <div class="weapon">${cls.weapon.name}</div>
    `;
    card.addEventListener('click', () => {
      selected = key;
      refresh();
      onChange?.(key);
    });
    grid.appendChild(card);
  }
  refresh();
  return selected;
}

// ---- Level map panel ----
const mapPanel  = document.getElementById('map-panel');
const mapRooms  = document.getElementById('map-rooms');
const mapHint   = document.getElementById('map-hint');
const mapClose  = document.getElementById('map-close');
let _mapState = null;       // { rooms, currentIndex, cleared[], onTravel(i) }

function biomeIcon(b) {
  return ({ slime: '🟢', mushroom: '🍄', meat: '🍖', goblin: '🦴', ghost: '💨' })[b] || '·';
}

export function openMap() { mapPanel.classList.remove('hidden'); renderMap(); }
export function closeMap() { mapPanel.classList.add('hidden'); }
export function isMapOpen() { return !mapPanel.classList.contains('hidden'); }
export function toggleMap() { isMapOpen() ? closeMap() : openMap(); }

export function setMapState(state) {
  _mapState = state;
  if (isMapOpen()) renderMap();
}

function renderMap() {
  if (!_mapState) return;
  const { rooms, currentIndex, cleared, onTravel } = _mapState;
  mapRooms.innerHTML = '';

  for (let i = 0; i < rooms.length; i++) {
    const room = rooms[i];
    const isCurrent = i === currentIndex;
    const isCleared = !!cleared[i];
    const canTravelForward = (i === currentIndex + 1) && !!cleared[currentIndex];
    const canTravelBackward = i < currentIndex; // backtrack to any already-visited room
    const isAvailable = !isCurrent && (canTravelForward || canTravelBackward);

    const node = document.createElement('div');
    node.className = 'map-node';
    if (isCurrent)   node.classList.add('current');
    if (isCleared)   node.classList.add('cleared');
    if (isAvailable) node.classList.add('available');

    const badge = isCurrent ? '★' : isCleared ? '✓' : isAvailable ? '→' : '🔒';
    node.innerHTML = `
      <div class="icon">${biomeIcon(room.biome)}</div>
      <div class="roomnum">${i + 1}</div>
      <div class="biome">${room.biome}</div>
      <div class="badge">${badge}</div>
    `;
    if (isAvailable) node.addEventListener('click', () => onTravel?.(i));
    mapRooms.appendChild(node);

    if (i < rooms.length - 1) {
      const arrow = document.createElement('div');
      arrow.className = 'map-arrow';
      mapRooms.appendChild(arrow);
    }
  }

  const currentCleared = !!cleared[currentIndex];
  mapHint.textContent = currentCleared
    ? '다음 방을 선택하세요. (밝게 빛나는 방)'
    : '현재 방의 몬스터를 모두 처치하세요.';
}

mapClose?.addEventListener('click', closeMap);

// ---- Test mode floor picker ----
const testPanel = document.getElementById('test-panel');
const testFloorsEl = document.getElementById('test-floors');
const testClose = document.getElementById('test-close');
const hudTestBtn = document.getElementById('hud-test-btn');
let _onTestJump = null;

export function isTestOpen() { return testPanel && !testPanel.classList.contains('hidden'); }
export function openTest() { testPanel?.classList.remove('hidden'); }
export function closeTest() { testPanel?.classList.add('hidden'); }
export function toggleTest() { isTestOpen() ? closeTest() : openTest(); }

testClose?.addEventListener('click', closeTest);

export function setTestModeVisible(on) {
  if (on) {
    hudTestBtn?.classList.remove('hidden');
  } else {
    hudTestBtn?.classList.add('hidden');
    closeTest();
  }
}

export function bindHudTestBtn(onClick) {
  hudTestBtn?.addEventListener('click', onClick);
}

export function renderTestFloors(floorList, currentIndex, onJump) {
  if (!testFloorsEl) return;
  _onTestJump = onJump;
  testFloorsEl.innerHTML = '';
  floorList.forEach((floor, i) => {
    const btn = document.createElement('button');
    btn.className = 'test-btn' + (i === currentIndex ? ' current' : '');
    btn.innerHTML = `
      <span class="tfloor-num">${i + 1}</span>
      <span class="tfloor-name">${floor.name}</span>
      <span class="tfloor-type">${floor.type}</span>
    `;
    btn.addEventListener('click', () => _onTestJump?.(i));
    testFloorsEl.appendChild(btn);
  });
}

