import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { spawn } from 'node:child_process';
import { existsSync, openSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// The browser never sees the app's keys: this dev server adds them on the way through,
// after checking that the request really comes from this page.
const HOME = join(homedir(), '.review-desk');
const PORT = 5173;
const SERVICE = 'http://127.0.0.1:4317';
const CHAT = 'http://127.0.0.1:4318';
const read = (f: string) => (existsSync(join(HOME, f)) ? readFileSync(join(HOME, f), 'utf8').trim() : '');
const token = () => read('token');
const chatAuth = () => 'Basic ' + Buffer.from('opencode:' + read('opencode-password')).toString('base64');
const CLI = join(import.meta.dirname, '..', 'src', 'cli.ts');

const up = (url: string, headers: Record<string, string>) =>
  fetch(url, { headers, signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false);

// Start what isn't running: `desk` runs the chat server and the bridge (and the review service
// if needed); `serve` runs only the review service.
let lastEnsure = 0;
async function ensure() {
  if (Date.now() - lastEnsure < 10_000) return;
  lastEnsure = Date.now();
  const [svc, chat] = await Promise.all([up(`${SERVICE}/api/health`, { 'x-desk-token': token() }), up(`${CHAT}/api/info`, { authorization: chatAuth() })]);
  if (svc && chat) return;
  const log = openSync(join(HOME, chat ? 'service.log' : 'desk.log'), 'a');
  spawn(process.execPath, [CLI, chat ? 'serve' : 'desk'], { detached: true, stdio: ['ignore', log, log] }).unref();
}

// What the page may ask the chat server for. Everything else (files, shells, MCP, credentials…) is refused.
const CHAT_ALLOW: [string, RegExp][] = [
  ['GET', /^\/api\/event$/],
  ['GET', /^\/api\/location$/],
  ['GET', /^\/api\/session(\?.*)?$/],
  ['GET', /^\/api\/session\/active$/],
  ['POST', /^\/api\/session$/],
  ['GET', /^\/api\/session\/ses_\w+$/],
  ['DELETE', /^\/api\/session\/ses_\w+$/],
  ['GET', /^\/api\/session\/ses_\w+\/message(\?.*)?$/],
  ['POST', /^\/api\/session\/ses_\w+\/(prompt|interrupt|model)$/],
  ['POST', /^\/api\/session\/ses_\w+\/permission\/per_\w+\/reply$/],
  ['GET', /^\/api\/permission\/request$/],
];

const guard = (): Plugin => ({
  name: 'review-desk-guard',
  configureServer(server) {
    void ensure();
    server.middlewares.use((req, res, next) => {
      const url = req.url ?? '';
      if (!url.startsWith('/api') && !url.startsWith('/oc/')) return next();
      // Only this page: right host (stops DNS rebinding), and no other site's origin (stops CSRF).
      const host = req.headers.host ?? '';
      const origin = req.headers.origin;
      const site = req.headers['sec-fetch-site'];
      const okHost = host === `127.0.0.1:${PORT}` || host === `localhost:${PORT}`;
      const okOrigin = !origin || origin === `http://${host}`;
      const okSite = !site || site === 'same-origin' || site === 'none';
      if (!okHost || !okOrigin || !okSite) {
        res.statusCode = 403;
        return res.end('{"error":"Forbidden"}');
      }
      if (url.startsWith('/oc/')) {
        const p = url.slice(3);
        if (!CHAT_ALLOW.some(([m, re]) => m === req.method && re.test(p))) {
          res.statusCode = 403;
          return res.end('{"error":"Not allowed from the app"}');
        }
      }
      next();
    });
  },
});

const restartOnError = (proxy: any) => proxy.on('error', () => void ensure());

export default defineConfig({
  plugins: [vue(), guard()],
  server: {
    host: '127.0.0.1',
    port: PORT,
    strictPort: true,
    fs: { allow: ['..'] },
    proxy: {
      '/api': {
        target: SERVICE,
        changeOrigin: true,
        configure: (proxy) => {
          restartOnError(proxy);
          proxy.on('proxyReq', (req) => {
            req.setHeader('x-desk-token', token());
            req.removeHeader('origin');
          });
        },
      },
      '/oc': {
        target: CHAT,
        changeOrigin: true,
        rewrite: (p) => p.slice(3),
        configure: (proxy) => {
          restartOnError(proxy);
          proxy.on('proxyReq', (req) => {
            req.setHeader('authorization', chatAuth());
            req.removeHeader('origin');
            req.removeHeader('cookie');
          });
        },
      },
    },
  },
});