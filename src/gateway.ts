// The app gateway: serves the built page (app/dist) and forwards /api to the review service and
// /oc to the chat server, adding their keys. The Mac app's window loads this page.
// Started by the Mac app as `node src/cli.ts app`; it also starts the chat server and review service.
import { spawn } from 'node:child_process';
import { existsSync, openSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, request, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { HOME, PORT as SERVICE_PORT } from './config.ts';
import { CHAT_PORT } from './desk.ts';
import { checkRequest } from './gateway-rules.ts';

export const APP_PORT = 5174;
const DIST = join(import.meta.dirname, '..', 'app', 'dist');
const CLI = join(import.meta.dirname, 'cli.ts');
const read = (f: string) => (existsSync(join(HOME, f)) ? readFileSync(join(HOME, f), 'utf8').trim() : '');
const chatAuth = () => 'Basic ' + Buffer.from('opencode:' + read('opencode-password')).toString('base64');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.ico': 'image/x-icon',
};

const up = (port: number, path: string, headers: Record<string, string>) =>
  fetch(`http://127.0.0.1:${port}${path}`, { headers, signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false);

// Start what isn't running: `desk` runs the chat server and the bridge (and the review service if needed).
let lastEnsure = 0;
async function ensure() {
  if (Date.now() - lastEnsure < 10_000) return;
  lastEnsure = Date.now();
  const [svc, chat] = await Promise.all([
    up(SERVICE_PORT, '/api/health', { 'x-desk-token': read('token') }),
    up(CHAT_PORT, '/api/info', { authorization: chatAuth() }),
  ]);
  if (svc && chat) return;
  const log = openSync(join(HOME, chat ? 'service.log' : 'desk.log'), 'a');
  spawn(process.execPath, [CLI, chat ? 'serve' : 'desk'], { detached: true, stdio: ['ignore', log, log] }).unref();
}

function forward(req: IncomingMessage, res: ServerResponse, port: number, path: string, headers: Record<string, string>) {
  const h = { ...req.headers, ...headers, host: `127.0.0.1:${port}` };
  delete h.origin;
  delete h.cookie;
  delete h.referer;
  const up = request({ host: '127.0.0.1', port, path, method: req.method, headers: h }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on('error', () => {
    void ensure();
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
    res.end('{"error":"Starting up, try again in a moment"}');
  });
  // The page went away (e.g. an event stream was closed): stop the upstream request too.
  res.on('close', () => !res.writableFinished && up.destroy());
  req.pipe(up);
}

async function page(url: string, res: ServerResponse) {
  const path = normalize(decodeURIComponent(url.split('?')[0])).replace(/^(\.\.[/\\])+/, '');
  let file = join(DIST, path);
  if (!file.startsWith(DIST) || !existsSync(file) || path === '/' || !extname(file)) file = join(DIST, 'index.html');
  try {
    const body = await readFile(file);
    const html = file.endsWith('index.html');
    res.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': html ? 'no-cache' : 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    });
    res.end(body);
  } catch {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end('The app is not built. Run: cd app && npx vite build');
  }
}

export function startGateway(): Promise<void> {
  void ensure();
  const server = createServer((req, res) => {
    const url = req.url ?? '/';
    const api = url.startsWith('/api');
    const oc = url.startsWith('/oc/');
    if (api || oc) {
      const err = checkRequest(APP_PORT, req.method ?? 'GET', url, req.headers);
      if (err) {
        res.writeHead(403, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ error: err }));
      }
      if (api) return forward(req, res, SERVICE_PORT, url, { 'x-desk-token': read('token') });
      return forward(req, res, CHAT_PORT, url.slice(3), { authorization: chatAuth() });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      return res.end();
    }
    void page(url, res);
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(APP_PORT, '127.0.0.1', () => resolve());
  });
}