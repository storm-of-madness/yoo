// Bootstrap: lobby UI → network connect → game start.
// Host runs authoritative simulation (players, monsters, projectiles,
// drops, chests, doors, room-clear and floor state). Guests render
// snapshots + send inputs/action requests.

import { randomSeed } from './rng.js';
import { generateDungeon, TILE } from './dungeon.js';
import { spawnMonster, updateMonster, damageMonster } from './monsters.js';
import { createPlayer, stepPlayer, attackBox, rectsOverlap } from './player.js';
import { createItem, createKey, ITEM_DEFS } from './items.js';
import { createInventory, addItem, removeItem, bindInventoryUI,
         renderInventory, renderStatus, tickInventoryFreshness,
         computeStats, tickBuffs, equipSlot, unequipSlot,
         EQUIP_SLOTS } from './inventory.js';
import { RECIPES, findIngredientSlots, LEGENDARY_RECIPE_IDS } from './recipes.js';
import { createCookpot, pickCookpot } from './cookpots.js';
import { showContextMenu, hideContextMenu } from './contextmenu.js';
import { bindInput, keys, mouse } from './input.js';
import { createCamera, centerCameraOn, render, pickDrop } from './renderer.js';
import { createNetwork, startHost, startGuest } from './network.js';
import { showHud, setHudHp, setHudPeers, setHudFloor, setHudRoom,
         setHudMapPulse, bindHudMapBtn,
         setHudNextVisible, bindHudNextBtn, toast,
         openStatusModal, bindClassPicker, openMap, closeMap,
         isMapOpen, toggleMap, setMapState,
         setTestModeVisible, bindHudTestBtn, renderTestFloors,
         toggleTest, closeTest } from './ui.js';
import { classDef } from './classes.js';
import { createProjectile, stepProjectile, projectileHitsRect } from './projectiles.js';
import { FLOORS, getFloor } from './floors.js';
import { buildDoors, sealAllDoors, openDoor as openDoorTiles, pickDoor } from './doors.js';
import { createChest, pickChest, roomCenterOnGround } from './chests.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

const net = createNetwork();
const game = {
  started: false,
  amHost: false,
  world: null,
  floorIndex: 0,
  floor: null,
  monsters: [],
  drops: [],
  projectiles: [],
  doors: [],
  chests: [],
  cookpots: [],
  players: [],
  cleared: [],
  roomEntered: [],
  chestSpawned: [],           // count per room (supports treasure-floor extras)
  currentRoomIndex: 0,
  localPlayerId: null,
  lastInputByPeer: new Map(),
  inventory: createInventory(),
  invOpen: false,
  camera: createCamera(canvas),
  mouseWorld: { x: 0, y: 0 },
  myName: 'Chef',
  myClass: 'wanderer',
  testMode: false,
  peerClasses: new Map(),
  hostTick: 0,
};

// ---------- Lobby ----------
const lobbyEl = document.getElementById('lobby');
const lobbyStatus = document.getElementById('lobby-status');
const lobbyIdBox = document.getElementById('lobby-id-box');
const lobbyMyId = document.getElementById('lobby-my-id');
const btnHost = document.getElementById('btn-host');
const btnJoin = document.getElementById('btn-join');
const fieldName = document.getElementById('field-name');
const fieldPeer = document.getElementById('field-peer');

function setLobbyStatus(msg, good = false) {
  lobbyStatus.textContent = msg;
  lobbyStatus.style.color = good ? '#a7d999' : 'rgba(255,220,150,0.8)';
}

if (!window.Peer) {
  setLobbyStatus('PeerJS를 불러오지 못했습니다.');
  btnHost.disabled = true; btnJoin.disabled = true;
} else {
  setLobbyStatus('준비됨. 직업을 선택하고 방을 만들거나 참가하세요.');
}

bindClassPicker((cls) => { game.myClass = cls; });

btnHost.addEventListener('click', async () => {
  game.myName = (fieldName.value || 'Chef').slice(0, 16);
  game.testMode = document.getElementById('test-mode-check')?.checked || false;
  btnHost.disabled = true; btnJoin.disabled = true;
  setLobbyStatus('호스트 피어 생성 중...');
  try {
    const id = await startHost(net);
    lobbyMyId.textContent = id;
    lobbyIdBox.classList.remove('hidden');
    setLobbyStatus('호스트 준비 완료. 참가자를 기다리거나 바로 시작하세요.', true);
    wireHostListeners();
    const startBtn = document.createElement('button');
    startBtn.textContent = '게임 시작';
    startBtn.style.marginTop = '8px';
    startBtn.addEventListener('click', () => startAsHost());
    lobbyIdBox.appendChild(startBtn);
    lobbyMyId.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(id); toast('피어 ID 복사됨'); } catch {}
    });
  } catch (err) {
    console.error(err);
    setLobbyStatus('호스트 생성 실패: ' + (err?.message || err));
    btnHost.disabled = false; btnJoin.disabled = false;
  }
});

btnJoin.addEventListener('click', async () => {
  const hostId = (fieldPeer.value || '').trim();
  if (!hostId) { setLobbyStatus('호스트 피어 ID를 입력하세요.'); return; }
  game.myName = (fieldName.value || 'Chef').slice(0, 16);
  btnHost.disabled = true; btnJoin.disabled = true;
  setLobbyStatus('호스트에 연결 중...');
  try {
    await startGuest(net, hostId);
    setLobbyStatus('연결됨. 월드 데이터를 기다리는 중...', true);
    wireGuestListeners();
    net.send(net.hostId, { t: 'hello', name: game.myName, class: game.myClass });
  } catch (err) {
    console.error(err);
    setLobbyStatus('연결 실패: ' + (err?.message || err));
    btnHost.disabled = false; btnJoin.disabled = false;
  }
});

