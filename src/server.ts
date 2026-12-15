import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODELS, HOME, LENSES, PORT } from './config.ts';
import { run } from './exec.ts';
import { diffPR, listPRs, listRepos, me, viewPR } from './gh.ts';
import { toMarkdown, type Report } from './review.ts';
import {
  eventsSince, getReport, previewPost, postReview, progress, watchReview, markNotified, pendingNotices, getReview, listReviews, pinnedModels, recover, setPinnedModels, startReview, stopEverything, stopReview, subscribe, type Envelope,
} from './service.ts';

// A random token in a private file. Every request must carry it, so a web page you visit
// cannot drive this service through localhost.
const TOKEN_FILE = join(HOME, 'token');
if (!existsSync(TOKEN_FILE)) writeFileSync(TOKEN_FILE, randomBytes(24).toString('hex'), { mode: 0o600 });
export const TOKEN = readFileSync(TOKEN_FILE, 'utf8').trim();

const ALLOWED_ORIGINS = new Set(['tauri://localhost', 'http://tauri.localhost', 'http://localhost:5173', 'http://127.0.0.1:5173']);

function authorised(req: IncomingMessage, url: URL): boolean {
  const host = req.headers.host ?? '';
  if (host !== `127.0.0.1:${PORT}` && host !== `localhost:${PORT}`) return false; // blocks DNS rebinding
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) return false;
  const given = String(req.headers['x-desk-token'] ?? url.searchParams.get('token') ?? '');
  const a = Buffer.from(given);
  const b = Buffer.from(TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}

function send(res: ServerResponse, code: number, body: unknown, origin?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json', 'cache-control': 'no-store' };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers['access-control-allow-origin'] = origin;
  res.writeHead(code, headers).end(JSON.stringify(body));
}

async function body(req: IncomingMessage): Promise<any> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 64 * 1024) throw Object.assign(new Error('Body too large'), { code: 413 });
    chunks.push(c as Buffer);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
}

