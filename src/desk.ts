// Starts everything the app needs: the review service, a private OpenCode server for the chat
// (with the app's own config and none of the user's personal instructions), and the bridge.
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { HOME } from './config.ts';
import { ensureService } from './client.ts';
import { startBridge } from './bridge.ts';

export const CHAT_PORT = 4318;
const CONFIG = join(import.meta.dirname, '..', 'opencode', 'opencode.json');
const PASS_FILE = join(HOME, 'opencode-password');

export function chatPassword(): string {
  if (!existsSync(PASS_FILE)) writeFileSync(PASS_FILE, randomBytes(24).toString('base64url'), { mode: 0o600 });
  return readFileSync(PASS_FILE, 'utf8').trim();
}

export async function startDesk(signal: AbortSignal): Promise<{ base: string; password: string; server: ChildProcess }> {
  await ensureService();
  const password = chatPassword();
  const base = `http://127.0.0.1:${CHAT_PORT}`;
  const auth = 'Basic ' + Buffer.from('opencode:' + password).toString('base64');
  const log = openSync(join(HOME, 'chat-server.log'), 'a');
  const server = spawn('opencode', ['serve', '--hostname', '127.0.0.1', '--port', String(CHAT_PORT)], {
    cwd: homedir(),
    stdio: ['ignore', log, log],
    env: {
      ...process.env,
      OPENCODE_CONFIG: CONFIG,
      REVIEW_DESK_MCP: join(import.meta.dirname, 'mcp.ts'), // the config's MCP command reads this, so no machine path is stored
      OPENCODE_SERVER_PASSWORD: password,
      // Keep the user's personal AGENTS.md / CLAUDE.md out of the app's agent.
      OPENCODE_DISABLE_PROJECT_CONFIG: '1',
      OPENCODE_DISABLE_CLAUDE_CODE_PROMPT: '1',
    },
  });
  signal.addEventListener('abort', () => server.kill('SIGTERM'), { once: true });
  for (let i = 0; ; i++) {
    if (server.exitCode != null) throw new Error(`The chat server exited. See ${join(HOME, 'chat-server.log')}.`);
    try {
      if ((await fetch(base + '/api/info', { headers: { authorization: auth }, signal: AbortSignal.timeout(1500) })).ok) break;
    } catch {}
    if (i > 100) throw new Error('The chat server did not start.');
    await new Promise((r) => setTimeout(r, 200));
  }
  await startBridge({ base, auth }, signal);
  return { base, password, server };
}