// ---------- Host network ----------
function wireHostListeners() {
  net.on('peer_left', (peerId) => {
    game.players = game.players.filter((p) => p.id !== peerId);
    game.lastInputByPeer.delete(peerId);
    game.peerClasses.delete(peerId);
    setHudPeers(game.players.length - 1);
  });
  net.on('hello', (msg, peerId) => {
    const classKey = msg?.class || 'wanderer';
    game.peerClasses.set(peerId, classKey);
    if (!game.started) startAsHost();
    net.send(peerId, { t: 'floor', seed: game.world.seed, floorIndex: game.floorIndex });
    const p = createPlayer(peerId, (msg?.name || 'Guest').slice(0, 16),
                           game.world.playerSpawn, classKey);
    game.players.push(p);
    setHudPeers(game.players.length - 1);
    toast(p.name + ' [' + classDef(classKey).name + '] 님이 참가했습니다.');
  });
  net.on('input', (msg, peerId) => {
    game.lastInputByPeer.set(peerId, msg);
  });
  net.on('req_pickup', (msg, peerId) => {
    hostTryPickupDrop(msg.dropId, peerId);
  });
  net.on('req_drop', (msg, peerId) => {
    const p = game.players.find((x) => x.id === peerId);
    if (!p) return;
    const it = msg.item;
    game.drops.push({
      id: it.id, defId: it.defId,
      x: p.x + p.w / 2 + p.facing * 30, y: p.y + p.h / 2,
      kind: it.kind, freshness: it.freshness ?? 100,
      decayPerSec: it.decayPerSec ?? (ITEM_DEFS[it.defId]?.decayPerSec ?? 1),
      // Keep keyId so dropped keys still open their door when re-acquired
      targetDoorId: it.targetDoorId,
    });
  });
  net.on('req_open_chest', (msg, peerId) => {
    hostTryOpenChest(msg.chestId, peerId);
  });
  net.on('req_open_door', (msg, peerId) => {
    hostTryOpenDoor(msg.doorId, peerId, msg.keyItemId);
  });
}

// ---------- Guest network ----------
function wireGuestListeners() {
  net.on('floor', (msg) => {
    // Initial floor OR floor transition — (re)generate world + reset local state.
    game.floorIndex = msg.floorIndex || 0;
    game.floor = getFloor(game.floorIndex);
    game.world = generateDungeon(msg.seed, game.floor);
    game.doors = buildDoors(game.world);
    sealAllDoors(game.world, game.doors);
    game.monsters = []; game.drops = []; game.projectiles = []; game.chests = [];
    game.cookpots = [];
    for (const s of game.world.spawns) {
      if (s.kind === 'cookpot') game.cookpots.push(createCookpot(s.roomIndex, s.x, s.y));
    }
    game.cleared = new Array(game.world.rooms.length).fill(false);
    game.roomEntered = new Array(game.world.rooms.length).fill(false);
    game.roomEntered[0] = true;
    game.chestSpawned = new Array(game.world.rooms.length).fill(0);
    game.localPlayerId = net.myId;
    game.currentRoomIndex = 0;
    if (!game.started) startGameplayCommon(false);
    setHudFloor(game.floorIndex + 1);
    toast(`[${game.floorIndex + 1}층] ${game.floor.name}`);
  });
  net.on('state', (msg) => {
    if (!game.world) return;
    game.currentRoomIndex = msg.currentRoomIndex ?? 0;
    game.cleared = msg.cleared || game.cleared;
    game.roomEntered = msg.roomEntered || game.roomEntered;

    game.players = msg.players.map(sp => ({
      id: sp.id, name: sp.name, class: sp.class,
      x: sp.x, y: sp.y, w: 24, h: 38,
      vx: sp.vx, vy: sp.vy, facing: sp.facing,
      hp: sp.hp, maxHp: 100,
      attackT: sp.attackT || 0, cooldown: sp.cooldown || 0,
      attackAngle: sp.attackAngle || 0,
      grounded: true, hitFlash: sp.hitFlash || 0, attackPending: false,
    }));
    game.monsters = msg.monsters.map(sm => ({
      id: sm.id, defId: sm.defId, roomIndex: sm.roomIndex,
      x: sm.x, y: sm.y, w: sm.w, h: sm.h,
      hp: sm.hp, maxHp: sm.maxHp, alive: sm.hp > 0,
      active: !!sm.active,
      vx: sm.vx || 0, vy: 0,
      state: sm.state || 'patrol',
      windupTimer: sm.windupTimer || 0,
      attackTimer: 0, targetId: null,
      patrolMin: 0, patrolMax: 0,
      hitFlash: sm.hitFlash || 0,
    }));
    game.drops = msg.drops.map(sd => ({
      id: sd.id, defId: sd.defId, x: sd.x, y: sd.y, kind: sd.kind,
      freshness: sd.freshness, decayPerSec: sd.decayPerSec,
      targetDoorId: sd.targetDoorId,
    }));
    game.projectiles = (msg.projectiles || []).map(pr => ({
      id: pr.id, kind: pr.kind, x: pr.x, y: pr.y,
      vx: pr.vx, vy: pr.vy, radius: pr.radius, life: pr.life,
      damage: 0, ownerId: pr.ownerId,
    }));
    // Doors (open state syncs; tile carving handled by openDoor on the remote call)
    if (msg.doors) {
      for (const sd of msg.doors) {
        const d = game.doors.find(x => x.id === sd.id);
        if (!d) continue;
        if (sd.open && !d.open) {
          openDoorTiles(game.world, d);   // carve locally
        }
        d.open = sd.open;
      }
    }
    game.chests = (msg.chests || []).map(sc => ({
      id: sc.id, roomIndex: sc.roomIndex, x: sc.x, y: sc.y,
      opened: sc.opened, contents: [],    // contents stay on host only
    }));

    const me = game.players.find((p) => p.id === game.localPlayerId);
    if (me) setHudHp(me.hp);
    setHudPeers(game.players.length - 1);
    updateMapState();
  });
  net.on('grant_items', (msg) => {
    for (const item of msg.items) {
      const ok = acquireItem(item);
      // Inventory full on guest — bounce back to host so it lands as a world drop.
      if (!ok) net.send(net.hostId, { t: 'req_drop', item });
    }
    renderInventory(game.inventory);
  });
  net.on('grant_item', (msg) => {
    const ok = acquireItem(msg.item);
    if (!ok) net.send(net.hostId, { t: 'req_drop', item: msg.item });
    renderInventory(game.inventory);
  });
}

