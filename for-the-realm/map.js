// map.js — pure overworld / node-graph. No DOM, no GL, no net.
// Works alongside combat.js on a shared run state. map.js only touches
// state.map + state.phase transitions to/from 'map'; it doesn't spawn
// enemies itself — combat.js does, via Combat.startEncounter().
(function () {
  'use strict';

  // Narrative node table — positions are normalised [0,1] so main.js can
  // scale into whatever size SVG viewport it wants.
  // type: 'start' | 'combat' | 'rest' | 'boss'
  // For combat/boss nodes, encType references a key in Combat.ENCOUNTERS.
  const NODE_DEFS = [
    { id:'start',   x:0.50, y:0.92, type:'start', label:'Crown Road',       flavor:'The King’s seal hangs heavy on your cloak.' },
    { id:'n1',      x:0.50, y:0.76, type:'combat', encType:'skirmish',      label:'Toll Bridge',      flavor:'Two roadsmen demand coin you cannot spare.' },
    { id:'rest',    x:0.50, y:0.60, type:'rest',                            label:'Rook’s Rest',  flavor:'A ruined chapel. You camp under what’s left of the roof.' },
    { id:'n3a',     x:0.28, y:0.44, type:'combat', encType:'patrol',        label:'Darkwood Trail',   flavor:'Arrows in the canopy. Archer patrol.' },
    { id:'n3b',     x:0.72, y:0.44, type:'combat', encType:'ambush',        label:'Millstone Ford',   flavor:'Three bandits cross the shallows behind you.' },
    { id:'n4',      x:0.50, y:0.28, type:'combat', encType:'mixed',         label:'Cairn Pass',       flavor:'Steel and bowmen both — these are the Ogre’s.' },
    { id:'boss',    x:0.50, y:0.12, type:'boss',  encType:'bossOgre',       label:'Ogre Keep',        flavor:'It smells the crown on you.' },
  ];

  const EDGE_DEFS = [
    ['start', 'n1'],
    ['n1',    'rest'],
    ['rest',  'n3a'],
    ['rest',  'n3b'],
    ['n3a',   'n4'],
    ['n3b',   'n4'],
    ['n4',    'boss'],
  ];

  function makeMap() {
    const nodes = NODE_DEFS.map(d => ({
      ...d,
      visited: d.id === 'start',
      completed: d.id === 'start',
    }));
    const edges = EDGE_DEFS.map(([a,b]) => ({a, b}));
    return {
      nodes,
      edges,
      partyNodeId: 'start',
      startNodeId: 'start',
      bossNodeId: 'boss',
    };
  }

  function getNode(map, id) { return map.nodes.find(n => n.id === id); }

  function neighborsOf(map, id) {
    const out = [];
    for (const e of map.edges) {
      if (e.a === id) out.push(e.b);
      else if (e.b === id) out.push(e.a);
    }
    return out;
  }

  // A node is reachable if it's adjacent to the party AND hasn't been fully
  // completed yet. Completed nodes remain on the map but aren't re-enterable.
  function canMove(map, toId) {
    if (toId === map.partyNodeId) return false;
    const nb = neighborsOf(map, map.partyNodeId);
    if (!nb.includes(toId)) return false;
    const n = getNode(map, toId);
    if (!n) return false;
    if (n.completed) return false;
    return true;
  }

  // Move the party pawn to a new node. Does NOT trigger encounters —
  // main.js does that after observing the move, so the network protocol
  // stays small (just "the party is at X now").
  // Returns the arrival node on success.
  function move(state, toId) {
    if (!state.map) return {ok:false, err:'no map'};
    if (state.phase !== 'map') return {ok:false, err:'not on map'};
    if (!canMove(state.map, toId)) return {ok:false, err:'invalid move'};
    state.map.partyNodeId = toId;
    const n = getNode(state.map, toId);
    n.visited = true;
    pushLog(state, `Party arrives at ${n.label}.`);
    return {ok:true, node:n};
  }

  function markCompleted(map, nodeId) {
    const n = getNode(map, nodeId);
    if (n) n.completed = true;
  }

  // True if every path to the boss is blocked OR no legal moves remain.
  function isStuck(map) {
    return neighborsOf(map, map.partyNodeId).every(id => getNode(map, id).completed);
  }

  function pushLog(state, msg) {
    if (!state.log) state.log = [];
    state.log.push({t: state.tick || 0, msg});
    if (state.log.length > 12) state.log.shift();
  }

  // Exposed as Overworld (not Map) to avoid shadowing the native ES Map class —
  // which net.js uses internally (`new Map()` for its peer registry). Don't rename back.
  window.Overworld = {
    NODE_DEFS, EDGE_DEFS,
    makeMap,
    getNode, neighborsOf,
    canMove, move,
    markCompleted,
    isStuck,
  };
})();
