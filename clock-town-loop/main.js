// main.js — render + input + glue. Classic script. Top-level only.

(function () {
  'use strict';
  const T = window.Town;
  const Sim = window.Sim;
  const { TICKS_PER_DAY, BELL_TICK, SWEEP_TICK, FRAGMENTS_TO_WIN } = Sim.constants;

  // ---------- DOM ----------
  const canvas = document.getElementById('view');
  const ctx = canvas.getContext('2d');
  const hud = document.getElementById('hud');
  const logEl = document.getElementById('log');
  const helpEl = document.getElementById('help');
  const banner = document.getElementById('banner');

  // ---------- layout ----------
  const TILE = 36;
  canvas.width = T.W * TILE;
  canvas.height = T.H * TILE;

  // ---------- state ----------
  let state = Sim.newRun();

  // ---------- input ----------
  const KEYS = {
    'ArrowUp':    () => Sim.tryMove(state, 0, -1),
    'ArrowDown':  () => Sim.tryMove(state, 0,  1),
    'ArrowLeft':  () => Sim.tryMove(state, -1, 0),
    'ArrowRight': () => Sim.tryMove(state, 1,  0),
    'w':          () => Sim.tryMove(state, 0, -1),
    's':          () => Sim.tryMove(state, 0,  1),
    'a':          () => Sim.tryMove(state, -1, 0),
    'd':          () => Sim.tryMove(state, 1,  0),
    ' ':          () => Sim.trySearch(state),
    'm':          () => Sim.tryMark(state),
    'v':          () => Sim.tryVault(state),
    'e':          () => Sim.tryEnterTower(state),
    '.':          () => Sim.tryWait(state),
    'r':          () => Sim.tryReset(state),
    't':          () => Sim.tryTalk(state),
  };

  window.addEventListener('keydown', (ev) => {
    if (state.phase === 'won') return;
    if (state.phase === 'dead') {
      if (ev.key === 'Enter' || ev.key === ' ') {
        Sim.continueAfterDeath(state);
        ev.preventDefault();
        render();
      }
      return;
    }
    const fn = KEYS[ev.key];
    if (fn) {
      ev.preventDefault();
      fn();
      render();
    }
  });

  // ---------- render ----------
  function render() {
    drawMap();
    drawDropped();
    drawTraveler();
    drawNPCs();
    drawHUD();
    drawLog();
    drawBanner();
  }

  function drawDropped() {
    if (state.droppedBread) {
      const cx = state.droppedBread.x * TILE + TILE / 2;
      const cy = state.droppedBread.y * TILE + TILE / 2;
      ctx.fillStyle = '#d29560';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 9, 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#5b3a18';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    if (state.droppedShard) {
      const cx = state.droppedShard.x * TILE + TILE / 2;
      const cy = state.droppedShard.y * TILE + TILE / 2;
      ctx.fillStyle = '#d8e4ff';
      ctx.beginPath();
      ctx.moveTo(cx, cy - 8);
      ctx.lineTo(cx + 6, cy);
      ctx.lineTo(cx, cy + 8);
      ctx.lineTo(cx - 6, cy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#5e7aaf';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function tileColor(t, x, y) {
    switch (t) {
      case '#': return '#1a1a22';
      case 'I': return '#3a2f1f';
      case 'C': return '#2f3a52';
      case 'B': return '#3a3322';
      case 'W': return '#22323a';
      case 'M': return '#46402a';
      case 'D': return '#1f2a3a';
      case 'T': return '#221122';
      case '+': return '#3a3a3a';
      case 'S': return '#2a2a30';
      default:  return '#26262c';
    }
  }

  function drawMap() {
    ctx.fillStyle = '#0a0a0e';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let y = 0; y < T.H; y++) {
      for (let x = 0; x < T.W; x++) {
        const t = T.tileAt(x, y);
        ctx.fillStyle = tileColor(t, x, y);
        ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
        // borders for safe rooms / tower
        if (t === 'I' || t === 'C') {
          ctx.strokeStyle = 'rgba(255, 220, 130, 0.15)';
          ctx.strokeRect(x * TILE + 0.5, y * TILE + 0.5, TILE - 1, TILE - 1);
        }
      }
    }

    // Search spots: dotted glyph. The fragment-bearing spot pulses brighter.
    const phase = (Date.now() % 1200) / 1200;
    const pulse = 0.5 + 0.5 * Math.abs(Math.sin(phase * Math.PI * 2));
    for (const s of T.SEARCH_SPOTS) {
      const cx = s.x * TILE + TILE / 2;
      const cy = s.y * TILE + TILE / 2;
      const searched = state.searchedTiles.indexOf(s.x + ',' + s.y) >= 0;
      const isFragment = state.spawnedFragment && state.spawnedFragment.x === s.x && state.spawnedFragment.y === s.y;
      if (isFragment && !searched) {
        // outer glow
        ctx.fillStyle = 'rgba(255, 220, 100, ' + (0.15 + 0.25 * pulse).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(cx, cy, 12, 0, Math.PI * 2);
        ctx.fill();
        // bright core
        ctx.fillStyle = 'rgba(255, 240, 160, ' + (0.85 + 0.15 * pulse).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(cx, cy, 6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = searched ? 'rgba(120,120,120,0.4)' : 'rgba(220,180,120,0.7)';
        ctx.beginPath();
        ctx.arc(cx, cy, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Vault tile
    drawGlyph(T.VAULT_AT.x, T.VAULT_AT.y, 'V', '#ffcf6b');

    // Tower entrance label
    for (let y = 0; y < T.H; y++) {
      for (let x = 0; x < T.W; x++) {
        if (T.tileAt(x, y) === 'T') drawGlyph(x, y, 'T', '#c87aff');
      }
    }

    // Coal marks (party-only metadata, drawn over tiles)
    for (const m of state.coalMarks) {
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(m.x * TILE + 6,         m.y * TILE + 6);
      ctx.lineTo(m.x * TILE + TILE - 6,  m.y * TILE + TILE - 6);
      ctx.moveTo(m.x * TILE + TILE - 6,  m.y * TILE + 6);
      ctx.lineTo(m.x * TILE + 6,         m.y * TILE + TILE - 6);
      ctx.stroke();
    }

    // Archon patrol tile (deadly this loop)
    if (state.archon.patrolTile) {
      const p = state.archon.patrolTile;
      const phase = (Date.now() % 1000) / 1000;
      const a = 0.25 + 0.35 * Math.abs(Math.sin(phase * Math.PI * 2));
      ctx.fillStyle = 'rgba(220, 50, 70, ' + a.toFixed(3) + ')';
      ctx.fillRect(p.x * TILE, p.y * TILE, TILE, TILE);
      ctx.strokeStyle = '#ff5070';
      ctx.lineWidth = 2;
      ctx.strokeRect(p.x * TILE + 1, p.y * TILE + 1, TILE - 2, TILE - 2);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 18px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('!', p.x * TILE + TILE / 2, p.y * TILE + TILE / 2);
    }
  }

  function drawGlyph(x, y, ch, color) {
    ctx.fillStyle = color;
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ch, x * TILE + TILE / 2, y * TILE + TILE / 2);
  }

  function drawTraveler() {
    const tr = state.traveler;
    if (!tr.alive) return;
    const cx = tr.x * TILE + TILE / 2;
    const cy = tr.y * TILE + TILE / 2;
    ctx.fillStyle = '#7afaa0';
    ctx.beginPath();
    ctx.arc(cx, cy, TILE * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0c2a14';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function drawNPCs() {
    if (state.phase !== 'play') return;
    for (const npc of T.NPCS) {
      const p = npc.route(state.tick);
      const cx = p.x * TILE + TILE / 2;
      const cy = p.y * TILE + TILE / 2;
      ctx.fillStyle = npc.color;
      ctx.beginPath();
      ctx.arc(cx, cy, TILE * 0.26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#000';
      ctx.font = 'bold 14px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(npc.glyph, cx, cy);
    }
  }

  function drawHUD() {
    const tr = state.traveler;
    const inv = tr.inventory.length ? tr.inventory.join(', ') : '—';
    const tickColor = state.tick >= BELL_TICK ? '#ff7080' : (state.tick >= 18 ? '#ffd070' : '#ffffff');
    hud.innerHTML = '' +
      '<div class="row"><span class="lbl">Loop</span><span>' + state.loop + '</span></div>' +
      '<div class="row"><span class="lbl">Tick</span><span style="color:' + tickColor + '">' + state.tick + ' / ' + SWEEP_TICK + '</span></div>' +
      '<div class="row"><span class="lbl">Position</span><span>' + tr.x + ',' + tr.y + '</span></div>' +
      '<div class="row"><span class="lbl">Inventory</span><span>' + inv + '</span></div>' +
      '<div class="row"><span class="lbl">Vault</span><span>' + state.vault.fragments + ' / ' + FRAGMENTS_TO_WIN + ' fragments</span></div>' +
      '<div class="row"><span class="lbl">Stopwatch</span><span>' + (state.stopwatchTicks > 0 ? state.stopwatchTicks + ' free moves' : '—') + '</span></div>' +
      '<div class="row"><span class="lbl">Coal Marks</span><span>' + state.coalMarks.length + '</span></div>' +
      (state.archon.patrolTile
        ? '<div class="row warn"><span class="lbl">Archon patrol</span><span>' + state.archon.patrolTile.x + ',' + state.archon.patrolTile.y + '</span></div>'
        : '<div class="row"><span class="lbl">Archon patrol</span><span>—</span></div>');
  }

  function drawLog() {
    logEl.innerHTML = state.log.slice(0, 12).map(l => '<div class="logline">' + escapeHtml(l) + '</div>').join('');
  }

  function escapeHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function drawBanner() {
    if (state.phase === 'won') {
      banner.style.display = 'flex';
      banner.innerHTML = '<div class="bannerInner"><h1>The tower remembers.</h1><p>You stopped the loop in ' + state.loop + ' day(s). Archon falls.</p><button onclick="location.reload()">Run again</button></div>';
    } else if (state.phase === 'dead') {
      banner.style.display = 'flex';
      banner.innerHTML = '<div class="bannerInner"><h1>The day collapses.</h1><p>' + escapeHtml(state.dead || '') + '</p><p class="hint">Coal marks and vault persist. Press Enter to begin loop ' + (state.loop + 1) + '.</p></div>';
    } else {
      banner.style.display = 'none';
    }
  }

  // ---------- frame loop (animates pulsing patrol tile + fragment glow) ----------
  function frame() {
    if (state.phase === 'play' && (state.archon.patrolTile || state.spawnedFragment)) {
      drawMap();
      drawTraveler();
      drawNPCs();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  render();
})();