// ---------- Game start (host) ----------
function startAsHost() {
  if (game.started) return;
  game.amHost = true;
  game.localPlayerId = net.myId;
  loadFloor(0, randomSeed());

  // Host's local player
  const me = createPlayer(net.myId, game.myName, game.world.playerSpawn, game.myClass);
  game.players = [me];

  startGameplayCommon(true);
  setHudFloor(game.floorIndex + 1);
  toast(`[${game.floorIndex + 1}층] ${game.floor.name} — ${game.floor.theme}`, 4000);
}

// Host-side: (re)build the world for the given floor. Resets monsters,
// doors, chests, and room-entered/cleared trackers. Does NOT move
// players — the caller handles teleporting (on floor transition).
function loadFloor(floorIndex, seed) {
  game.floorIndex = floorIndex;
  game.floor = getFloor(floorIndex);
  game.world = generateDungeon(seed, game.floor);
  game.doors = buildDoors(game.world);
  sealAllDoors(game.world, game.doors);

  game.monsters = [];
  game.drops = [];
  game.projectiles = [];
  game.chests = [];
  game.cookpots = [];
  const n = game.world.rooms.length;
  game.cleared = new Array(n).fill(false);
  game.roomEntered = new Array(n).fill(false);
  game.roomEntered[0] = true;      // first room is always entered
  game.chestSpawned = new Array(n).fill(0);
  game.currentRoomIndex = 0;

  for (const s of game.world.spawns) {
    if (s.kind === 'monster') {
      game.monsters.push(spawnMonster(s.defId, s.x, s.y, {
        roomIndex: s.roomIndex,
        patrolMin: s.patrolMin,
        patrolMax: s.patrolMax,
        hpMult: s.hpMult || 1,
        dmgMult: s.dmgMult || 1,
        active: s.roomIndex === 0,
      }));
    } else if (s.kind === 'cookpot') {
      game.cookpots.push(createCookpot(s.roomIndex, s.x, s.y));
    }
  }

  recomputeClearedStates();
  // Immediately spawn room 0's chest if it's already cleared (no monsters there).
  trySpawnChestsForRoom(0);
  // Broadcast floor info to any already-connected guests.
  for (const peerId of game.peerClasses.keys()) {
    net.send(peerId, { t: 'floor', seed, floorIndex });
  }
}

function startGameplayCommon(amHost) {
  game.started = true;
  game.amHost = amHost;
  lobbyEl.classList.add('hidden');
  showHud();
  setHudFloor(game.floorIndex + 1);
  setHudHp(100);
  setHudPeers(game.players.length - 1);
  bindInventoryUI(document.getElementById('inv-grid'), onInventorySlotContext, onEquipSlotContext);
  // Legendary recipes are always in the cook menu — they'll read as "재료 없음"
  // until the player carries the required essence from a defeated boss.
  for (const id of LEGENDARY_RECIPE_IDS) game.inventory.learnedRecipes.add(id);
  renderInventory(game.inventory);
  bindInput(canvas, { onLeftClick, onRightClick, onKeyE, onKeyM, onKeyT, onDevSkip });
  document.getElementById('inv-close').addEventListener('click', () => toggleInventory(false));
  bindHudMapBtn(() => { toggleMap(); updateMapState(); });
  bindHudNextBtn(() => {});    // legacy no-op; teleport travel is removed
  setHudNextVisible(false);
  // Test mode: show HUD button + picker. Host only, enabled via lobby checkbox.
  if (amHost && game.testMode) {
    setTestModeVisible(true);
    bindHudTestBtn(() => { toggleTest(); refreshTestPicker(); });
    refreshTestPicker();
  } else {
    setTestModeVisible(false);
  }
  window.addEventListener('resize', fitCanvas);
  fitCanvas();
  updateMapState();
  setHudRoom(game.currentRoomIndex + 1);
  setTimeout(() => toast('우클릭으로 상자/문을 열어 진행하세요. M: 맵, E: 인벤토리', 5500), 300);
  requestAnimationFrame(loop);
}

function refreshTestPicker() {
  if (!game.amHost || !game.testMode) return;
  renderTestFloors(FLOORS, game.floorIndex, hostJumpToFloor);
}

function hostJumpToFloor(targetIndex) {
  if (!game.amHost) { toast('호스트만 층 이동 가능'); return; }
  if (targetIndex === game.floorIndex) {
    toast('이미 이 층입니다.');
    return;
  }
  const seed = randomSeed();
  loadFloor(targetIndex, seed);
  for (const p of game.players) {
    p.x = game.world.playerSpawn.x;
    p.y = game.world.playerSpawn.y;
    p.vx = 0; p.vy = 0;
    p.hp = p.maxHp;
  }
  setHudFloor(game.floorIndex + 1);
  setHudHp(100);
  toast(`[TEST] ${game.floorIndex + 1}층 — ${game.floor.name}`, 3500);
  net.sendAll({ t: 'floor', seed, floorIndex: game.floorIndex });
  refreshTestPicker();
  closeTest();
}

