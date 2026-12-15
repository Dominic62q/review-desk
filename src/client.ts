import { spawn } from 'node:child_process';
import { existsSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HOME, PORT } from './config.ts';

const BASE = `http://127.0.0.1:${PORT}`;
const TOKEN_FILE = join(HOME, 'token');
const token = () => (existsSync(TOKEN_FILE) ? readFileSync(TOKEN_FILE, 'utf8').trim() : '');

async function healthy(): Promise<boolean> {
  try {
    const r = await fetch(`${BASE}/api/health`, { headers: { 'x-desk-token': token() }, signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
}

// Start the review service in the background if it isn't running yet.
let starting: Promise<void> | null = null;
export function ensureService(): Promise<void> {
  starting ??= (async () => {
    if (await healthy()) return;
    const log = openSync(join(HOME, 'service.log'), 'a');
    const child = spawn(process.execPath, [join(import.meta.dirname, 'cli.ts'), 'serve'], { detached: true, stdio: ['ignore', log, log] });
    child.unref();
    for (let i = 0; i < 50; i++) {
      await new Promise((r) => setTimeout(r, 200));
      if (await healthy()) return;
    }
    throw new Error(`The review service did not start. See ${join(HOME, 'service.log')}.`);
  })().finally(() => (starting = null));
  return starting;
}

export async function api<T = any>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<T> {
  await ensureService();
  const r = await fetch(BASE + path, {
    method,
    headers: { 'x-desk-token': token(), 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.error ?? `Review service answered ${r.status}`);
  return data as T;
}