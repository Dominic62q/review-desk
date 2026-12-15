import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { spawn } from 'node:child_process';
import { existsSync, openSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// The review service only answers requests that carry its private key. The browser never
// sees the key: this dev proxy adds it on the way through.
const HOME = join(homedir(), '.review-desk');
const SERVICE = 'http://127.0.0.1:4317';
const token = () => (existsSync(join(HOME, 'token')) ? readFileSync(join(HOME, 'token'), 'utf8').trim() : '');

// Start the review service if it isn't running.
const service = (): Plugin => ({
  name: 'review-service',
  async configureServer() {
    const ok = await fetch(`${SERVICE}/api/health`, { headers: { 'x-desk-token': token() } }).then((r) => r.ok, () => false);
    if (ok) return;
    const log = openSync(join(HOME, 'service.log'), 'a');
    spawn(process.execPath, [join(import.meta.dirname, '..', 'src', 'cli.ts'), 'serve'], { detached: true, stdio: ['ignore', log, log] }).unref();
  },
});

export default defineConfig({
  plugins: [vue(), service()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: SERVICE,
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (req) => {
            req.setHeader('x-desk-token', token());
            req.removeHeader('origin');
          });
        },
      },
    },
  },
});