function fitCanvas() {
  const ratio = 960 / 540;
  const wv = window.innerWidth, hv = window.innerHeight;
  let w = wv, h = wv / ratio;
  if (h > hv) { h = hv; w = hv * ratio; }
  canvas.style.width = w + 'px';
  canvas.style.height = h + 'px';
  game.camera.w = canvas.width;
  game.camera.h = canvas.height;
}

// ---------- Right-click pipeline ----------
function onLeftClick() { /* mouse.leftDown drives attacks */ }

function onRightClick(sx, sy) {
  const r = canvas.getBoundingClientRect();
  const cx = (sx - r.left) * (canvas.width / r.width);
  const cy = (sy - r.top)  * (canvas.height / r.height);
  if (!game.world) return;

  // Priority: door > chest > cook pot > ground drop
  const doorIdx = pickDoor(game.camera, game.doors, cx, cy);
  if (doorIdx >= 0) { showDoorMenu(game.doors[doorIdx], sx, sy); return; }

  const chestIdx = pickChest(game.camera, game.chests, cx, cy);
  if (chestIdx >= 0) { showChestMenu(game.chests[chestIdx], sx, sy); return; }

  const potIdx = pickCookpot(game.camera, game.cookpots, cx, cy);
  if (potIdx >= 0) { showCookpotMenu(game.cookpots[potIdx], sx, sy); return; }

  const dropIdx = pickDrop(game.camera, game.drops, cx, cy);
  if (dropIdx < 0) { hideContextMenu(); return; }
  const drop = game.drops[dropIdx];
  const def = ITEM_DEFS[drop.defId];
  showContextMenu(sx, sy, def?.name || drop.defId, [
    { label: '아이템 상태', onSelect: () => openStatusModal(cloneDropAsItem(drop)) },
    { label: '아이템 획득', onSelect: () => requestPickup(drop.id) },
  ]);
}

// ---------- Cook pot menu ----------
function showCookpotMenu(pot, sx, sy) {
  const learned = [...game.inventory.learnedRecipes]
    .map(id => RECIPES[id]).filter(Boolean);
  if (!learned.length) {
    showContextMenu(sx, sy, '🍲 요리솥', [
      { label: '배운 레시피가 없습니다', onSelect: () => {} },
    ]);
    return;
  }
  const actions = learned.map(recipe => {
    const have = findIngredientSlots(game.inventory.slots, recipe) != null;
    const ingLabel = recipe.ingredients
      .map(defId => ITEM_DEFS[defId]?.icon || '·').join('');
    const star = recipe.legendary ? '⭐ ' : '';
    return {
      label: `${have ? '요리' : '재료 없음'}: ${star}${recipe.icon} ${recipe.name}  [${ingLabel}]`,
      onSelect: () => { if (have) cookRecipe(recipe); },
    };
  });
  showContextMenu(sx, sy, '🍲 요리솥', actions);
}

function cookRecipe(recipe) {
  const slots = findIngredientSlots(game.inventory.slots, recipe);
  if (!slots) { toast('재료가 부족합니다.'); return; }
  for (const s of slots) removeItem(game.inventory, s);
  const dish = createItem(recipe.result);
  const added = addItem(game.inventory, dish);
  if (added < 0) {
    toast('인벤토리 가득 참 — 제작 실패');
  } else if (recipe.legendary) {
    toast('⭐ 전설 제작 완성: ' + dish.name, 4500);
  } else {
    toast('요리 완성: ' + dish.name);
  }
  renderInventory(game.inventory);
}

function cloneDropAsItem(drop) {
  const def = ITEM_DEFS[drop.defId];
  return {
    id: drop.id, defId: drop.defId,
    name: def?.name || drop.defId, kind: drop.kind,
    icon: def?.icon, freshness: drop.freshness, decayPerSec: drop.decayPerSec,
    targetDoorId: drop.targetDoorId,
  };
}

// ---------- Chest interaction ----------
function showChestMenu(chest, sx, sy) {
  showContextMenu(sx, sy, '보물상자', [
    { label: '상자 열기', onSelect: () => requestOpenChest(chest.id) },
  ]);
}

function requestOpenChest(chestId) {
  if (game.amHost) hostTryOpenChest(chestId, game.localPlayerId);
  else net.send(net.hostId, { t: 'req_open_chest', chestId });
}

function hostTryOpenChest(chestId, peerId) {
  const c = game.chests.find(x => x.id === chestId);
  if (!c || c.opened) return;
  const p = game.players.find(x => x.id === peerId);
  if (!p) return;
  const dx = c.x - (p.x + p.w / 2), dy = c.y - (p.y + p.h / 2);
  if (dx * dx + dy * dy > 120 * 120) {
    if (peerId === game.localPlayerId) toast('너무 멀어요.');
    return;
  }
  c.opened = true;
  const items = (c.contents || []).map(it => ({ ...it }));
  c.contents = [];
  // Opening a chest also heals every player to full — rewards progression.
  for (const pl of game.players) {
    const maxHp = pl.maxHp || 100;
    pl.hp = maxHp;
    if (pl.id === game.localPlayerId) setHudHp(pl.hp);
  }
  if (peerId === game.localPlayerId) {
    for (const item of items) {
      const ok = acquireItem(item);
      if (!ok) pushDrop(item, c.x, c.y + 20);   // inventory full → drop at chest
    }
    renderInventory(game.inventory);
  } else {
    net.send(peerId, { t: 'grant_items', items });
  }
}

