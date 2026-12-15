import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { spawn } from 'node:child_process';
import { existsSync, openSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { checkRequest } from '../src/gateway-rules.ts';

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

const guard = (): Plugin => ({
  name: 'review-desk-guard',
  configureServer(server) {
    void ensure();
    server.middlewares.use((req, res, next) => {
      const url = req.url ?? '';
      if (!url.startsWith('/api') && !url.startsWith('/oc/')) return next();
      const err = checkRequest(PORT, req.method ?? 'GET', url, req.headers);
      if (err) {
        res.statusCode = 403;
        return res.end(JSON.stringify({ error: err }));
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