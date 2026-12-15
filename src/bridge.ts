// Connects the chat (an OpenCode server) to the review service:
// 1. notices when a chat session starts a review, and remembers which session asked;
// 2. when that review ends, posts a short note into the session so the assistant reacts.
import { api, ensureService } from './client.ts';
import { HOME, PORT } from './config.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReviewRow } from './service.ts';
import { Watchdog } from './watchdog.ts';

export type OpenCode = { base: string; auth: string };

const log = (...a: unknown[]) => console.error(new Date().toISOString().slice(11, 19), 'bridge', ...a);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Reads a Server-Sent Events stream and calls onData for each JSON message. Reconnects.
async function follow(url: string, headers: Record<string, string>, onData: (d: any) => void | Promise<void>, signal: AbortSignal) {
  while (!signal.aborted) {
    try {
      const r = await fetch(url, { headers: { ...headers, accept: 'text/event-stream' }, signal });
      if (!r.ok || !r.body) throw new Error(`${url} answered ${r.status}`);
      const reader = r.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const line = chunk.split('\n').find((l) => l.startsWith('data:'));
          if (!line) continue;
          try {
            await onData(JSON.parse(line.slice(5)));
          } catch (err) {
            log('handler error', err);
          }
        }
      }
    } catch (err: any) {
      if (signal.aborted) return;
      log('stream lost, retrying:', err?.message ?? err);
    }
    await sleep(2000);
  }
}

function notice(r: ReviewRow): string {
  const what = `${r.repo}#${r.pr}`;
  if (r.status === 'done')
    return `[Review Desk] Review ${r.id} of ${what} finished: ${r.confirmed} confirmed bug${r.confirmed === 1 ? '' : 's'}, ${r.dropped} dropped as false alarm${r.dropped === 1 ? '' : 's'}. Call get_report with review_id ${r.id} and give the user a short summary.`;
  return `[Review Desk] Review ${r.id} of ${what} ${r.status === 'interrupted' ? 'was interrupted (the review service restarted)' : 'failed: ' + (r.error ?? 'unknown error')}. Tell the user in one line and offer to run it again.`;
}

export async function startBridge(oc: OpenCode, signal: AbortSignal): Promise<void> {
  await ensureService();
  const ocHeaders = { authorization: oc.auth, 'content-type': 'application/json' };
  const sending = new Set<string>();

  const deliver = async (r: ReviewRow) => {
    if (!r.chatSession || r.notified || ['queued', 'running'].includes(r.status) || sending.has(r.id)) return;
    sending.add(r.id);
    try {
      if (r.status === 'stopped') {
        // Someone stopped it on purpose; the chat already knows.
        await api('POST', `/api/reviews/${r.id}/notified`);
        return;
      }
      const res = await fetch(`${oc.base}/api/session/${r.chatSession}/synthetic`, {
        method: 'POST',
        headers: ocHeaders,
        // A fixed id makes a repeat delivery harmless.
        body: JSON.stringify({ id: `msg_review${r.id.replace(/[^A-Za-z0-9]/g, '')}`, text: notice(r), description: `Review ${r.status === 'done' ? 'finished' : r.status}: ${r.repo}#${r.pr}`, delivery: 'queue', metadata: { reviewDesk: { reviewId: r.id } } }),
      });
      if (!res.ok && res.status !== 409) throw new Error(`synthetic answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
      await api('POST', `/api/reviews/${r.id}/notified`);
      log('told', r.chatSession, 'about', r.id, r.status);
    } catch (err: any) {
      log('could not deliver', r.id, err?.message ?? err);
    } finally {
      sending.delete(r.id);
    }
  };

  // Catch up on anything that ended while the bridge was away.
  for (const r of await api<ReviewRow[]>('GET', '/api/notices')) await deliver(r);

  // Review service: status changes.
  const token = readFileSync(join(HOME, 'token'), 'utf8').trim();
  void follow(`http://127.0.0.1:${PORT}/api/events`, { 'x-desk-token': token }, async (env) => {
    if (env?.event?.type === 'status') await deliver(env.event.review as ReviewRow);
  }, signal);

  // Retry chat turns whose model call went silent.
  const dog = new Watchdog();
  const tick = setInterval(async () => {
    const { retry, giveUp } = dog.check();
    for (const id of retry) {
      log('turn stalled, retrying', id);
      await fetch(`${oc.base}/api/session/${id}/interrupt`, { method: 'POST', headers: ocHeaders }).catch(() => {});
      await fetch(`${oc.base}/api/session/${id}/synthetic`, {
        method: 'POST',
        headers: ocHeaders,
        body: JSON.stringify({ text: '[Review Desk] The model stopped responding for 2 minutes, so the last step was cut off and is being retried. Carry on with the user\'s request from where you were.', description: 'Retrying a stalled step' }),
      }).catch(() => {});
    }
    for (const id of giveUp) {
      log('turn stalled again, stopping', id);
      await fetch(`${oc.base}/api/session/${id}/interrupt`, { method: 'POST', headers: ocHeaders }).catch(() => {});
    }
  }, 15_000);
  signal.addEventListener('abort', () => clearInterval(tick), { once: true });

  // OpenCode: spot start_review results and link the review to the session.
  void follow(`${oc.base}/api/event`, ocHeaders, async (e) => {
    dog.see(e);
    if (e?.type !== 'session.tool.success') return;
    const d = e.data ?? {};
    const text = (d.content ?? []).map((c: any) => c?.text ?? '').join('\n');
    const m = text.match(/^Review (rv_\w+) (?:started|is queued)/m);
    if (!m || !d.sessionID) return;
    const r = await api<ReviewRow>('POST', `/api/reviews/${m[1]}/watch`, { sessionID: d.sessionID });
    log('linked', m[1], 'to', d.sessionID);
    await deliver(r); // in case it already ended
  }, signal);
}

// node src/bridge.ts <opencode-url> <password>
if (import.meta.main) {
  const [base, password] = process.argv.slice(2);
  if (!base || !password) {
    console.error('usage: node src/bridge.ts <opencode-url> <password>');
    process.exit(2);
  }
  const ctrl = new AbortController();
  process.once('SIGINT', () => ctrl.abort());
  process.once('SIGTERM', () => ctrl.abort());
  await startBridge({ base, auth: 'Basic ' + Buffer.from('opencode:' + password).toString('base64') }, ctrl.signal);
  log('running');
  await new Promise((r) => ctrl.signal.addEventListener('abort', r));
  process.exit(0);
}