// Unified acquire path — auto-learns recipes, otherwise adds to inventory.
function acquireItem(item) {
  if (item.kind === 'recipe' && item.recipeId) {
    if (!game.inventory.learnedRecipes.has(item.recipeId)) {
      game.inventory.learnedRecipes.add(item.recipeId);
      toast('레시피 습득: ' + (RECIPES[item.recipeId]?.name || item.name));
    } else {
      toast('이미 배운 레시피: ' + (RECIPES[item.recipeId]?.name || item.name));
    }
    return true;
  }
  const slot = addItem(game.inventory, item);
  if (slot < 0) { toast('인벤토리 가득 참: ' + item.name); return false; }
  toast('획득: ' + item.name);
  return true;
}

// ---------- Door interaction ----------
function showDoorMenu(door, sx, sy) {
  const label = door.kind === 'exit'
    ? `🚪 다음 층으로 (${game.floor?.name})`
    : `🚪 방 ${door.fromRoom + 1} → ${door.toRoom + 1}`;

  if (door.open) {
    showContextMenu(sx, sy, label, [{ label: '이미 열린 문', onSelect: () => {} }]);
    return;
  }
  // Does the player have a matching key?
  const keySlot = findMatchingKey(door);
  if (keySlot < 0) {
    showContextMenu(sx, sy, label, [
      { label: '🗝 열쇠 없음 — 상자에서 찾으세요', onSelect: () => {} },
    ]);
    return;
  }
  const keyItem = game.inventory.slots[keySlot];
  showContextMenu(sx, sy, label, [
    { label: `열기 (${keyItem.icon} ${keyItem.name})`,
      onSelect: () => requestOpenDoor(door.id, keyItem.id, keySlot) },
  ]);
}

function findMatchingKey(door) {
  const slots = game.inventory.slots;
  const want = door.kind === 'exit' ? 'exit' : door.id;
  for (let i = 0; i < slots.length; i++) {
    const it = slots[i];
    if (it && it.kind === 'key' && it.targetDoorId === want) return i;
  }
  return -1;
}

function requestOpenDoor(doorId, keyItemId, keySlot) {
  if (game.amHost) {
    hostTryOpenDoor(doorId, game.localPlayerId, keyItemId, keySlot);
  } else {
    net.send(net.hostId, { t: 'req_open_door', doorId, keyItemId });
    // Also remove the key locally on the guest (optimistic)
    if (keySlot >= 0) {
      removeItem(game.inventory, keySlot);
      renderInventory(game.inventory);
    }
  }
}

function hostTryOpenDoor(doorId, peerId, keyItemId, keySlotHint) {
  const d = game.doors.find(x => x.id === doorId);
  if (!d || d.open) return;
  // Consume key. For the local host, match by id in our inventory.
  if (peerId === game.localPlayerId) {
    let slot = (keySlotHint != null) ? keySlotHint : -1;
    if (slot < 0 || !(game.inventory.slots[slot]?.id === keyItemId)) {
      // fallback: re-locate
      slot = findMatchingKey(d);
    }
    if (slot < 0) { toast('열쇠가 필요합니다.'); return; }
    removeItem(game.inventory, slot);
    renderInventory(game.inventory);
  }
  // (For remote peers, we trust the client removed its own key — we're not
  // mirroring their inventory on the host for this demo.)

  openDoorTiles(game.world, d);
  if (d.kind === 'room') {
    // Activate all monsters in the target room
    for (const m of game.monsters) {
      if (m.roomIndex === d.toRoom) m.active = true;
    }
    game.roomEntered[d.toRoom] = true;
    toast(`방 ${d.toRoom + 1} 열림! 몬스터 활성화`);
    recomputeClearedStates();
    trySpawnChestsForRoom(d.toRoom);   // in case room has 0 monsters (shelter)
  } else if (d.kind === 'exit') {
    toast('다음 층으로 이동합니다...');
    setTimeout(() => advanceFloor(), 300);
  }
  updateMapState();
}

// ---------- Drop pickup ----------
function requestPickup(dropId) {
  if (game.amHost) hostTryPickupDrop(dropId, game.localPlayerId);
  else net.send(net.hostId, { t: 'req_pickup', dropId });
}

function hostTryPickupDrop(dropId, peerId) {
  const i = game.drops.findIndex((d) => d.id === dropId);
  if (i < 0) return;
  const drop = game.drops[i];
  const p = game.players.find((x) => x.id === peerId);
  if (!p) return;
  const dx = drop.x - (p.x + p.w / 2), dy = drop.y - (p.y + p.h / 2);
  if (dx * dx + dy * dy > 120 * 120) {
    if (peerId === game.localPlayerId) toast('너무 멀어요.');
    return;
  }
  // Remove from world, then try to acquire. If acquire fails (inventory
  // full), push the drop back so the item — critically keys — isn't lost.
  game.drops.splice(i, 1);
  const item = cloneDropAsItem(drop);
  if (peerId === game.localPlayerId) {
    const ok = acquireItem(item);
    if (!ok) pushDrop(item, drop.x, drop.y);
    renderInventory(game.inventory);
  } else {
    net.send(peerId, { t: 'grant_item', item });
  }
}

// ---------- Inventory ----------
function onInventorySlotContext(slotIndex, sx, sy) {
  const item = game.inventory.slots[slotIndex];
  if (!item) return;
  const actions = [{ label: '아이템 상태', onSelect: () => openStatusModal(item) }];
  if (item.kind === 'equipment') {
    actions.push({ label: '장착', onSelect: () => equipFromInventory(slotIndex) });
  }
  if (item.kind === 'dish' || item.kind === 'food') {
    actions.push({ label: '먹기', onSelect: () => eatFromInventory(slotIndex) });
  }
  if (item.kind === 'recipe') {
    actions.push({ label: '배우기', onSelect: () => learnRecipe(slotIndex) });
  }
  actions.push({ label: '아이템 버리기', onSelect: () => dropFromInventory(slotIndex) });
  showContextMenu(sx, sy, item.name, actions);
}

