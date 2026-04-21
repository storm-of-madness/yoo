#!/usr/bin/env node
// SubagentStop hook: sums token usage across the subagent's transcript
// and appends a per-invocation record to .claude/logs/agent-tokens.jsonl.
//
// Fails quietly (exit 0) so a hook error never blocks a Claude Code session.

const fs = require('fs');
const path = require('path');

// On Windows, path may arrive as git-bash style `/c/Users/...`; normalize.
function normalizePath(p) {
  if (!p) return p;
  if (process.platform !== 'win32') return p;
  const m = /^\/([a-zA-Z])\/(.*)$/.exec(p);
  return m ? `${m[1].toUpperCase()}:/${m[2]}` : p;
}

let input = '';
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', () => {
  try {
    const hook = JSON.parse(input || '{}');
    const transcript = normalizePath(hook.agent_transcript_path || hook.transcript_path);
    if (!transcript || !fs.existsSync(transcript)) {
      process.exit(0);
    }
    const raw = fs.readFileSync(transcript, 'utf8');
    const totals = { input: 0, output: 0, cacheCreate: 0, cacheRead: 0, messages: 0 };
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      // Usage may sit at top-level or nested under .message
      const usage = (msg && msg.usage) || (msg && msg.message && msg.message.usage);
      if (!usage) continue;
      totals.messages++;
      totals.input       += usage.input_tokens || 0;
      totals.output      += usage.output_tokens || 0;
      totals.cacheCreate += usage.cache_creation_input_tokens || 0;
      totals.cacheRead   += usage.cache_read_input_tokens || 0;
    }
    const entry = {
      ts: new Date().toISOString(),
      session_id: hook.session_id || null,
      agent_id: hook.agent_id || null,
      agent_type: hook.agent_type || hook.subagent_type || 'unknown',
      cwd: hook.cwd || null,
      assistant_messages: totals.messages,
      input_tokens: totals.input,
      output_tokens: totals.output,
      cache_creation_input_tokens: totals.cacheCreate,
      cache_read_input_tokens: totals.cacheRead,
      total_tokens: totals.input + totals.output + totals.cacheCreate + totals.cacheRead,
      transcript: transcript,
    };
    // Workspace-level log (shared across all demos under game-demos/)
    const logDir = path.join(__dirname, '..', 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    fs.appendFileSync(path.join(logDir, 'agent-tokens.jsonl'), JSON.stringify(entry) + '\n');
  } catch (e) {
    try { fs.appendFileSync(path.join(__dirname, '..', 'logs', 'hook-errors.log'), `${new Date().toISOString()} ${e && e.message}\n`); } catch {}
  }
  process.exit(0);
});