let repoCache: { at: number; list: string[] } | null = null;
let modelCache: { at: number; list: string[] } | null = null;
async function allModels(): Promise<string[]> {
  if (modelCache && Date.now() - modelCache.at < 5 * 60_000) return modelCache.list;
  const list = (await run('opencode', ['models'])).split('\n').map((s) => s.trim()).filter((s) => /^[\w.-]+\//.test(s));
  modelCache = { at: Date.now(), list };
  return list;
}

// Live events. Replays everything after Last-Event-ID first, so a screen can join mid-run.
function stream(req: IncomingMessage, res: ServerResponse, url: URL, reviewId: string | null) {
  const origin = req.headers.origin;
  const headers: Record<string, string> = { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers['access-control-allow-origin'] = origin;
  res.writeHead(200, headers);
  const write = (e: Envelope) => res.write(`id: ${e.seq}\nevent: ${e.event.type}\ndata: ${JSON.stringify(e)}\n\n`);
  let replaying = true;
  const held: Envelope[] = [];
  let last = Number(req.headers['last-event-id'] ?? url.searchParams.get('after') ?? 0) || 0;
  const off = subscribe((e) => {
    if (reviewId && e.reviewId !== reviewId) return;
    if (!reviewId && e.event.type !== 'status') return; // the global stream only carries status changes
    if (replaying) held.push(e);
    else write(e);
  });
  if (reviewId) {
    for (const e of eventsSince(reviewId, last)) {
      write(e);
      last = e.seq;
    }
  }
  replaying = false;
  for (const e of held) if (!reviewId || e.seq > last) write(e);
  const beat = setInterval(() => res.write(': keep-alive\n\n'), 15_000);
  req.on('close', () => {
    clearInterval(beat);
    off();
  });
}

async function route(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
  const origin = req.headers.origin;
  if (req.method === 'OPTIONS' && origin && ALLOWED_ORIGINS.has(origin)) {
    res.writeHead(204, { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'content-type, x-desk-token', 'access-control-allow-methods': 'GET, POST, PUT' }).end();
    return;
  }
  if (!authorised(req, url)) return send(res, 403, { error: 'forbidden' });
  const p = url.pathname;
  const q = (k: string) => url.searchParams.get(k) ?? undefined;
  const m = p.match(/^\/api\/reviews\/(rv_\w+)(\/stop|\/events|\/report|\/progress|\/markdown|\/watch|\/notified|\/post-preview|\/post)?$/);

  if (req.method === 'GET' && p === '/api/health') return send(res, 200, { ok: true });
  if (req.method === 'GET' && p === '/api/me') return send(res, 200, { login: await me() });
  if (req.method === 'GET' && p === '/api/repos') {
    if (!repoCache || Date.now() - repoCache.at > 5 * 60_000 || q('fresh')) repoCache = { at: Date.now(), list: await listRepos() };
    return send(res, 200, repoCache.list);
  }
  if (req.method === 'GET' && p === '/api/prs') return send(res, 200, await listPRs(q('repo')!, q('state') === 'all' ? 'all' : 'open'));
  if (req.method === 'GET' && p === '/api/pr') return send(res, 200, await viewPR(q('repo')!, Number(q('n'))));
  if (req.method === 'GET' && p === '/api/pr/diff') return send(res, 200, { diff: await diffPR(q('repo')!, Number(q('n'))) });
  if (req.method === 'GET' && p === '/api/focuses') return send(res, 200, LENSES);
  if (req.method === 'GET' && p === '/api/models') return send(res, 200, { all: await allModels(), pinned: pinnedModels(), defaults: { reviewer: MODELS.reviewer, verifier: MODELS.verifier } });
  if (req.method === 'PUT' && p === '/api/models/pinned') return send(res, 200, { pinned: setPinnedModels((await body(req)).pinned ?? []) });
  if (req.method === 'GET' && p === '/api/events') return stream(req, res, url, null);
  if (req.method === 'GET' && p === '/api/notices') return send(res, 200, pendingNotices());
  if (req.method === 'GET' && p === '/api/reviews') return send(res, 200, listReviews({ repo: q('repo'), pr: q('pr') ? Number(q('pr')) : undefined }));
  if (req.method === 'POST' && p === '/api/reviews') {
    const b = await body(req);
    return send(res, 201, startReview(String(b.repo ?? ''), Number(b.pr), b.options ?? {}));
  }
  if (m) {
    const [, id, sub] = m;
    if (!getReview(id)) return send(res, 404, { error: 'No such review' });
    if (req.method === 'GET' && !sub) return send(res, 200, getReview(id));
    if (req.method === 'GET' && sub === '/report') return send(res, 200, getReport(id));
    if (req.method === 'GET' && sub === '/progress') return send(res, 200, progress(id));
    if (req.method === 'GET' && sub === '/markdown') {
      const r = getReport(id) as Report | null;
      return send(res, 200, { markdown: r ? toMarkdown(r) : null });
    }
    if (req.method === 'GET' && sub === '/events') return stream(req, res, url, id);
    if (req.method === 'POST' && sub === '/stop') return send(res, 200, stopReview(id));
    if (req.method === 'POST' && sub === '/watch') return send(res, 200, watchReview(id, String((await body(req)).sessionID ?? '')));
    if (req.method === 'GET' && sub === '/post-preview') {
      const ids = (q('ids') ?? '').split(',').map(Number).filter((x) => x > 0);
      return send(res, 200, await previewPost(id, ids));
    }
    if (req.method === 'POST' && sub === '/post') {
      const b = await body(req);
      const ids = Array.isArray(b.ids) ? b.ids.map(Number).filter((x: number) => x > 0) : undefined;
      return send(res, 200, await postReview(id, ids, !!b.again));
    }
    if (req.method === 'POST' && sub === '/notified') return send(res, 200, (markNotified(id), getReview(id)));
  }
  send(res, 404, { error: 'Not found' });
}

export async function serve(port = PORT): Promise<void> {
  const n = await recover();
  if (n) console.error(`Recovered ${n} unfinished review(s) from last time and cleaned them up.`);
  const server = createServer((req, res) => {
    route(req, res).catch((err) => {
      if (!res.headersSent) send(res, err?.code === 413 ? 413 : 400, { error: String(err?.message ?? err) });
    });
  });
  await new Promise<void>((ok) => server.listen(port, '127.0.0.1', ok));
  console.error(`Review service on http://127.0.0.1:${port} (token in ${TOKEN_FILE})`);
  const quit = async () => {
    console.error('Stopping reviews and cleaning up…');
    server.close();
    await stopEverything();
    process.exit(0);
  };
  process.once('SIGINT', quit);
  process.once('SIGTERM', quit);
}