function onEquipSlotContext(slotKey, sx, sy) {
  const item = game.inventory.equip[slotKey];
  if (!item) return;
  showContextMenu(sx, sy, `[장착] ${item.name}`, [
    { label: '아이템 상태', onSelect: () => openStatusModal(item) },
    { label: '해제', onSelect: () => {
      if (unequipSlot(game.inventory, slotKey)) renderInventory(game.inventory);
      else toast('인벤토리가 가득 찼습니다.');
    } },
  ]);
}

function equipFromInventory(slotIndex) {
  const item = game.inventory.slots[slotIndex];
  if (!item || item.kind !== 'equipment') return;
  // Pick the first empty equip slot, or the first slot (swap)
  let target = EQUIP_SLOTS.find(s => !game.inventory.equip[s]) || EQUIP_SLOTS[0];
  if (equipSlot(game.inventory, target, slotIndex)) {
    toast('장착: ' + item.name);
    renderInventory(game.inventory);
  }
}

function eatFromInventory(slotIndex) {
  const item = game.inventory.slots[slotIndex];
  if (!item) return;
  const me = game.players.find(p => p.id === game.localPlayerId);
  if (!me) return;
  const eff = item.effect || {};
  const perm = game.inventory.permanent;

  // Permanent effects apply FIRST so the heal respects the new HP cap.
  let permMsg = '';
  if (eff.permanentDmg)   { perm.dmgBonus   += eff.permanentDmg;  permMsg += ` 근접피해 +${(eff.permanentDmg*100).toFixed(0)}%`; }
  if (eff.permanentHpMax) { perm.hpMaxBonus += eff.permanentHpMax; permMsg += ` 최대HP +${eff.permanentHpMax}`; }
  if (eff.permanentDef != null) { perm.defenseMult *= eff.permanentDef; permMsg += ` 방어 ×${eff.permanentDef}`; }

  if (eff.heal) {
    const maxHp = (me.maxHp || 100) + (computeStats(game.inventory).hpMaxBonus || 0);
    me.hp = Math.min(maxHp, me.hp + eff.heal);
    if (game.amHost) setHudHp(me.hp);
  }
  if (eff.buffDmg)  game.inventory.buffs.push({ kind: 'dmg', mult: eff.buffDmg,  remaining: eff.buffDur || 20 });
  if (eff.buffDef)  game.inventory.buffs.push({ kind: 'def', mult: eff.buffDef,  remaining: eff.buffDur || 20 });

  // Food-based light heal proportional to freshness.
  if (item.kind === 'food') {
    const f = Math.max(0, item.freshness);
    const heal = Math.round(6 * (f / 100));
    if (heal > 0) me.hp = Math.min((me.maxHp || 100), me.hp + heal);
  }

  removeItem(game.inventory, slotIndex);
  renderInventory(game.inventory);
  if (permMsg) toast(`전설 효과 획득:${permMsg}`, 4500);
  else toast('먹음: ' + item.name);
}

function learnRecipe(slotIndex) {
  const item = game.inventory.slots[slotIndex];
  if (!item || item.kind !== 'recipe' || !item.recipeId) return;
  if (game.inventory.learnedRecipes.has(item.recipeId)) {
    toast('이미 배운 레시피');
    return;
  }
  game.inventory.learnedRecipes.add(item.recipeId);
  removeItem(game.inventory, slotIndex);
  renderInventory(game.inventory);
  toast('레시피 습득: ' + (RECIPES[item.recipeId]?.name || item.name));
}

function dropFromInventory(slotIndex) {
  const item = removeItem(game.inventory, slotIndex);
  if (!item) return;
  renderInventory(game.inventory);
  if (game.amHost) {
    const me = game.players.find((p) => p.id === game.localPlayerId);
    if (!me) return;
    game.drops.push({
      id: item.id, defId: item.defId,
      x: me.x + me.w / 2 + me.facing * 30, y: me.y + me.h / 2,
      kind: item.kind, freshness: item.freshness ?? 100,
      decayPerSec: item.decayPerSec ?? (ITEM_DEFS[item.defId]?.decayPerSec || 1),
      targetDoorId: item.targetDoorId,
    });
  } else {
    net.send(net.hostId, { t: 'req_drop', item });
  }
  toast('버림: ' + item.name);
}

function onKeyE() { toggleInventory(); }
function onKeyM() { toggleMap(); updateMapState(); }
function onKeyT() {
  if (!game.amHost || !game.testMode) return;
  toggleTest();
  refreshTestPicker();
}
function onDevSkip() {
  if (!game.amHost) { toast('호스트만 층 스킵 가능'); return; }
  toast('[DEV] 층 스킵');
  advanceFloor();
}

function toggleInventory(force) {
  const next = force !== undefined ? force : !game.invOpen;
  game.invOpen = next;
  document.getElementById('inv-panel').classList.toggle('hidden', !next);
  if (next) renderInventory(game.inventory);
}

// ---------- Room/floor orchestration ----------
function recomputeClearedStates() {
  if (!game.world) return;
  const n = game.world.rooms.length;
  const cleared = new Array(n).fill(true);
  for (const m of game.monsters) {
    if (m.alive && m.active) cleared[m.roomIndex] = false;
  }
  game.cleared = cleared;
}

