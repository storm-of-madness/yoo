// P2P layer using PeerJS (WebRTC). Host is authoritative: it runs the
// simulation and broadcasts state. Guests send inputs and pickup/drop
// requests. Connection setup happens in the lobby screen.

// PeerJS is loaded as a global via a <script> tag in index.html.
// eslint-disable-next-line no-undef
const PeerCtor = window.Peer;

const PEER_ID_PREFIX = 'mg-';

function genId() {
  return PEER_ID_PREFIX + Math.random().toString(36).slice(2, 8);
}

export function createNetwork() {
  return {
    peer: null,
    mode: null,             // 'host' | 'guest'
    myId: null,
    hostId: null,
    conns: new Map(),       // peerId -> DataConnection  (host: all guests; guest: host only)
    listeners: {},          // { seed, hello, input, state, event, req_pickup, req_drop, peer_joined, peer_left, open }
    on(evt, fn) { this.listeners[evt] = fn; },
    send(peerId, msg) {
      const c = this.conns.get(peerId);
      if (c && c.open) c.send(msg);
    },
    sendAll(msg) {
      for (const c of this.conns.values()) if (c.open) c.send(msg);
    },
  };
}

function wireConnection(net, conn) {
  net.conns.set(conn.peer, conn);
  conn.on('open', () => {
    net.listeners.peer_joined?.(conn.peer);
  });
  conn.on('data', (msg) => {
    if (!msg || typeof msg !== 'object') return;
    const handler = net.listeners[msg.t];
    if (handler) handler(msg, conn.peer);
  });
  conn.on('close', () => {
    net.conns.delete(conn.peer);
    net.listeners.peer_left?.(conn.peer);
  });
  conn.on('error', (err) => {
    console.warn('peer conn error', err);
  });
}

// ---- Host ----
export function startHost(net) {
  return new Promise((resolve, reject) => {
    if (!PeerCtor) return reject(new Error('PeerJS not loaded'));
    net.mode = 'host';
    const desiredId = genId();
    const peer = new PeerCtor(desiredId);
    net.peer = peer;
    peer.on('open', (id) => {
      net.myId = id;
      net.hostId = id;
      resolve(id);
    });
    peer.on('connection', (conn) => {
      wireConnection(net, conn);
    });
    peer.on('error', (err) => {
      console.warn('peer error', err);
      if (!net.myId) reject(err);
    });
  });
}

// ---- Guest ----
export function startGuest(net, hostId) {
  return new Promise((resolve, reject) => {
    if (!PeerCtor) return reject(new Error('PeerJS not loaded'));
    net.mode = 'guest';
    const desiredId = genId();
    const peer = new PeerCtor(desiredId);
    net.peer = peer;
    peer.on('open', (id) => {
      net.myId = id;
      net.hostId = hostId;
      const conn = peer.connect(hostId, { reliable: true });
      wireConnection(net, conn);
      conn.on('open', () => resolve(id));
      conn.on('error', reject);
    });
    peer.on('error', (err) => {
      console.warn('peer error', err);
      if (!net.myId) reject(err);
    });
  });
}
