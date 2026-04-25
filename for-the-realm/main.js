// main.js — glue for For the Realm.
// Host owns Combat state, broadcasts snapshots on every change.
// Guests send inputs and render the latest snapshot.
(function () {
  'use strict';

  const ENEMY_TURN_DELAY_MS = 700;   // pause before enemy acts
  const ENEMY_RESOLVE_MS   = 1100;   // how long enemy dice+damage stay visible
  const DICE_ANIM_MS       = 550;    // local dice shake duration

  const el = id => document.getElementById(id);

  // ---------- DOM ----------
  const lobby = el('lobby');
  const preConnect = el('preConnect');
  const roomInfo = el('roomInfo');
  const codeDisp = el('codeDisp');
  const playerListEl = el('playerList');
  const startBtn = el('startBtn');
  const lobbyErr = el('lobbyErr');
  const lobbyErr2 = el('lobbyErr2');
  const combatEl = el('combat');
  const heroesBox = el('heroes');
  const enemiesBox = el('enemies');
  const turnWho = el('whoTag');
  const turnHint = el('hintTag');
  const turnWave = el('waveTag');
  const relicTags = el('relicTags');
  const actionPrompt = el('actionPrompt');
  const actionRow = el('actionRow');
  const logPanel = el('logPanel');
  const debugEl = el('debug');
  const lootOverlay = el('lootOverlay');
  const lootPicks = el('lootPicks');
  const lootWaveTag = el('lootWaveTag');
  const lootWaiting = el('lootWaiting');
  const endBanner = el('endBanner');
  const endTitle = el('endTitle');
  const endSub = el('endSub');
  const endBtn = el('endBtn');
  // Map + intro
  const mapScreen = el('mapScreen');
  const mapSvg    = el('mapSvg');
  const mapSubtitle = el('mapSubtitle');
  const flavorLoc = el('flavorLoc');
  const flavorText = el('flavorText');
  const flavorHint = el('flavorHint');
  const partyList  = el('partyList');
  const relicList  = el('relicList');
  const introOverlay = el('introOverlay');
  const introBtn  = el('introBtn');
  const introTitle = el('introTitle');

  // ---------- game state ----------
  const game = {
    localName: '',
    players: [],
    state: null,
    prevState: null,
    snapshotReceivedAt: 0,
    phase: 'preconnect',
    localHero: null,
    localActionTarget: null,
    animsByKey: {},
    lastDiceFp: '',
    pendingEnemyTimeout: null,
    // HP tracking for impact detection — keyed 'h0'..'h2' / 'e0'..'eN'
    lastHp: {},
    pendingImpacts: [],         // [{selector, text, kind:'dmg'|'heal'|'miss'}]
  };

  // ==========================================================
  // ART — inline SVG templates for portraits and dice faces.
  // Kept in JS so we can parameterise palette without asset files.
  // ==========================================================
  const PORTRAITS = {
    hunter: () => `
      <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
        <defs><linearGradient id="hGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#4a7a42"/><stop offset="1" stop-color="#2d4a28"/>
        </linearGradient></defs>
        <circle cx="50" cy="50" r="46" fill="#0f0d14"/>
        <path d="M28 68 Q50 40 72 68 L72 96 L28 96 Z" fill="url(#hGrad)"/>
        <path d="M28 58 Q50 26 72 58 L72 62 Q50 44 28 62 Z" fill="#5a8a50" opacity="0.8"/>
        <circle cx="50" cy="60" r="13" fill="#e8c4a0"/>
        <path d="M42 57 Q45 55 46 57 M54 57 Q57 55 58 57" stroke="#2a1a14" stroke-width="1.5" fill="none"/>
        <path d="M45 64 Q50 66 55 64" stroke="#2a1a14" stroke-width="1.2" fill="none"/>
        <path d="M18 30 Q50 22 82 30 L78 34 Q50 28 22 34 Z" fill="#6a4028"/>
        <path d="M22 30 Q22 55 22 80" stroke="#d4a868" stroke-width="1.5" fill="none"/>
        <circle cx="36" cy="56" r="2.5" fill="#fff"/><circle cx="36" cy="56" r="1.2" fill="#1a2810"/>
        <circle cx="64" cy="56" r="2.5" fill="#fff"/><circle cx="64" cy="56" r="1.2" fill="#1a2810"/>
      </svg>`,
    blacksmith: () => `
      <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
        <defs><linearGradient id="bGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#8a4030"/><stop offset="1" stop-color="#5a2818"/>
        </linearGradient></defs>
        <circle cx="50" cy="50" r="46" fill="#0f0d14"/>
        <path d="M20 72 L24 56 L34 52 L34 96 L20 96 Z M80 72 L76 56 L66 52 L66 96 L80 96 Z" fill="#9a9a9a"/>
        <path d="M30 96 L30 56 Q50 48 70 56 L70 96 Z" fill="url(#bGrad)"/>
        <rect x="34" y="54" width="32" height="4" fill="#d4b868"/>
        <circle cx="50" cy="58" r="15" fill="#d4a890"/>
        <path d="M36 50 Q50 42 64 50 L62 56 Q50 50 38 56 Z" fill="#4a3020"/>
        <circle cx="43" cy="58" r="2.2" fill="#fff"/><circle cx="43" cy="58" r="1.1" fill="#1a1410"/>
        <circle cx="57" cy="58" r="2.2" fill="#fff"/><circle cx="57" cy="58" r="1.1" fill="#1a1410"/>
        <path d="M42 66 Q50 68 58 66 Q58 70 50 70 Q42 70 42 66 Z" fill="#8a5c4c"/>
        <rect x="44" y="64" width="12" height="2" fill="#6a3828"/>
        <rect x="75" y="60" width="18" height="10" fill="#5a5a5a" transform="rotate(25 84 65)"/>
        <rect x="82" y="60" width="3" height="30" fill="#6a4828" transform="rotate(25 84 65)"/>
      </svg>`,
    scholar: () => `
      <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
        <defs><linearGradient id="sGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#3a4a8a"/><stop offset="1" stop-color="#202a5a"/>
        </linearGradient></defs>
        <circle cx="50" cy="50" r="46" fill="#0f0d14"/>
        <path d="M25 96 Q25 60 50 52 Q75 60 75 96 Z" fill="url(#sGrad)"/>
        <path d="M28 30 Q50 22 72 30 L72 50 Q50 42 28 50 Z" fill="#2a2050"/>
        <circle cx="50" cy="52" r="13" fill="#ecd8c0"/>
        <path d="M40 46 Q50 44 60 46" stroke="#d4d8f0" stroke-width="2" fill="none"/>
        <circle cx="44" cy="52" r="2.2" fill="#fff"/><circle cx="44" cy="52" r="1.1" fill="#2030a0"/>
        <circle cx="56" cy="52" r="2.2" fill="#fff"/><circle cx="56" cy="52" r="1.1" fill="#2030a0"/>
        <path d="M44 58 Q50 60 56 58" stroke="#8a7068" stroke-width="1.2" fill="none"/>
        <path d="M28 70 Q50 66 72 70" stroke="#d4b868" stroke-width="1" fill="none" opacity="0.8"/>
        <rect x="40" y="76" width="20" height="14" rx="2" fill="#ecd8a0" stroke="#8a5c20" stroke-width="1"/>
        <path d="M42 80 L58 80 M42 84 L58 84 M42 88 L54 88" stroke="#5a3820" stroke-width="0.7"/>
        <circle cx="72" cy="30" r="4" fill="#ffe878" opacity="0.9"/>
        <circle cx="72" cy="30" r="8" fill="none" stroke="#ffe878" stroke-width="0.8" opacity="0.5"/>
      </svg>`,
    bandit: () => `
      <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
        <circle cx="50" cy="50" r="46" fill="#0f0d14"/>
        <path d="M24 96 Q24 62 50 56 Q76 62 76 96 Z" fill="#3a332a"/>
        <path d="M28 36 Q50 28 72 36 L72 50 Q50 42 28 50 Z" fill="#2a2418"/>
        <circle cx="50" cy="54" r="14" fill="#c8a488"/>
        <path d="M34 54 L46 58 L46 62 L34 58 Z" fill="#1a1108"/>
        <path d="M66 54 L54 58 L54 62 L66 58 Z" fill="#1a1108"/>
        <path d="M38 56 L44 60 M62 56 L56 60" stroke="#e6dcc8" stroke-width="1"/>
        <circle cx="40" cy="58" r="1.3" fill="#ff6050"/>
        <circle cx="60" cy="58" r="1.3" fill="#ff6050"/>
        <path d="M42 68 Q50 66 58 68" stroke="#3a1410" stroke-width="1.5" fill="none"/>
        <path d="M74 50 L92 70 L88 72 L72 54 Z" fill="#b0b8c0" opacity="0.9"/>
        <path d="M72 52 L76 48 L78 52 L74 56 Z" fill="#6a4828"/>
      </svg>`,
    archer: () => `
      <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
        <circle cx="50" cy="50" r="46" fill="#0f0d14"/>
        <path d="M26 96 Q26 62 50 56 Q74 62 74 96 Z" fill="#4a3a2a"/>
        <path d="M30 38 Q50 30 70 38 L68 52 Q50 44 32 52 Z" fill="#3a2a1a"/>
        <circle cx="50" cy="56" r="13" fill="#d4b090"/>
        <path d="M40 52 Q45 50 46 52 M54 52 Q59 50 60 52" stroke="#2a1a10" stroke-width="1.5" fill="none"/>
        <circle cx="42" cy="58" r="1.8" fill="#1a1108"/>
        <circle cx="58" cy="58" r="1.8" fill="#1a1108"/>
        <path d="M44 66 Q50 68 56 66" stroke="#2a1a10" stroke-width="1.2" fill="none"/>
        <path d="M14 30 Q6 50 14 72" stroke="#8a5830" stroke-width="2.2" fill="none"/>
        <path d="M14 30 L14 72" stroke="#d4b868" stroke-width="0.6" fill="none"/>
        <path d="M10 50 L20 50 L28 46 L28 54 L20 50" fill="#c8a878" stroke="#6a4020" stroke-width="0.6"/>
      </svg>`,
    ogre: () => `
      <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
        <circle cx="50" cy="50" r="46" fill="#0f0d14"/>
        <path d="M14 96 Q14 52 50 48 Q86 52 86 96 Z" fill="#4a5a38"/>
        <circle cx="50" cy="44" r="22" fill="#6a7a50"/>
        <path d="M36 28 Q50 18 64 28 L60 36 Q50 28 40 36 Z" fill="#3a4a28"/>
        <circle cx="42" cy="42" r="3" fill="#ffdd40"/>
        <circle cx="42" cy="42" r="1.5" fill="#1a1410"/>
        <circle cx="58" cy="42" r="3" fill="#ffdd40"/>
        <circle cx="58" cy="42" r="1.5" fill="#1a1410"/>
        <path d="M36 54 L64 54 L62 60 L38 60 Z" fill="#1a1006"/>
        <path d="M40 54 L42 60 L42 54 M52 54 L54 60 L54 54 M60 54 L58 60 L58 54" fill="#e8e0c8"/>
        <path d="M38 30 L42 22 L44 30 M56 30 L58 22 L62 30" fill="#e8e0c8"/>
        <path d="M78 40 L92 88 L80 90 L72 46 Z" fill="#6a4828"/>
        <circle cx="78" cy="40" r="6" fill="#a89080"/>
        <circle cx="76" cy="38" r="1.4" fill="#3a2818"/>
        <circle cx="80" cy="41" r="1.4" fill="#3a2818"/>
      </svg>`,
  };

  // Simple d6 faces — dots laid out on a 3x3 grid.
  const PIP_LAYOUTS = {
    1: [[1,1]],
    2: [[0,0],[2,2]],
    3: [[0,0],[1,1],[2,2]],
    4: [[0,0],[0,2],[2,0],[2,2]],
    5: [[0,0],[0,2],[1,1],[2,0],[2,2]],
    6: [[0,0],[0,2],[1,0],[1,2],[2,0],[2,2]],
  };
  function dieFaceSVG(value) {
    const pips = PIP_LAYOUTS[value] || [];
    const d = 100/4;       // margin step
    const r = 6;
    const dots = pips.map(([row,col]) => {
      const cx = 25 + col * 25;
      const cy = 25 + row * 25;
      return `<circle class="pip" cx="${cx}" cy="${cy}" r="${r}"/>`;
    }).join('');
    return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">${dots}</svg>`;
  }

  function portraitFor(kindKey) {
    const fn = PORTRAITS[kindKey];
    return fn ? fn() : '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#444"/></svg>';
  }

  // ---------- input -> combat bridge ----------
  // Public "sendInput" style: on host, executes locally; on guest, sends over net.
  function sendGameInput(input) {
    if (Net.role === 'host') {
      handleHostInput(Net.myId, input);
    } else {
      Net.sendInput(input);
    }
  }

  // Only the host actually mutates state.
  function handleHostInput(playerId, input) {
    if (!input) return;
    if (input.cmd === 'claim') {
      const target = input.hero;
      const player = game.players.find(p => p.id === playerId);
      if (!player) return;
      if (target && game.players.some(p => p.hero === target && p.id !== playerId)) return;
      player.hero = target || null;
      broadcastLobby();
      renderLobby();
      return;
    }
    if (input.cmd === 'startRun') {
      if (playerId !== Net.myId) return;  // only host can start
      startRun();
      return;
    }
    if (input.cmd === 'backToLobby') {
      if (playerId !== Net.myId) return;
      returnToLobby();
      return;
    }

    // Combat inputs — require state + matching hero
    if (!game.state || game.state.phase === 'won' || game.state.phase === 'lost') return;

    if (input.cmd === 'pickLoot') {
      if (game.state.phase !== 'loot') return;
      if (!isAnyPartyMember(playerId)) return;
      const r = Combat.pickLoot(game.state, input.relicId);
      if (r.ok) afterStateChange();
      return;
    }

    if (input.cmd === 'introContinue') {
      if (playerId !== Net.myId) return;   // only host advances past intro
      if (game.state.phase !== 'intro') return;
      game.state.phase = 'map';
      afterStateChange();
      return;
    }

    if (input.cmd === 'moveMap') {
      if (game.state.phase !== 'map') return;
      if (!isAnyPartyMember(playerId)) return;
      const moveRes = Overworld.move(game.state, input.nodeId);
      if (!moveRes.ok) return;
      // React to node type: combat / boss trigger encounter; rest heals; start is noop.
      const n = moveRes.node;
      if (n.type === 'combat' || n.type === 'boss') {
        Combat.startEncounter(game.state, n.id, n.encType);
      } else if (n.type === 'rest') {
        Combat.restAtNode(game.state);
        Overworld.markCompleted(game.state.map, n.id);
      }
      afterStateChange();
      return;
    }

    // Turn-gated combat inputs
    const cur = game.state.current;
    if (!cur || cur.kind !== 'hero') return;
    const hero = game.state.heroes[cur.idx];
    if (!hero) return;
    // owner check: only the claiming player (or host acting for unclaimed) may act
    const ownerId = hero.assignedTo;
    if (ownerId !== null && ownerId !== playerId) return;
    if (ownerId === null && playerId !== Net.myId) return;   // host acts for bots

    switch (input.cmd) {
      case 'pickAction':  Combat.pickAction(game.state, cur.idx, input.action); afterStateChange(); break;
      case 'pickTarget':  Combat.pickTarget(game.state, cur.idx, input.targetIdx); afterStateChange(); break;
      case 'toggleLock':  Combat.toggleLock(game.state, cur.idx, input.slot); afterStateChange(); break;
      case 'reroll':      Combat.rerollUnlocked(game.state, cur.idx); afterStateChange(); break;
      case 'confirm':     Combat.confirmAction(game.state, cur.idx); afterStateChange(); break;
      case 'cancelAction': game.state.actionState = null; afterStateChange(); break;
    }
  }

  function isAnyPartyMember(playerId) {
    // host always counts; any guest claiming a hero counts
    if (playerId === Net.myId) return true;
    return game.players.some(p => p.id === playerId && p.hero);
  }

  // Called after any host-side state mutation that changed the combat state.
  function afterStateChange() {
    // Detect dice changes against the previous state to trigger local anim on host too.
    const fp = diceFingerprint(game.state);
    if (fp && fp !== game.lastDiceFp) {
      game.animsByKey[fp] = performance.now() + DICE_ANIM_MS;
      game.lastDiceFp = fp;
    }
    // Mark the just-cleared combat node as completed once combat returns to map.
    cleanupPostCombat();
    renderRun();
    broadcastCombat();
    scheduleNextEnemyTurnIfNeeded();
  }

  function cleanupPostCombat() {
    const st = game.state;
    if (!st || !st.map) return;
    if (st.phase === 'map' && st.currentEncounter) {
      Overworld.markCompleted(st.map, st.currentEncounter.nodeId);
      st.currentEncounter = null;
    }
  }

  function broadcastLobby() {
    if (Net.role !== 'host') return;
    Net.broadcastSnapshot({ type: 'lobby', players: game.players, phase: game.phase });
  }

  function broadcastCombat() {
    if (Net.role !== 'host') return;
    if (!game.state) return;
    Net.broadcastSnapshot({ type: 'combat', state: Combat.snapshot(game.state) });
  }

  // ---------- host: enemy turn scheduling ----------
  function scheduleNextEnemyTurnIfNeeded() {
    if (Net.role !== 'host' || !game.state) return;
    clearTimeout(game.pendingEnemyTimeout); game.pendingEnemyTimeout = null;
    const st = game.state;
    if (st.phase !== 'combat') return;
    if (!st.current || st.current.kind !== 'enemy') return;
    if (st.enemyActionState) {
      // already acted — schedule clearAnim + advance
      game.pendingEnemyTimeout = setTimeout(() => {
        Combat.clearEnemyAction(game.state);
        Combat.advanceTurn(game.state);
        afterStateChange();
      }, ENEMY_RESOLVE_MS);
    } else {
      // about to act — schedule action
      game.pendingEnemyTimeout = setTimeout(() => {
        Combat.enemyAct(game.state, st.current.idx, Math.random);
        afterStateChange();
      }, ENEMY_TURN_DELAY_MS);
    }
  }

  // ---------- host: start run ----------
  function startRun() {
    const assignments = {};
    for (const p of game.players) if (p.hero) assignments[p.hero] = p.id;
    game.state = Combat.startRun(assignments);
    game.state.map = Overworld.makeMap();
    game.phase = 'intro';
    lobby.classList.add('hidden');
    logPanel.classList.remove('hidden');
    debugEl.classList.remove('hidden');
    renderRun();
    broadcastCombat();
  }

  function returnToLobby() {
    clearTimeout(game.pendingEnemyTimeout); game.pendingEnemyTimeout = null;
    game.state = null;
    game.phase = 'lobby';
    hideAllRunScreens();
    logPanel.classList.add('hidden');
    debugEl.classList.add('hidden');
    lobby.classList.remove('hidden');
    broadcastLobby();
  }

  function hideAllRunScreens() {
    combatEl.classList.add('hidden');
    mapScreen.classList.add('hidden');
    introOverlay.classList.add('hidden');
    lootOverlay.classList.add('hidden');
    endBanner.classList.add('hidden');
  }

  // ---------- lobby lifecycle ----------
  el('hostBtn').addEventListener('click', doHost);
  el('joinBtn').addEventListener('click', doJoin);
  startBtn.addEventListener('click', () => sendGameInput({cmd:'startRun'}));
  endBtn.addEventListener('click', () => sendGameInput({cmd:'backToLobby'}));
  introBtn.addEventListener('click', () => sendGameInput({cmd:'introContinue'}));
  el('nameInput').value = 'Adventurer-' + Math.random().toString(36).slice(2, 5).toUpperCase();

  // Replace lobby tile emoji glyphs with SVG portraits.
  document.querySelectorAll('.heroTile').forEach(tile => {
    const hero = tile.dataset.hero;
    const g = tile.querySelector('.glyph');
    if (g && PORTRAITS[hero]) g.innerHTML = PORTRAITS[hero]();
  });

  async function doHost() {
    game.localName = el('nameInput').value.trim() || 'Adventurer';
    lobbyErr.textContent = '';
    if (el('loopbackChk').checked) Net.useLoopback();
    try {
      el('hostBtn').disabled = true; el('joinBtn').disabled = true;
      const {roomCode, myId} = await Net.host({name: game.localName});
      initAsHost(roomCode, myId);
    } catch (err) {
      lobbyErr.textContent = 'Host failed: ' + (err.message || err);
      el('hostBtn').disabled = false; el('joinBtn').disabled = false;
    }
  }
  async function doJoin() {
    const code = el('joinCode').value.trim().toUpperCase();
    if (!code || code.length < 4) { lobbyErr.textContent = 'Enter a valid party code.'; return; }
    game.localName = el('nameInput').value.trim() || 'Adventurer';
    lobbyErr.textContent = '';
    if (el('loopbackChk').checked) Net.useLoopback();
    try {
      el('hostBtn').disabled = true; el('joinBtn').disabled = true;
      await Net.join(code, {name: game.localName});
      initAsGuest(code);
    } catch (err) {
      lobbyErr.textContent = 'Join failed: ' + (err.message || err);
      el('hostBtn').disabled = false; el('joinBtn').disabled = false;
    }
  }

  function initAsHost(roomCode, myId) {
    game.phase = 'lobby';
    game.players = [{id: myId, name: game.localName, hero: null}];
    codeDisp.textContent = roomCode;
    preConnect.classList.add('hidden');
    roomInfo.classList.remove('hidden');
    startBtn.style.display = '';
    Net.onPeerJoin(({peerId, meta}) => {
      const name = (meta && meta.name) || 'Adventurer';
      game.players.push({id: peerId, name, hero: null});
      broadcastLobby();
      if (game.phase === 'combat' || game.phase === 'loot') broadcastCombat();  // bring them up to date
      renderLobby();
    });
    Net.onPeerLeave(({peerId}) => {
      // unassign hero
      const leaver = game.players.find(p => p.id === peerId);
      if (leaver && leaver.hero && game.state) {
        const h = game.state.heroes.find(x => x.class === leaver.hero);
        if (h) h.assignedTo = null;
      }
      game.players = game.players.filter(p => p.id !== peerId);
      broadcastLobby();
      renderLobby();
    });
    Net.onInput((peerId, data) => handleHostInput(peerId, data));
    renderLobby();
  }

  function initAsGuest(code) {
    game.phase = 'lobby';
    codeDisp.textContent = code;
    preConnect.classList.add('hidden');
    roomInfo.classList.remove('hidden');
    startBtn.style.display = 'none';
    Net.onSnapshot(snap => {
      if (!snap) return;
      if (snap.type === 'lobby') {
        game.players = snap.players;
        game.phase = snap.phase;
        renderLobby();
        if (snap.phase === 'lobby') {
          hideAllRunScreens();
          lobby.classList.remove('hidden');
        }
      } else if (snap.type === 'combat') {
        game.prevState = game.state;
        game.state = snap.state;
        game.snapshotReceivedAt = performance.now();
        detectAnimTriggers(game.prevState, game.state);
        renderRun();
      }
    });
    Net.onError(err => { lobbyErr2.textContent = String(err.message || err); });
    renderLobby();
  }

  // ---------- lobby render ----------
  function renderLobby() {
    playerListEl.innerHTML = '';
    for (const p of game.players) {
      const div = document.createElement('div');
      div.className = 'player' + (p.id === Net.myId ? ' me' : '');
      const heroLabel = p.hero ? p.hero.toUpperCase() : 'NONE';
      const tagClass = p.hero ? 'tag' : 'tag none';
      div.innerHTML =
        `<span class="dot"></span>` +
        `<span class="name">${escapeHtml(p.name)}${p.id === Net.myId ? ' (you)' : ''}</span>` +
        `<span class="${tagClass}">${heroLabel}</span>`;
      playerListEl.appendChild(div);
    }
    const mySelf = game.players.find(p => p.id === Net.myId);
    const myHero = mySelf ? mySelf.hero : null;
    document.querySelectorAll('.heroTile').forEach(tile => {
      const hero = tile.dataset.hero;
      const occupant = game.players.find(p => p.hero === hero);
      const isMine = !!(occupant && occupant.id === Net.myId);
      tile.classList.remove('mine','taken');
      const occLabel = tile.querySelector('.h-occ');
      if (occupant) {
        occLabel.textContent = isMine ? 'YOU' : escapeHtml(occupant.name);
        tile.classList.add(isMine ? 'mine' : 'taken');
      } else {
        occLabel.textContent = 'open';
      }
      tile.onclick = () => {
        if (isMine) sendGameInput({cmd:'claim', hero:null});
        else if (!occupant) sendGameInput({cmd:'claim', hero});
      };
    });
    if (Net.role === 'host') {
      // allow start even with empty slots (host will bot them)
      startBtn.disabled = game.players.length === 0;
    }
    game.localHero = myHero;
  }

  // ---------- top-level render dispatch ----------
  // Called whenever state changes. Picks the right screen for the current phase
  // and delegates to its renderer.
  function renderRun() {
    const st = game.state;
    if (!st) return;

    // Hide lobby if we've left it.
    if (st.phase !== 'preconnect' && st.phase !== 'lobby') lobby.classList.add('hidden');
    logPanel.classList.remove('hidden');
    debugEl.classList.remove('hidden');

    // Intro.
    if (st.phase === 'intro') {
      mapScreen.classList.add('hidden');
      combatEl.classList.add('hidden');
      lootOverlay.classList.add('hidden');
      endBanner.classList.add('hidden');
      introOverlay.classList.remove('hidden');
      introBtn.style.display = (Net.role === 'host') ? '' : 'none';
      introBtn.textContent = (Net.role === 'host') ? 'Ride Out' : 'Waiting for host...';
      if (Net.role !== 'host') introBtn.disabled = true;
      return;
    }

    // Map.
    if (st.phase === 'map') {
      introOverlay.classList.add('hidden');
      combatEl.classList.add('hidden');
      lootOverlay.classList.add('hidden');
      endBanner.classList.add('hidden');
      mapScreen.classList.remove('hidden');
      renderMap();
      return;
    }

    // Combat or loot — both use the combat screen.
    if (st.phase === 'combat' || st.phase === 'loot' || st.phase === 'won' || st.phase === 'lost') {
      introOverlay.classList.add('hidden');
      mapScreen.classList.add('hidden');
      combatEl.classList.remove('hidden');
      renderCombat();
    }
  }

  // ---------- anim triggers ----------
  function diceFingerprint(state) {
    if (!state) return '';
    const as = state.actionState;
    const en = state.enemyActionState;
    let s = '';
    if (as && as.dice && as.dice.length) s += 'H' + as.heroIdx + ':' + as.dice.map(d=>d.value+(d.locked?'L':'')).join(',') + '/' + as.focusSpent;
    if (en && en.dice) s += '|E' + en.enemyIdx + ':' + en.dice.map(d=>d.value).join(',');
    return s;
  }
  function detectAnimTriggers(prev, cur) {
    const fp = diceFingerprint(cur);
    const pfp = diceFingerprint(prev);
    if (fp && fp !== pfp) {
      game.animsByKey[fp] = performance.now() + DICE_ANIM_MS;
    }
  }

  // ---------- impact detection (HP diff -> flash + floating number) ----------
  function detectImpacts(st) {
    if (!st) return;
    const key = kind => (c, idx) => `${kind}${idx}`;
    const snap = {};
    st.heroes.forEach((h, i) => snap['h' + i] = h.hp);
    st.enemies.forEach((e, i) => snap['e' + i] = e.hp);
    for (const k in snap) {
      const prev = game.lastHp[k];
      const cur = snap[k];
      if (prev !== undefined && cur !== prev) {
        const diff = cur - prev;
        const sel = '#combatant-' + k;
        if (diff < 0) {
          game.pendingImpacts.push({selector: sel, text: `-${Math.round(-diff)}`, kind: 'dmg'});
        } else if (diff > 0) {
          game.pendingImpacts.push({selector: sel, text: `+${Math.round(diff)}`, kind: 'heal'});
        }
      }
    }
    game.lastHp = snap;
  }

  // Apply any queued impact effects to the current DOM. Called right after
  // renderHeroes/renderEnemies have (re)built their nodes, so the classes
  // attach to fresh elements instead of being wiped on the next render.
  function flushPendingImpacts() {
    if (game.pendingImpacts.length === 0) return;
    const toProcess = game.pendingImpacts.splice(0);
    for (const imp of toProcess) {
      const node = document.querySelector(imp.selector);
      if (!node) continue;
      const cls = imp.kind === 'heal' ? 'heal-flash' : 'flashing';
      node.classList.add(cls);
      setTimeout(() => node.classList.remove(cls), imp.kind === 'heal' ? 650 : 420);
      const ft = document.createElement('div');
      ft.className = 'floatText ' + imp.kind;
      ft.textContent = imp.text;
      ft.style.left = '48px';
      ft.style.top  = '6px';
      node.appendChild(ft);
      setTimeout(() => { if (ft.parentNode) ft.parentNode.removeChild(ft); }, 1150);
    }
  }

  // Lighter re-render used only during dice shake — touches the action panel
  // dice tray without tearing down the combatant nodes.
  function renderDiceOnly() {
    const st = game.state;
    if (!st) return;
    const tray = document.getElementById('diceTray');
    if (!tray) return;
    const as = st.actionState, en = st.enemyActionState;
    const dice = as ? as.dice : (en ? en.dice : null);
    if (!dice || !dice.length) return;
    const fp = diceFingerprint(st);
    const interactive = !!(as && iAmActingHero(st));
    renderDice(tray, dice, interactive, fp);
  }

  // ---------- combat render ----------
  // ---------- map render ----------
  function renderMap() {
    const st = game.state;
    if (!st || !st.map) return;
    const map = st.map;

    // Viewport math: SVG is 1000x700 in concept, nodes are normalised [0..1].
    const W = 1000, H = 700, pad = 60;
    const X = x => pad + x * (W - pad * 2);
    const Y = y => pad + y * (H - pad * 2);

    const icons = {
      start: iconFlag,
      combat: iconSwords,
      rest: iconHeart,
      boss: iconSkull,
    };

    let svg = '';
    // Edges first (so nodes draw over them)
    for (const e of map.edges) {
      const a = Overworld.getNode(map, e.a), b = Overworld.getNode(map, e.b);
      if (!a || !b) continue;
      const used = a.visited && b.visited;
      svg += `<line class="medge ${used ? 'used' : ''}" x1="${X(a.x)}" y1="${Y(a.y)}" x2="${X(b.x)}" y2="${Y(b.y)}"/>`;
    }
    // Nodes
    const partyId = map.partyNodeId;
    for (const n of map.nodes) {
      const cx = X(n.x), cy = Y(n.y);
      const reachable = Overworld.canMove(map, n.id);
      const isParty = (n.id === partyId);
      const classes = ['mnode'];
      if (reachable) classes.push('reachable');
      if (n.completed) classes.push('completed');
      if (isParty) classes.push('party');
      const iconFn = icons[n.type] || icons.combat;
      const haloR = n.type === 'boss' ? 36 : 28;
      svg += `<g class="${classes.join(' ')}" data-node="${n.id}" transform="translate(${cx},${cy})">`;
      svg += `<circle class="halo" r="${haloR}"/>`;
      svg += `<g class="icon">${iconFn(n.type === 'boss' ? 28 : 20, n)}</g>`;
      svg += `<text x="0" y="${haloR + 18}">${escapeSvg(n.label)}</text>`;
      if (isParty) {
        svg += `<g class="partyPawn" transform="translate(0,-${haloR + 12})">${iconPawn()}</g>`;
      }
      svg += `</g>`;
    }

    mapSvg.innerHTML = svg;

    // Wire clicks on reachable nodes.
    mapSvg.querySelectorAll('.mnode').forEach(g => {
      const nodeId = g.getAttribute('data-node');
      if (g.classList.contains('reachable')) {
        g.onclick = () => sendGameInput({cmd:'moveMap', nodeId});
      } else {
        g.onclick = null;
      }
      g.onmouseenter = () => showFlavorForNode(Overworld.getNode(map, nodeId));
      g.onmouseleave = () => showFlavorForNode(Overworld.getNode(map, partyId));
    });

    // Default flavor = the party's current node.
    showFlavorForNode(Overworld.getNode(map, partyId));

    // Subtitle: progress + hint.
    const remaining = map.nodes.filter(n => !n.completed && n.id !== 'start').length;
    mapSubtitle.textContent = `${remaining} nodes between you and Ogre Keep — click a glowing tile to advance.`;

    // Party panel
    renderPartyPanel(st);
  }

  function showFlavorForNode(n) {
    if (!n) return;
    flavorLoc.textContent = n.label;
    flavorText.textContent = n.flavor || '';
    if (n.completed) flavorHint.textContent = 'Already cleared';
    else if (n.id === game.state.map.partyNodeId) flavorHint.textContent = 'You are here';
    else if (Overworld.canMove(game.state.map, n.id)) {
      const t = n.type === 'rest' ? 'Rest — fully heal and gain focus' :
                n.type === 'boss' ? 'Boss — the Ogre Lord' :
                n.type === 'combat' ? `Combat — ${Combat.ENCOUNTERS[n.encType]?.name || ''}` : '';
      flavorHint.textContent = t;
    } else {
      flavorHint.textContent = 'Not yet reachable';
    }
  }

  function renderPartyPanel(st) {
    partyList.innerHTML = '';
    for (const h of st.heroes) {
      const card = document.createElement('div');
      card.className = 'partyCard';
      const pct = Math.max(0, h.hp / h.maxHp);
      const fillClass = pct > 0.6 ? '' : (pct > 0.3 ? 'mid' : 'lo');
      card.innerHTML = `
        <div class="mini">${portraitFor(h.class)}</div>
        <div class="pb">
          <div class="pn">${escapeHtml(h.name)}</div>
          <div class="ps">${h.alive ? `HP ${Math.round(h.hp)}/${h.maxHp} · focus ${h.focus}` : 'DOWN'}</div>
          <div class="pbar"><div class="pfill ${fillClass}" style="width:${pct*100}%"></div></div>
        </div>
      `;
      partyList.appendChild(card);
    }
    relicList.innerHTML = '';
    if (st.relics.length === 0) {
      const e = document.createElement('div');
      e.className = 'empty';
      e.textContent = 'No relics yet.';
      relicList.appendChild(e);
    } else {
      for (const rid of st.relics) {
        const r = Combat.RELICS[rid];
        const line = document.createElement('div');
        line.className = 'relic-line';
        line.innerHTML = `<b>${escapeHtml(r.name)}</b> — ${escapeHtml(r.desc)}`;
        relicList.appendChild(line);
      }
    }
  }

  // ---------- small SVG icons for the map ----------
  function iconSwords(s) {
    // two crossed swords
    return `<g transform="scale(${s/24})" stroke="#d4b868" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="M-8 -8 L6 6" /><path d="M8 -8 L-6 6"/>
      <path d="M-10 -6 L-6 -10" stroke="#fff" stroke-width="1.2"/>
      <path d="M10 -6 L6 -10" stroke="#fff" stroke-width="1.2"/>
      <circle cx="0" cy="7" r="1.8" fill="#d4b868" stroke="none"/>
    </g>`;
  }
  function iconHeart(s) {
    return `<g transform="scale(${s/24})" fill="#7fc78a" stroke="#b8f5c5" stroke-width="1">
      <path d="M0 7 L-8 -1 C-10 -5 -4 -9 0 -4 C4 -9 10 -5 8 -1 Z"/>
    </g>`;
  }
  function iconSkull(s) {
    return `<g transform="scale(${s/24})" fill="#e8d4a0" stroke="#3a2418" stroke-width="1.2">
      <path d="M-9 0 C-9 -9 9 -9 9 0 L9 6 L5 9 L3 6 L-3 6 L-5 9 L-9 6 Z"/>
      <circle cx="-4" cy="-1" r="2.2" fill="#2a1810"/>
      <circle cx="4"  cy="-1" r="2.2" fill="#2a1810"/>
      <path d="M-2 4 L2 4 M-1 2 L1 2" stroke="#2a1810" stroke-width="1"/>
    </g>`;
  }
  function iconFlag(s) {
    return `<g transform="scale(${s/24})" stroke="#d4b868" stroke-width="2" fill="none" stroke-linecap="round">
      <path d="M-4 10 L-4 -10" />
      <path d="M-4 -10 L8 -6 L-4 -2 Z" fill="#d4b868"/>
    </g>`;
  }
  function iconPawn() {
    return `<g fill="#ffe8a8" stroke="#8a6828" stroke-width="1.2">
      <circle cx="0" cy="-2" r="4"/>
      <path d="M-5 3 Q0 0 5 3 L4 7 L-4 7 Z"/>
    </g>`;
  }
  function escapeSvg(s) { return String(s).replace(/[<>&'"]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;',"'":'&#39;','"':'&quot;'}[c])); }

  function renderCombat() {
    const st = game.state;
    if (!st) return;
    detectImpacts(st);

    // Handle meta-phases
    if (st.phase === 'won' || st.phase === 'lost') {
      endBanner.classList.remove('hidden');
      lootOverlay.classList.add('hidden');
      endBanner.classList.toggle('lost', st.phase === 'lost');
      endTitle.textContent = st.phase === 'won' ? 'Victory' : 'Defeat';
      endSub.textContent = st.phase === 'won' ? 'The realm is safe — for now.' : 'The party falls silent.';
      endBtn.style.display = (Net.role === 'host') ? '' : 'none';
    } else {
      endBanner.classList.add('hidden');
    }

    // Encounter label (replaces the old wave counter)
    if (st.currentEncounter) {
      turnWave.textContent = st.currentEncounter.def.name;
    } else {
      turnWave.textContent = 'Combat';
    }

    // Relic tags
    relicTags.innerHTML = '';
    for (const r of st.relics) {
      const tag = document.createElement('span');
      tag.className = 'relic';
      tag.textContent = Combat.RELICS[r]?.name || r;
      relicTags.appendChild(tag);
    }

    // Turn banner
    if (st.phase === 'combat' && st.current) {
      if (st.current.kind === 'hero') {
        const hero = st.heroes[st.current.idx];
        const owner = game.players.find(p => p.hero === hero.class);
        const ownerLabel = owner ? ` (${owner.id === Net.myId ? 'YOU' : escapeHtml(owner.name)})` : ' (bot)';
        turnWho.textContent = `${hero.name}'s turn${ownerLabel}`;
      } else {
        const en = st.enemies[st.current.idx];
        turnWho.textContent = `${en.name}'s turn`;
      }
    } else {
      turnWho.textContent = '—';
    }

    // Heroes & enemies columns
    renderHeroes(st);
    renderEnemies(st);

    // Action panel
    renderActionPanel(st);

    // Loot overlay
    if (st.phase === 'loot' && st.lootPool.length > 0) {
      lootOverlay.classList.remove('hidden');
      lootWaveTag.textContent = st.currentEncounter ? `${st.currentEncounter.def.name} cleared` : 'Encounter cleared';
      lootPicks.innerHTML = '';
      for (const rid of st.lootPool) {
        const relic = Combat.RELICS[rid];
        const card = document.createElement('div');
        card.className = 'relicCard';
        card.innerHTML = `<div class="r-name">${escapeHtml(relic.name)}</div><div class="r-desc">${escapeHtml(relic.desc)}</div>`;
        card.onclick = () => sendGameInput({cmd:'pickLoot', relicId: rid});
        lootPicks.appendChild(card);
      }
      lootWaiting.textContent = '';
    } else {
      lootOverlay.classList.add('hidden');
    }

    // Log
    logPanel.innerHTML = '';
    const entries = st.log.slice(-8);
    entries.forEach((e, i) => {
      const d = document.createElement('div');
      d.className = 'entry' + (i === entries.length - 1 ? ' latest' : '');
      d.textContent = e.msg;
      logPanel.appendChild(d);
    });

    // Apply any queued hit/heal animations to the freshly-rendered combatants.
    flushPendingImpacts();
  }

  function renderHeroes(st) {
    heroesBox.innerHTML = '';
    st.heroes.forEach((h, idx) => {
      const owner = game.players.find(p => p.hero === h.class);
      const ownerLabel = owner ? (owner.id === Net.myId ? 'YOU' : owner.name) : 'bot';
      const node = document.createElement('div');
      node.className = 'combatant hero' + (h.alive ? ' alive' : ' dead');
      node.id = 'combatant-h' + idx;
      if (st.current && st.current.kind === 'hero' && st.current.idx === idx) node.classList.add('active');
      const as = st.actionState;
      if (as && as.phase === 'pickTarget' && iAmActingHero(st) && Combat.ACTIONS[as.actionId].target === 'ally' && h.alive) {
        node.classList.add('target-pick');
        node.onclick = () => sendGameInput({cmd:'pickTarget', targetIdx: idx});
      }
      const def = Combat.HERO_DEFS[h.class];
      const pct = Math.max(0, h.hp / h.maxHp);
      const fillClass = pct > 0.6 ? '' : (pct > 0.3 ? 'mid' : 'lo');
      node.innerHTML = `
        <div class="portrait">${portraitFor(h.class)}</div>
        <div class="body">
          <div class="c-name">${escapeHtml(h.name)}</div>
          <div class="c-sub">${escapeHtml(def.name)}${h.defendMul < 1 ? ' · DEFENDED' : ''}${h.shieldedBy !== null ? ' · SHIELDED' : ''}</div>
          <div class="c-owner">${escapeHtml(ownerLabel)}</div>
          <div class="hpRow">
            <div class="hpBar"><div class="hpFill ${fillClass}" style="width:${pct*100}%"></div></div>
            <div class="hpText">${Math.round(h.hp)} / ${h.maxHp}</div>
          </div>
          <div class="focusRow">${renderFocusDots(h.focus)}</div>
        </div>
      `;
      heroesBox.appendChild(node);
    });
  }

  function renderEnemies(st) {
    enemiesBox.innerHTML = '';
    st.enemies.forEach((en, idx) => {
      const node = document.createElement('div');
      node.className = 'combatant enemy' + (en.alive ? ' alive' : ' dead');
      node.id = 'combatant-e' + idx;
      if (st.current && st.current.kind === 'enemy' && st.current.idx === idx) node.classList.add('active');
      const as = st.actionState;
      if (as && as.phase === 'pickTarget' && iAmActingHero(st) && Combat.ACTIONS[as.actionId].target === 'enemy' && en.alive) {
        node.classList.add('target-pick');
        node.onclick = () => sendGameInput({cmd:'pickTarget', targetIdx: idx});
      }
      const def = Combat.ENEMY_DEFS[en.type];
      const pct = Math.max(0, en.hp / en.maxHp);
      const fillClass = pct > 0.6 ? '' : (pct > 0.3 ? 'mid' : 'lo');
      node.innerHTML = `
        <div class="portrait">${portraitFor(en.type)}</div>
        <div class="body">
          <div class="c-name">${escapeHtml(en.name)} <span style="opacity:0.4; font-weight:400;">#${idx+1}</span></div>
          <div class="c-sub">${def.slots} slots · ${def.dmg} dmg/hit</div>
          <div class="hpRow">
            <div class="hpBar"><div class="hpFill ${fillClass}" style="width:${pct*100}%"></div></div>
            <div class="hpText">${Math.round(en.hp)} / ${en.maxHp}</div>
          </div>
        </div>
      `;
      enemiesBox.appendChild(node);
    });
  }

  function renderFocusDots(focus) {
    let html = '';
    for (let i = 0; i < Combat.FOCUS_CAP; i++) {
      html += `<span class="focusDot${i >= focus ? ' spent' : ''}"></span>`;
    }
    html += `<span style="font-size:9px; color:var(--dim); margin-left:4px;">FOCUS ${focus}</span>`;
    return html;
  }

  function iAmActingHero(st) {
    if (!st.actionState) return false;
    const hero = st.heroes[st.actionState.heroIdx];
    if (!hero) return false;
    return ownsHero(hero);
  }
  function ownsHero(hero) {
    if (hero.assignedTo === null) return Net.role === 'host'; // host controls unassigned
    return hero.assignedTo === Net.myId;
  }

  // ---------- action panel ----------
  function renderActionPanel(st) {
    actionRow.innerHTML = '';
    if (st.phase === 'loot' || st.phase === 'won' || st.phase === 'lost') {
      actionPrompt.textContent = st.phase === 'loot' ? 'Draft a relic.' : '';
      return;
    }
    if (!st.current) { actionPrompt.textContent = ''; return; }

    // Enemy turn — show enemy dice if rolling
    if (st.current.kind === 'enemy') {
      const en = st.enemies[st.current.idx];
      const eas = st.enemyActionState;
      if (eas && eas.dice) {
        const target = st.heroes[eas.targetHeroIdx];
        actionPrompt.innerHTML = `<b>${escapeHtml(en.name)}</b> strikes at <b>${escapeHtml(target?.name || '?')}</b>.`;
        renderDiceReadonly(eas.dice, st, diceFingerprint(st));
      } else {
        actionPrompt.innerHTML = `<b>${escapeHtml(en.name)}</b> prepares...`;
      }
      return;
    }

    // Hero turn
    const hero = st.heroes[st.current.idx];
    const iAct = ownsHero(hero);
    const def = Combat.HERO_DEFS[hero.class];
    const as = st.actionState;

    if (!as) {
      // Waiting for action selection
      if (iAct) {
        actionPrompt.innerHTML = `<b>${escapeHtml(hero.name)}</b> — choose an action.`;
        for (const actId of def.actions) {
          const action = Combat.ACTIONS[actId];
          const btn = document.createElement('button');
          btn.className = 'actionBtn';
          btn.innerHTML = `${escapeHtml(action.name)}<span class="desc">${escapeHtml(action.desc)}</span>`;
          btn.onclick = () => sendGameInput({cmd:'pickAction', action: actId});
          actionRow.appendChild(btn);
        }
      } else {
        const owner = game.players.find(p => p.hero === hero.class);
        const ownerLabel = owner ? escapeHtml(owner.name) : 'the bot';
        actionPrompt.innerHTML = `Waiting for <b>${ownerLabel}</b> to choose ${escapeHtml(hero.name)}'s action...`;
      }
      return;
    }

    if (as.phase === 'pickTarget') {
      const action = Combat.ACTIONS[as.actionId];
      const which = action.target === 'ally' ? 'an ally' : 'an enemy';
      actionPrompt.innerHTML = `<b>${escapeHtml(action.name)}</b> — ${iAct ? `click ${which} to target` : `${escapeHtml(hero.name)}'s player is picking a target...`}`;
      if (iAct) {
        const cancel = document.createElement('button');
        cancel.className = 'actionBtn';
        cancel.textContent = 'Cancel';
        cancel.onclick = () => sendGameInput({cmd:'cancelAction'});
        actionRow.appendChild(cancel);
      }
      return;
    }

    // as.phase === 'ready': dice tray + reroll/confirm
    const action = Combat.ACTIONS[as.actionId];
    const target = as.targetIdx !== null
      ? (action.target === 'enemy' ? st.enemies[as.targetIdx] : st.heroes[as.targetIdx])
      : null;
    actionPrompt.innerHTML =
      `<b>${escapeHtml(hero.name)}</b> · <b>${escapeHtml(action.name)}</b>` +
      (target ? ` → <b>${escapeHtml(target.name)}</b>` : '') +
      (as.dice.length ? ` · ${as.dice.filter(d => d.value >= Combat.DICE_HIT_MIN).length} / ${as.dice.length} hit` : '');

    if (as.dice.length > 0) {
      const tray = document.createElement('div');
      tray.id = 'diceTray';
      renderDice(tray, as.dice, iAct, diceFingerprint(st));
      actionRow.appendChild(tray);
    }

    // focus pool indicator
    if (as.dice.length > 0) {
      const pool = document.createElement('div');
      pool.className = 'focusPool';
      pool.innerHTML = renderFocusDots(hero.focus);
      actionRow.appendChild(pool);
    }

    if (iAct) {
      if (as.dice.length > 0) {
        const rerollBtn = document.createElement('button');
        rerollBtn.className = 'actionBtn';
        rerollBtn.textContent = `Reroll (${hero.focus})`;
        rerollBtn.disabled = hero.focus <= 0 || as.dice.every(d => d.locked);
        rerollBtn.onclick = () => sendGameInput({cmd:'reroll'});
        actionRow.appendChild(rerollBtn);
      }
      const confirmBtn = document.createElement('button');
      confirmBtn.className = 'actionBtn primary';
      confirmBtn.textContent = 'Confirm';
      confirmBtn.onclick = () => sendGameInput({cmd:'confirm'});
      actionRow.appendChild(confirmBtn);
    }
  }

  function renderDice(container, dice, interactive, fp) {
    container.innerHTML = '';
    const animEnd = game.animsByKey[fp] || 0;
    const shaking = performance.now() < animEnd;
    dice.forEach((d, i) => {
      const node = document.createElement('div');
      const hit = d.value >= Combat.DICE_HIT_MIN;
      node.className = 'die' + (shaking ? ' shaking' : (hit ? ' hit' : ' miss')) +
                       (d.locked ? ' locked' : '') + (interactive ? '' : ' readonly');
      // During shake, spin through random faces for visual chaos.
      const face = shaking ? (1 + Math.floor(Math.random() * 6)) : d.value;
      node.innerHTML = dieFaceSVG(face);
      if (interactive && !shaking) {
        node.onclick = () => sendGameInput({cmd:'toggleLock', slot: i});
      }
      container.appendChild(node);
    });
  }
  function renderDiceReadonly(dice, st, fp) {
    actionRow.innerHTML = '';
    const tray = document.createElement('div'); tray.id = 'diceTray';
    const animEnd = game.animsByKey[fp] || 0;
    const shaking = performance.now() < animEnd;
    dice.forEach(d => {
      const node = document.createElement('div');
      const hit = d.value >= Combat.DICE_HIT_MIN;
      node.className = 'die readonly' + (shaking ? ' shaking' : (hit ? ' hit' : ' miss'));
      const face = shaking ? (1 + Math.floor(Math.random() * 6)) : d.value;
      node.innerHTML = dieFaceSVG(face);
      tray.appendChild(node);
    });
    actionRow.appendChild(tray);
  }

  // ---------- debug ----------
  function renderDebug() {
    const d = Net.debug();
    const st = game.state;
    let info = `role=${d.role} myId=${(d.myId||'').slice(0,10)}`;
    if (st) {
      info += `\nphase=${st.phase}` + (st.currentEncounter ? ` enc=${st.currentEncounter.type}` : '');
      if (st.map) info += ` @${st.map.partyNodeId}`;
      if (st.current) info += `\nturn=${st.current.kind}.${st.current.idx}`;
    }
    let peerInfo = '';
    for (const p of d.peers) peerInfo += `\n  ${p.meta?.name || p.id.slice(0,6)} rtt=${p.rtt ? Math.round(p.rtt)+'ms' : '—'}`;
    if (peerInfo) info += '\npeers:' + peerInfo;
    debugEl.textContent = info;
  }

  // ---------- raf ----------
  function tick() {
    requestAnimationFrame(tick);
    // During dice shake, repaint ONLY the dice tray so combatant DOM (and its
    // impact animations) survives the tween.
    if (game.state && !combatEl.classList.contains('hidden')) {
      const fp = diceFingerprint(game.state);
      const animEnd = game.animsByKey[fp] || 0;
      if (animEnd && performance.now() < animEnd + 50) {
        renderDiceOnly();
      }
    }
    renderDebug();
  }
  requestAnimationFrame(tick);

  // ---------- utils ----------
  function escapeHtml(s) { return String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }
})();