// Chest-spawn policy: for each room, spawn up to (1 + extraChests) chests
// once roomEntered && cleared. Primary chest (index 0) contains the key
// to the next door plus floor-specific extras; bonus chests contain random
// loot from the floor's pool (treasure floors).
function trySpawnChestsForRoom(roomIndex) {
  if (!game.world || !game.floor) return;
  if (!game.roomEntered[roomIndex]) return;
  if (!game.cleared[roomIndex]) return;
  const roomDef = game.floor.rooms[roomIndex] || {};
  const expected = 1 + (roomDef.extraChests || 0);
  while (game.chestSpawned[roomIndex] < expected) {
    const chestIndex = game.chestSpawned[roomIndex];
    const pos = chestPosition(roomIndex, chestIndex);
    const contents = chestContents(roomIndex, chestIndex);
    game.chests.push(createChest(roomIndex, pos.x, pos.y, contents));
    game.chestSpawned[roomIndex]++;
  }
}

function chestPosition(roomIndex, chestIndex) {
  const base = roomCenterOnGround(game.world, roomIndex);
  const offset = chestIndex === 0 ? 0 : (chestIndex % 2 === 1 ? -TILE * 3 : TILE * 3);
  return { x: base.x + offset, y: base.y };
}

function chestContents(roomIndex, chestIndex) {
  const floor = game.floor;
  const isLast = roomIndex === game.world.rooms.length - 1;
  const items = [];

  if (chestIndex === 0) {
    if (isLast) {
      items.push(createKey('exit', `${floor.nameEn || '?'} Exit`));
      for (const defId of (floor.finalLoot || [])) items.push(createItem(defId));
    } else {
      const doorId = 'd-' + roomIndex + '-' + (roomIndex + 1);
      items.push(createKey(doorId, `방 ${roomIndex + 1}→${roomIndex + 2}`));
    }
    for (const defId of (floor.rooms[roomIndex].extraLoot || [])) items.push(createItem(defId));
  } else {
    const pool = floor.bonusLootPool || ['slime_jelly', 'mushroom_cap'];
    items.push(createItem(pool[Math.floor(Math.random() * pool.length)]));
  }
  return items;
}

function advanceFloor() {
  if (!game.amHost) return;
  const next = game.floorIndex + 1;
  if (next >= FLOORS.length) {
    toast('🎉 모든 층을 클리어했습니다! (데모 완료)', 8000);
    return;
  }
  const seed = randomSeed();
  loadFloor(next, seed);
  // Respawn all players at the new floor's spawn point
  for (const p of game.players) {
    p.x = game.world.playerSpawn.x;
    p.y = game.world.playerSpawn.y;
    p.vx = 0; p.vy = 0;
    p.hp = p.maxHp;
  }
  setHudFloor(game.floorIndex + 1);
  setHudHp(100);
  toast(`[${game.floorIndex + 1}층] ${game.floor.name} — ${game.floor.theme}`, 5000);
  // Tell every guest to (re)generate too
  net.sendAll({ t: 'floor', seed, floorIndex: game.floorIndex });
}

function updateMapState() {
  if (!game.world) return;
  setMapState({
    rooms: game.world.rooms,
    currentIndex: game.currentRoomIndex,
    cleared: game.cleared,
    onTravel: () => {},       // map is now read-only (travel is via doors + keys)
  });
  // Determine current room from local player's x
  const me = game.players.find(p => p.id === game.localPlayerId);
  if (me) {
    const col = Math.floor((me.x + me.w / 2) / TILE);
    for (let i = 0; i < game.world.rooms.length; i++) {
      const r = game.world.rooms[i];
      if (col >= r.x && col < r.x + r.w) { game.currentRoomIndex = i; break; }
    }
  }
  setHudRoom(game.currentRoomIndex + 1);
  setHudMapPulse(false);          // the pulse meant "next room available via teleport"
  setHudNextVisible(false);
}

// ---------- Main loop ----------
let lastT = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;

  if (game.started && game.world) {
    updateMouseWorld();
    if (game.amHost) hostTick(dt);
    else guestTick(dt);

    if (!game.floor?.freshnessPaused) tickInventoryFreshness(game.inventory, dt);
    tickBuffs(game.inventory, dt);
    if (game.invOpen) {
      renderInventory(game.inventory);
      const me = game.players.find((p) => p.id === game.localPlayerId);
      renderStatus(me, game.inventory, classDef(me?.class)?.name);
    }

    const me = game.players.find((p) => p.id === game.localPlayerId);
    if (me) centerCameraOn(game.camera, me.x + me.w / 2, me.y + me.h / 2, game.world);

    render(ctx, game.camera, game.world, game.monsters, game.drops,
           game.players, game.projectiles, game.localPlayerId,
           game.doors, game.chests, game.cookpots);
  }
  requestAnimationFrame(loop);
}

function updateMouseWorld() {
  game.mouseWorld.x = mouse.x + game.camera.x;
  game.mouseWorld.y = mouse.y + game.camera.y;
}

function buildLocalInput() {
  return {
    left: keys.left, right: keys.right, jump: keys.jump,
    attack: mouse.leftDown,
    mouseWorldX: game.mouseWorld.x,
    mouseWorldY: game.mouseWorld.y,
  };
}

