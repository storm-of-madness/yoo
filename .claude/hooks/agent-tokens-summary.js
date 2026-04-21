#!/usr/bin/env node
// Print a summary of recorded subagent token spend.
// Usage:
//   node .claude/hooks/agent-tokens-summary.js            # all-time totals per agent_type
//   node .claude/hooks/agent-tokens-summary.js <session>  # filter to a session_id
//   node .claude/hooks/agent-tokens-summary.js --raw      # dump raw JSONL
//
// Cost estimate uses Anthropic's published list prices as of 2026 for
// Claude Opus 4.x / Sonnet 4.x. Adjust if you want different rates.

const fs = require('fs');
const path = require('path');

const LOG = path.join(__dirname, '..', 'logs', 'agent-tokens.jsonl');

// $ per MTok  (input, output, cache_create, cache_read)
const PRICE = {
  opus:   [15.00, 75.00, 18.75, 1.50],
  sonnet: [ 3.00, 15.00,  3.75, 0.30],
  haiku:  [ 1.00,  5.00,  1.25, 0.10],
};
// Agent → tier mapping. Override with AGENT_MODEL_TIER env (JSON) if desired.
const DEFAULT_TIER = {
  'game-director': 'opus',
  'game-architect': 'opus',
  'game-play-implementer': 'sonnet',
};

function tierFor(agent) {
  try { const env = JSON.parse(process.env.AGENT_MODEL_TIER || '{}'); if (env[agent]) return env[agent]; } catch {}
  return DEFAULT_TIER[agent] || 'sonnet';
}
function cost(row) {
  const p = PRICE[tierFor(row.agent_type)];
  if (!p) return 0;
  return (row.input_tokens * p[0] + row.output_tokens * p[1] + row.cache_creation_input_tokens * p[2] + row.cache_read_input_tokens * p[3]) / 1e6;
}
function pad(s, n) { s = String(s); return s + ' '.repeat(Math.max(0, n - s.length)); }
function padL(s, n) { s = String(s); return ' '.repeat(Math.max(0, n - s.length)) + s; }
function fmt(n) { return n.toLocaleString('en-US'); }

if (!fs.existsSync(LOG)) {
  console.log('No subagent invocations logged yet.');
  console.log(`Expected log at: ${LOG}`);
  process.exit(0);
}

const raw = fs.readFileSync(LOG, 'utf8').split(/\r?\n/).filter(Boolean);
let rows = raw.map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

const args = process.argv.slice(2);
if (args.includes('--raw')) {
  for (const r of rows) console.log(JSON.stringify(r));
  process.exit(0);
}
const sessionArg = args.find((a) => !a.startsWith('--'));
if (sessionArg) rows = rows.filter((r) => r.session_id === sessionArg);

if (!rows.length) { console.log('No matching rows.'); process.exit(0); }

// Per-agent aggregation
const agg = {};
for (const r of rows) {
  const k = r.agent_type;
  if (!agg[k]) agg[k] = { invocations: 0, input: 0, output: 0, cacheCreate: 0, cacheRead: 0, total: 0, cost: 0 };
  agg[k].invocations++;
  agg[k].input       += r.input_tokens;
  agg[k].output      += r.output_tokens;
  agg[k].cacheCreate += r.cache_creation_input_tokens;
  agg[k].cacheRead   += r.cache_read_input_tokens;
  agg[k].total       += r.total_tokens;
  agg[k].cost        += cost(r);
}

const entries = Object.entries(agg).sort((a, b) => b[1].total - a[1].total);
const cols = [
  ['agent_type', 24], ['calls', 6],
  ['input', 12], ['output', 10], ['cache+', 10], ['cache_r', 12],
  ['total', 12], ['~cost (USD)', 12],
];
console.log(cols.map(([h, w]) => (h === 'agent_type' ? pad(h, w) : padL(h, w))).join('  '));
console.log(cols.map(([, w]) => '-'.repeat(w)).join('  '));

let grand = { invocations: 0, input: 0, output: 0, cacheCreate: 0, cacheRead: 0, total: 0, cost: 0 };
for (const [name, a] of entries) {
  console.log([
    pad(name, 24),
    padL(a.invocations, 6),
    padL(fmt(a.input), 12),
    padL(fmt(a.output), 10),
    padL(fmt(a.cacheCreate), 10),
    padL(fmt(a.cacheRead), 12),
    padL(fmt(a.total), 12),
    padL('$' + a.cost.toFixed(4), 12),
  ].join('  '));
  grand.invocations += a.invocations;
  grand.input       += a.input;
  grand.output      += a.output;
  grand.cacheCreate += a.cacheCreate;
  grand.cacheRead   += a.cacheRead;
  grand.total       += a.total;
  grand.cost        += a.cost;
}
console.log(cols.map(([, w]) => '-'.repeat(w)).join('  '));
console.log([
  pad('TOTAL', 24),
  padL(grand.invocations, 6),
  padL(fmt(grand.input), 12),
  padL(fmt(grand.output), 10),
  padL(fmt(grand.cacheCreate), 10),
  padL(fmt(grand.cacheRead), 12),
  padL(fmt(grand.total), 12),
  padL('$' + grand.cost.toFixed(4), 12),
].join('  '));

console.log('');
console.log(`${rows.length} invocations tracked in ${LOG}`);
if (sessionArg) console.log(`(filtered to session_id=${sessionArg})`);
console.log('Cost is a list-price estimate; your actual billing may differ (esp. on subscription plans).');
