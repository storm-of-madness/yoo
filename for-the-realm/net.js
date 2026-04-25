// net.js — PeerJS wrapper + loopback mock. Classic script, attaches to window.Net.
//
// Public API:
//   Net.host({name})           -> Promise<{roomCode, myId}>   becomes host
//   Net.join(code, {name})     -> Promise<{myId}>             becomes guest
//   Net.broadcastSnapshot(s)   (host)   send state snapshot to all guests
//   Net.sendInput(input)       (guest)  send input to host
//   Net.onPeerJoin(fn)         (host)   fn({peerId, meta})
//   Net.onPeerLeave(fn)        (host)   fn({peerId})
//   Net.onInput(fn)            (host)   fn(peerId, inputObj)
//   Net.onSnapshot(fn)         (guest)  fn(snapshotObj, ageMs)
//   Net.disconnect()
//   Net.debug()                -> {role, peerId, peers, rtt}
//
// Transports:
//   - Real PeerJS via CDN (window.Peer) — default.
//   - Loopback mock for single-tab dev: Net.useLoopback() before host/join.

(function () {
  'use strict';

  const ROOM_PREFIX = 'deepdescent-';
  const RTT_INTERVAL_MS = 2000;

  // ---------- public state ----------
  let role = null;            // 'host' | 'guest' | null
  let myId = null;
  let myMeta = null;
  let roomCode = null;

  // host-only: peerId -> {conn, meta, rtt, lastPongT}
  const peers = new Map();
  // guest-only:
  let hostConn = null;
  let lastSnapAt = 0;

  // callbacks
  const cbs = {
    peerJoin: [], peerLeave: [], input: [], snapshot: [], error: [],
  };

  // ---------- transport abstraction ----------
  // A "transport" must expose:
  //   createHost(customId, onConn) -> Promise<peerObj>
  //   createGuest(customId) -> Promise<peerObj>
  //   peer.connect(targetId, opts) -> connObj
  //   conn events: on('open'|'data'|'close'|'error')
  //   conn.send(data)
  //   conn.close()
  //   peer.destroy()
  let transport = null;

  function realTransport() {
    if (!window.Peer) {
      throw new Error('PeerJS not loaded — expected window.Peer from CDN');
    }
    return {
      createHost(customId, onConn) {
        return new Promise((resolve, reject) => {
          const p = new Peer(customId);
          p.on('open', id => {
            p.on('connection', onConn);
            resolve(p);
          });
          p.on('error', err => reject(err));
        });
      },
      createGuest() {
        return new Promise((resolve, reject) => {
          const p = new Peer();
          p.on('open', () => resolve(p));
          p.on('error', err => reject(err));
        });
      },
    };
  }

  // In-process loopback for single-tab testing. Simulates 2+ peers in one page
  // by using a shared event bus and fake conn objects.
  function loopbackTransport() {
    const bus = (loopbackTransport._bus = loopbackTransport._bus || {
      hosts: new Map(),          // id -> {onConn}
      makeConn(from, to) {
        const a = makeFakeConn(from, to), b = makeFakeConn(to, from);
        a._peer = b; b._peer = a;
        return { local: a, remote: b };
      },
    });
    function makeFakeConn(me, other) {
      const listeners = {open: [], data: [], close: [], error: []};
      return {
        peer: other,
        on(ev, fn) { (listeners[ev] || (listeners[ev] = [])).push(fn); },
        _fire(ev, ...args) { (listeners[ev] || []).slice().forEach(f => f(...args)); },
        send(data) {
          // async to mimic real transport ordering
          queueMicrotask(() => this._peer._fire('data', JSON.parse(JSON.stringify(data))));
        },
        close() { this._fire('close'); this._peer._fire('close'); },
      };
    }
    return {
      createHost(customId, onConn) {
        bus.hosts.set(customId, {onConn});
        return Promise.resolve({
          id: customId,
          destroy() { bus.hosts.delete(customId); },
        });
      },
      createGuest() {
        const id = 'mock-' + Math.random().toString(36).slice(2, 8);
        return Promise.resolve({
          id,
          connect(targetId) {
            const host = bus.hosts.get(targetId);
            if (!host) { const c = { on(){}, send(){}, close(){} }; queueMicrotask(() => c.on && c._fire && c._fire('error', new Error('no such host'))); return c; }
            const {local, remote} = bus.makeConn(id, targetId);
            queueMicrotask(() => {
              host.onConn(remote);
              remote._fire('open');
              local._fire('open');
            });
            return local;
          },
          destroy() {},
        });
      },
    };
  }

  // ---------- helpers ----------
  function fire(list, ...args) { list.slice().forEach(fn => { try { fn(...args); } catch (e) { console.error(e); } }); }
  function on(list, fn) { list.push(fn); return () => { const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); }; }
  function genCode() {
    const s = 'BCDFGHJKLMNPQRSTVWXYZ'; // consonants — readable, no vowels so no accidental words
    let out = '';
    for (let i = 0; i < 6; i++) out += s[(Math.random() * s.length) | 0];
    return out;
  }

  // ---------- host ----------
  async function host(meta) {
    role = 'host'; myMeta = meta || {};
    const t = transport || (transport = realTransport());
    roomCode = genCode();
    const customId = ROOM_PREFIX + roomCode;
    try {
      const peer = await t.createHost(customId, conn => handleIncomingConn(conn));
      myId = customId;
      _peer = peer;
      startHostLoops();
      return { roomCode, myId };
    } catch (err) {
      // fallback: try another code once in case of collision
      if (String(err).includes('unavailable')) {
        roomCode = genCode();
        const retryId = ROOM_PREFIX + roomCode;
        const peer2 = await t.createHost(retryId, conn => handleIncomingConn(conn));
        myId = retryId; _peer = peer2;
        startHostLoops();
        return { roomCode, myId };
      }
      throw err;
    }
  }

  function handleIncomingConn(conn) {
    const peerId = conn.peer;
    const rec = { conn, meta: null, rtt: null, lastPingSentAt: 0, lastPongAt: 0 };
    peers.set(peerId, rec);
    conn.on('open', () => {
      // after open, peer will send 'hello'
    });
    conn.on('data', d => {
      if (!d || !d.type) return;
      if (d.type === 'hello') {
        rec.meta = d.meta || {};
        fire(cbs.peerJoin, {peerId, meta: rec.meta});
        // ack with room state
        try { conn.send({type: 'welcome', roomCode, hostId: myId}); } catch (e) {}
      } else if (d.type === 'input') {
        fire(cbs.input, peerId, d.data);
      } else if (d.type === 'ping') {
        try { conn.send({type: 'pong', t: d.t}); } catch (e) {}
      } else if (d.type === 'pong') {
        rec.rtt = performance.now() - d.t;
        rec.lastPongAt = performance.now();
      }
    });
    conn.on('close', () => {
      peers.delete(peerId);
      fire(cbs.peerLeave, {peerId});
    });
    conn.on('error', err => { fire(cbs.error, err); });
  }

  let _hostTimer = null;
  function startHostLoops() {
    clearInterval(_hostTimer);
    _hostTimer = setInterval(() => {
      const t = performance.now();
      peers.forEach(rec => {
        rec.lastPingSentAt = t;
        try { rec.conn.send({type: 'ping', t}); } catch (e) {}
      });
    }, RTT_INTERVAL_MS);
  }

  function broadcastSnapshot(snap) {
    if (role !== 'host') return;
    const payload = {type: 'snap', data: snap, t: performance.now()};
    peers.forEach(rec => {
      try { rec.conn.send(payload); } catch (e) {}
    });
  }

  // ---------- guest ----------
  async function join(code, meta) {
    role = 'guest'; myMeta = meta || {};
    const t = transport || (transport = realTransport());
    roomCode = code;
    const targetId = ROOM_PREFIX + code;
    const peer = await t.createGuest();
    myId = peer.id;
    _peer = peer;
    const conn = peer.connect(targetId, {reliable: true, serialization: 'json'});
    hostConn = conn;
    return new Promise((resolve, reject) => {
      let resolved = false;
      const to = setTimeout(() => { if (!resolved) { resolved = true; reject(new Error('host did not respond')); } }, 10000);
      conn.on('open', () => {
        try { conn.send({type: 'hello', meta: myMeta}); } catch (e) {}
      });
      conn.on('data', d => {
        if (!d || !d.type) return;
        if (d.type === 'welcome') {
          if (!resolved) { resolved = true; clearTimeout(to); resolve({myId}); }
        } else if (d.type === 'snap') {
          lastSnapAt = performance.now();
          fire(cbs.snapshot, d.data, lastSnapAt - d.t);
        } else if (d.type === 'ping') {
          try { conn.send({type: 'pong', t: d.t}); } catch (e) {}
        } else if (d.type === 'pong') {
          // server-initiated pong not used on guest
        }
      });
      conn.on('close', () => {
        fire(cbs.error, new Error('host disconnected'));
      });
      conn.on('error', err => {
        if (!resolved) { resolved = true; clearTimeout(to); reject(err); }
      });
    });
  }

  function sendInput(input) {
    if (role !== 'guest' || !hostConn) return;
    try { hostConn.send({type: 'input', data: input}); } catch (e) {}
  }

  // ---------- shared ----------
  let _peer = null;

  function disconnect() {
    clearInterval(_hostTimer); _hostTimer = null;
    peers.forEach(rec => { try { rec.conn.close(); } catch (e) {} });
    peers.clear();
    if (hostConn) { try { hostConn.close(); } catch (e) {} hostConn = null; }
    if (_peer) { try { _peer.destroy(); } catch (e) {} _peer = null; }
    role = null; myId = null; roomCode = null;
  }

  function debug() {
    const peerList = [];
    peers.forEach((rec, id) => peerList.push({id, meta: rec.meta, rtt: rec.rtt}));
    return {
      role, myId, roomCode,
      peers: peerList,
      snapshotAgeMs: lastSnapAt ? (performance.now() - lastSnapAt) : null,
    };
  }

  function useLoopback() { transport = loopbackTransport(); }

  window.Net = {
    host, join, sendInput, broadcastSnapshot, disconnect, debug, useLoopback,
    onPeerJoin: fn => on(cbs.peerJoin, fn),
    onPeerLeave: fn => on(cbs.peerLeave, fn),
    onInput: fn => on(cbs.input, fn),
    onSnapshot: fn => on(cbs.snapshot, fn),
    onError: fn => on(cbs.error, fn),
    get role() { return role; },
    get myId() { return myId; },
    get roomCode() { return roomCode; },
  };
})();