// ---- Host simulation ----
let _stateSendAccum = 0;
function hostTick(dt) {
  game.hostTick++;
  const inputs = new Map(game.lastInputByPeer);
  inputs.set(game.localPlayerId, buildLocalInput());

  for (const p of game.players) {
    if (p.hp <= 0) continue;
    const inp = inputs.get(p.id) || { left: false, right: false, jump: false, attack: false };
    stepPlayer(p, inp, dt, game.world);

    if (p.attackFresh) {
      const cls = classDef(p.class);
      const weapon = cls.weapon;
      const dmgBonus = (p.id === game.localPlayerId)
        ? computeStats(game.inventory).dmgBonus : 0;
      const dmgMult = 1 + dmgBonus;
      if (weapon.type === 'ranged') {
        const aimX = inp.mouseWorldX ?? (p.x + p.facing * 100);
        const aimY = inp.mouseWorldY ?? (p.y + p.h / 2);
        const pr = createProjectile(p, weapon, aimX, aimY);
        pr.damage = Math.round(pr.damage * dmgMult);
        game.projectiles.push(pr);
      } else {
        const ab = attackBox(p);
        if (ab) {
          for (const m of game.monsters) {
            if (!m.alive || !m.active) continue;
            if (rectsOverlap(ab, { x: m.x, y: m.y, w: m.w, h: m.h })) {
              const drops = damageMonster(m, weapon.damage * dmgMult);
              if (drops) for (const d of drops) pushDrop(d, m.x + m.w / 2, m.y + m.h / 2);
            }
          }
        }
      }
    }
  }

  // Projectiles
  const aliveProj = [];
  for (const pr of game.projectiles) {
    if (!stepProjectile(pr, dt, game.world)) continue;
    let consumed = false;
    for (const m of game.monsters) {
      if (!m.alive || !m.active) continue;
      if (projectileHitsRect(pr, m.x, m.y, m.w, m.h)) {
        const drops = damageMonster(m, pr.damage);
        if (drops) for (const d of drops) pushDrop(d, m.x + m.w / 2, m.y + m.h / 2);
        consumed = true; break;
      }
    }
    if (!consumed) aliveProj.push(pr);
  }
  game.projectiles = aliveProj;

  // Monsters
  for (const m of game.monsters) {
    const ev = updateMonster(m, dt, game.world, game.players);
    if (ev) {
      const target = game.players.find((p) => p.id === ev.targetId);
      if (target && (target.hitFlash || 0) <= 0) {
        let incoming = ev.damage;
        if (target.id === game.localPlayerId) {
          incoming *= computeStats(game.inventory).defenseMult;
        }
        target.hp = Math.max(0, target.hp - incoming);
        target.hitFlash = 0.5;
        if (target.id === game.localPlayerId) setHudHp(target.hp);
      }
    }
  }

  // Freshness decay on world drops (unless the floor pauses it)
  if (!game.floor?.freshnessPaused) {
    for (const d of game.drops) {
      if (d.kind === 'food') {
        d.freshness -= d.decayPerSec * dt;
        if (d.freshness < -20) d.freshness = -20;
      }
    }
    game.drops = game.drops.filter(d => !(d.kind === 'food' && d.freshness <= -20));
  }

  // Rooms clear → chests spawn
  recomputeClearedStates();
  for (let i = 0; i < game.world.rooms.length; i++) {
    trySpawnChestsForRoom(i);
  }

  // Track which room the local host is in (for HUD display)
  const me = game.players.find(p => p.id === game.localPlayerId);
  if (me) {
    const col = Math.floor((me.x + me.w / 2) / TILE);
    for (let i = 0; i < game.world.rooms.length; i++) {
      const r = game.world.rooms[i];
      if (col >= r.x && col < r.x + r.w) { game.currentRoomIndex = i; break; }
    }
    setHudRoom(game.currentRoomIndex + 1);
  }

  // Broadcast
  _stateSendAccum += dt;
  if (_stateSendAccum >= 1 / 20 && net.conns.size > 0) {
    _stateSendAccum = 0;
    net.sendAll({
      t: 'state',
      tick: game.hostTick,
      currentRoomIndex: game.currentRoomIndex,
      cleared: game.cleared,
      roomEntered: game.roomEntered,
      players: game.players.map(p => ({
        id: p.id, name: p.name, class: p.class,
        x: p.x, y: p.y, vx: p.vx, vy: p.vy, facing: p.facing,
        hp: p.hp, attackT: p.attackT, cooldown: p.cooldown,
        attackAngle: p.attackAngle, hitFlash: p.hitFlash,
      })),
      monsters: game.monsters.map(m => ({
        id: m.id, defId: m.defId, roomIndex: m.roomIndex,
        x: m.x, y: m.y, w: m.w, h: m.h,
        hp: m.hp, maxHp: m.maxHp, vx: m.vx,
        state: m.state, windupTimer: m.windupTimer, hitFlash: m.hitFlash,
        active: m.active,
      })),
      drops: game.drops.map(d => ({
        id: d.id, defId: d.defId, x: d.x, y: d.y, kind: d.kind,
        freshness: d.freshness, decayPerSec: d.decayPerSec,
        targetDoorId: d.targetDoorId,
      })),
      projectiles: game.projectiles.map(pr => ({
        id: pr.id, kind: pr.kind, ownerId: pr.ownerId,
        x: pr.x, y: pr.y, vx: pr.vx, vy: pr.vy, radius: pr.radius, life: pr.life,
      })),
      doors: game.doors.map(d => ({ id: d.id, open: d.open })),
      chests: game.chests.map(c => ({
        id: c.id, roomIndex: c.roomIndex, x: c.x, y: c.y, opened: c.opened,
      })),
    });
  }
}

function pushDrop(item, x, y) {
  game.drops.push({
    id: item.id, defId: item.defId,
    x, y, kind: item.kind,
    freshness: item.freshness ?? 100,
    decayPerSec: item.decayPerSec ?? (ITEM_DEFS[item.defId]?.decayPerSec ?? 1),
    targetDoorId: item.targetDoorId,
  });
}

let _inputSendAccum = 0;
function guestTick(dt) {
  _inputSendAccum += dt;
  if (_inputSendAccum >= 1 / 30 && net.conns.size > 0) {
    _inputSendAccum = 0;
    net.send(net.hostId, { t: 'input', ...buildLocalInput() });
  }
}
