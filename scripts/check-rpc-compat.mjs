#!/usr/bin/env node
/**
 * Live RPC protocol compatibility smoke test against the bundled Pi runtime.
 * Spawns bundled Pi with `--mode rpc --no-session` (zero system CLI required)
 * and verifies core RPC commands & response schemas.
 */

import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { StringDecoder } from 'string_decoder';

const ROOT = path.resolve(import.meta.dirname, '..');

function resolveBundledCli() {
  const vendorCli = path.join(ROOT, 'vendor', 'pi-runtime', 'dist', 'bundle', 'cli.js');
  if (fs.existsSync(vendorCli)) {
    return { script: vendorCli, label: 'vendor/pi-runtime' };
  }
  const npmCli = path.join(ROOT, 'node_modules', '@earendil-works', 'pi-coding-agent', 'dist', 'bundle', 'cli.js');
  if (fs.existsSync(npmCli)) {
    return { script: npmCli, label: 'node_modules/@earendil-works/pi-coding-agent' };
  }
  throw new Error('Bundled Pi CLI not found. Run npm install first.');
}

async function main() {
  const { script, label } = resolveBundledCli();
  console.log(`[compat] Testing bundled Pi runtime: ${label} (${script})`);

  const child = spawn(process.execPath, [script, '--mode', 'rpc', '--no-session', '--offline'], {
    cwd: ROOT,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  const pending = new Map();
  let reqId = 0;
  let buffer = '';
  const decoder = new StringDecoder('utf8');
  let stderr = '';

  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString('utf8');
  });

  child.stdout.on('data', (chunk) => {
    buffer += decoder.write(chunk);
    let idx = buffer.indexOf('\n');
    while (idx !== -1) {
      let line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      if (line.trim()) {
        const rec = JSON.parse(line);
        if (rec.type === 'response' && rec.id && pending.has(rec.id)) {
          const { resolve, reject, timer } = pending.get(rec.id);
          pending.delete(rec.id);
          clearTimeout(timer);
          if (rec.success) {
            resolve(rec.data);
          } else {
            reject(new Error(`RPC ${rec.command} failed: ${rec.error}`));
          }
        }
      }
      idx = buffer.indexOf('\n');
    }
  });

  const send = (type, payload = {}) =>
    new Promise((resolve, reject) => {
      const id = `compat-${++reqId}`;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timeout waiting for ${type}. stderr:\n${stderr}`));
      }, 20000);
      pending.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ id, type, ...payload }) + '\n');
    });

  try {
    const state = await send('get_state');
    if (typeof state.isStreaming !== 'boolean' || typeof state.thinkingLevel !== 'string') {
      throw new Error(`Unexpected get_state shape: ${JSON.stringify(state)}`);
    }
    console.log(`[compat] ✓ get_state (thinking=${state.thinkingLevel}, model=${state.model?.id ?? 'none'})`);

    const modelsRes = await send('get_available_models');
    if (!Array.isArray(modelsRes?.models)) {
      throw new Error('Unexpected get_available_models shape');
    }
    console.log(`[compat] ✓ get_available_models (${modelsRes.models.length} models)`);

    const levelsRes = await send('get_available_thinking_levels');
    if (!Array.isArray(levelsRes?.levels)) {
      throw new Error('Unexpected get_available_thinking_levels shape');
    }
    console.log(`[compat] ✓ get_available_thinking_levels (${levelsRes.levels.join(', ')})`);

    const cmdsRes = await send('get_commands');
    if (!Array.isArray(cmdsRes?.commands)) {
      throw new Error('Unexpected get_commands shape');
    }
    console.log(`[compat] ✓ get_commands (${cmdsRes.commands.length} discoverable commands)`);

    const stats = await send('get_session_stats');
    if (typeof stats?.totalMessages !== 'number') {
      throw new Error('Unexpected get_session_stats shape');
    }
    console.log(`[compat] ✓ get_session_stats (messages=${stats.totalMessages})`);

    const msgsRes = await send('get_messages');
    if (!Array.isArray(msgsRes?.messages)) {
      throw new Error('Unexpected get_messages shape');
    }
    console.log(`[compat] ✓ get_messages (${msgsRes.messages.length} messages)`);

    console.log('\n[compat] ALL Pi RPC protocol checks passed!');
  } finally {
    child.stdin.end();
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        try {
          child.kill('SIGTERM');
        } catch {}
        resolve();
      }, 3000);
      child.once('exit', () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
}

main().catch((err) => {
  console.error('[compat] FAILED:', err);
  process.exit(1);
});
