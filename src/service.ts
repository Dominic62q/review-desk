import { randomUUID } from 'node:crypto';
import { DEFAULT_PINNED, MAX_PARALLEL_REVIEWS, MODELS } from './config.ts';
import { deleteSession } from './agents.ts';
import { db, getSetting, setSetting } from './db.ts';
import { planReviewers, reviewPR, StopError, type Report, type ReviewEvent, type ReviewOptions } from './review.ts';
import { removeWorktree } from './worktree.ts';

export type Status = 'queued' | 'running' | 'done' | 'failed' | 'stopped' | 'interrupted';
export type ReviewRow = {
  id: string; repo: string; pr: number; status: Status; options: ReviewOptions;
  created: number; started: number | null; finished: number | null; error: string | null;
  confirmed: number | null; dropped: number | null; reportPath: string | null;
  chatSession: string | null; notified: boolean; headOid: string | null;
  postedUrl: string | null; postedAt: number | null;
};
export type Envelope = { reviewId: string; seq: number; ts: number; event: ReviewEvent | { type: 'status'; review: ReviewRow } };

const running = new Map<string, AbortController>();
const queue: string[] = [];
const listeners = new Set<(e: Envelope) => void>();
const seqs = new Map<string, number>();

export const subscribe = (fn: (e: Envelope) => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

const toRow = (r: any): ReviewRow => ({
  id: r.id, repo: r.repo, pr: r.pr, status: r.status, options: JSON.parse(r.options),
  created: r.created, started: r.started, finished: r.finished, error: r.error,
  confirmed: r.confirmed, dropped: r.dropped, reportPath: r.report_path,
  chatSession: r.chat_session ?? null, notified: !!r.notified, headOid: r.head_oid ?? null,
  postedUrl: r.posted_url ?? null, postedAt: r.posted_at ?? null,
});

export const getReview = (id: string): ReviewRow | null => {
  const r = db.prepare('SELECT * FROM reviews WHERE id = ?').get(id);
  return r ? toRow(r) : null;
};
export const getReport = (id: string): unknown => {
  const r = db.prepare('SELECT report FROM reviews WHERE id = ?').get(id) as { report: string | null } | undefined;
  return r?.report ? JSON.parse(r.report) : null;
};
export function listReviews(f: { repo?: string; pr?: number; limit?: number } = {}): ReviewRow[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (f.repo) where.push('repo = ?'), args.push(f.repo);
  if (f.pr) where.push('pr = ?'), args.push(f.pr);
  const sql = `SELECT * FROM reviews ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created DESC LIMIT ?`;
  return db.prepare(sql).all(...args, Math.min(200, f.limit ?? 50)).map(toRow);
}
export function eventsSince(id: string, after = 0): Envelope[] {
  return (db.prepare('SELECT seq, ts, data FROM events WHERE review_id = ? AND seq > ? ORDER BY seq').all(id, after) as any[]).map((e) => ({
    reviewId: id, seq: e.seq, ts: e.ts, event: JSON.parse(e.data),
  }));
}

function publish(reviewId: string, event: Envelope['event']) {
  const seq = (seqs.get(reviewId) ?? (db.prepare('SELECT MAX(seq) AS m FROM events WHERE review_id = ?').get(reviewId) as any)?.m ?? 0) + 1;
  seqs.set(reviewId, seq);
  const ts = Date.now();
  db.prepare('INSERT INTO events (review_id, seq, ts, data) VALUES (?, ?, ?, ?)').run(reviewId, seq, ts, JSON.stringify(event));
  for (const l of listeners) {
    try {
      l({ reviewId, seq, ts, event });
    } catch {}
  }
}
const publishStatus = (id: string) => {
  const review = getReview(id);
  if (review) publish(id, { type: 'status', review });
};

// ---- models -----------------------------------------------------------------
export const pinnedModels = (): string[] => getSetting('pinnedModels', DEFAULT_PINNED);
export function setPinnedModels(models: string[]): string[] {
  const clean = [...new Set(models.map((m) => String(m).trim()).filter((m) => /^[\w.-]+\/[\w.\-[\]]+(#[\w-]+)?$/.test(m)))];
  if (!clean.length) throw new Error('Pin at least one model.');
  setSetting('pinnedModels', clean);
  return clean;
}

// ---- reviews -----------------------------------------------------------------
export function startReview(repo: string, pr: number, options: ReviewOptions = {}): ReviewRow {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Repo must look like owner/name.');
  if (!Number.isInteger(pr) || pr <= 0) throw new Error('PR must be a positive number.');
  const pinned = pinnedModels();
  const normalized: ReviewOptions = { ...options };
  if (!normalized.models?.length) {
    normalized.models = [pinned.includes(MODELS.reviewer) ? MODELS.reviewer : pinned[0]];
  }
  if (!normalized.verifierModel || (normalized.verifierModel === MODELS.verifier && !pinned.includes(MODELS.verifier))) {
    normalized.verifierModel = pinned.includes(MODELS.verifier) ? MODELS.verifier : pinned[pinned.length - 1];
  }
  for (const m of [...(normalized.models ?? []), ...(normalized.verifierModel ? [normalized.verifierModel] : [])]) {
    if (!pinned.includes(m)) throw new Error(`Model ${m} is not pinned. Pinned: ${pinned.join(', ')}.`);
  }
  planReviewers(normalized); // throws on bad focuses
  const id = 'rv_' + randomUUID().replace(/-/g, '').slice(0, 12);
  db.prepare('INSERT INTO reviews (id, repo, pr, status, options, created) VALUES (?, ?, ?, ?, ?, ?)').run(id, repo, pr, 'queued', JSON.stringify(normalized), Date.now());
  queue.push(id);
  publishStatus(id);
  pump();
  return getReview(id)!;
}

export function stopReview(id: string): ReviewRow | null {
  const q = queue.indexOf(id);
  if (q >= 0) {
    queue.splice(q, 1);
    db.prepare("UPDATE reviews SET status = 'stopped', finished = ? WHERE id = ?").run(Date.now(), id);
    publishStatus(id);
  } else running.get(id)?.abort();
  return getReview(id);
}

function pump() {
  while (running.size < MAX_PARALLEL_REVIEWS && queue.length) void run(queue.shift()!);
}

async function run(id: string) {
  const row = getReview(id)!;
  const ctrl = new AbortController();
  running.set(id, ctrl);
  db.prepare("UPDATE reviews SET status = 'running', started = ? WHERE id = ?").run(Date.now(), id);
  publishStatus(id);
  const emit = (e: ReviewEvent) => {
    if (e.type === 'session') db.prepare('INSERT OR IGNORE INTO sessions (session_id, review_id) VALUES (?, ?)').run(e.sessionID, id);
    if (e.type === 'head') db.prepare('UPDATE reviews SET head_oid = ? WHERE id = ?').run(e.oid, id);
    if (e.type === 'worktree') db.prepare('INSERT OR IGNORE INTO worktrees (dir, review_id, repo) VALUES (?, ?, ?)').run(e.dir, id, row.repo);
    publish(id, e);
  };
  try {
    const { report, path } = await reviewPR(row.repo, row.pr, row.options, emit, ctrl.signal);
    db.prepare("UPDATE reviews SET status = 'done', finished = ?, confirmed = ?, dropped = ?, report = ?, report_path = ? WHERE id = ?")
      .run(Date.now(), report.confirmed.length, report.dropped.length, JSON.stringify(report), path, id);
  } catch (err: any) {
    const stopped = err instanceof StopError || ctrl.signal.aborted;
    db.prepare('UPDATE reviews SET status = ?, finished = ?, error = ? WHERE id = ?').run(stopped ? 'stopped' : 'failed', Date.now(), stopped ? null : String(err?.message ?? err), id);
  } finally {
    // reviewPR already deleted its sessions and worktree; record that.
    db.prepare('UPDATE sessions SET deleted = 1 WHERE review_id = ?').run(id);
    db.prepare('UPDATE worktrees SET removed = 1 WHERE review_id = ?').run(id);
    running.delete(id);
    publishStatus(id);
    pump();
  }
}

// After a crash: mark unfinished reviews, delete their sessions and worktrees.
export async function recover(): Promise<number> {
  const stale = db.prepare("SELECT id FROM reviews WHERE status IN ('queued', 'running')").all() as { id: string }[];
  for (const { id } of stale) {
    db.prepare("UPDATE reviews SET status = 'interrupted', finished = ? WHERE id = ?").run(Date.now(), id);
  }
  const sessions = db.prepare('SELECT session_id FROM sessions WHERE deleted = 0').all() as { session_id: string }[];
  await Promise.all(sessions.map((s) => deleteSession(s.session_id)));
  db.prepare('UPDATE sessions SET deleted = 1 WHERE deleted = 0').run();
  for (const w of db.prepare('SELECT dir, repo FROM worktrees WHERE removed = 0').all() as { dir: string; repo: string }[]) {
    await removeWorktree(w.repo, w.dir);
  }
  db.prepare('UPDATE worktrees SET removed = 1 WHERE removed = 0').run();
  return stale.length;
}

// Stop everything and wait (up to 20 s) until every review has cleaned up.
export const isRunning = (id: string) => running.has(id);

export async function stopEverything(): Promise<void> {
  for (const id of [...queue]) stopReview(id);
  for (const c of running.values()) c.abort();
  const until = Date.now() + 20_000;
  while (running.size && Date.now() < until) await new Promise((r) => setTimeout(r, 200));
}
// A compact picture of a review so far, built from its event log.
export function progress(id: string) {
  const review = getReview(id);
  if (!review) return null;
  const stages: Record<string, string> = { read: 'waiting', review: 'waiting', verify: 'waiting', report: 'waiting' };
  const agents = new Map<string, { title: string; model: string; role: string; state: string; toolCalls: number; lastStep: string }>();
  const candidates: { id: number; title: string; at: string; status: string; reason?: string; lenses: string[] }[] = [];
  const precheckDropped: { title: string; reason: string }[] = [];
  let plan: unknown = null;
  let error: string | null = null;
  for (const { event: e } of eventsSince(id, 0)) {
    if (e.type === 'plan') plan = e;
    else if (e.type === 'stage') stages[e.stage] = e.state === 'run' ? 'running' : 'done';
    else if (e.type === 'agent') {
      const a = agents.get(e.id) ?? { title: e.title, model: e.model, role: e.role, state: '', toolCalls: 0, lastStep: '' };
      a.state = e.state === 'start' ? 'running' : e.state === 'done' ? 'done' : 'failed: ' + (e.note ?? '');
      agents.set(e.id, a);
    } else if (e.type === 'step') {
      const a = agents.get(e.agent);
      if (a) {
        a.toolCalls++;
        a.lastStep = `${e.tool} ${e.detail}`.trim();
      }
    } else if (e.type === 'candidate') {
      const c = e.candidate;
      candidates.push({ id: c.id, title: c.title, at: `${c.file}:${c.line}`, status: 'waiting for verifier', lenses: c.lenses });
    } else if (e.type === 'verdict') {
      const c = candidates.find((x) => x.id === e.id);
      if (c) Object.assign(c, { status: e.status, reason: e.reason });
    } else if (e.type === 'precheck-drop') precheckDropped.push({ title: e.finding.title, reason: e.reason });
    else if (e.type === 'error') error = e.message;
  }
  // A stopped or failed review leaves agents and stages mid-flight; say so.
  if (!['queued', 'running'].includes(review.status)) {
    for (const a of agents.values()) if (a.state === 'running') a.state = review.status;
    for (const k of Object.keys(stages)) if (stages[k] === 'running') stages[k] = review.status;
  }
  const elapsed = Math.round(((review.finished ?? Date.now()) - (review.started ?? review.created)) / 1000);
  return { review, elapsedSeconds: elapsed, stages, plan, agents: Object.fromEntries(agents), candidates, precheckDropped, error };
}

// The chat session that asked for a review, so it can be told when the review ends.
export function watchReview(id: string, sessionID: string): ReviewRow | null {
  if (!/^ses_\w+$/.test(sessionID)) throw new Error('Bad session id.');
  db.prepare('UPDATE reviews SET chat_session = ? WHERE id = ?').run(sessionID, id);
  return getReview(id);
}
// Phase 4: what would be posted (for the preview), and posting it. Only the app's Post button calls these.
async function postInputs(id: string, ids?: number[]) {
  const { planPost } = await import('./post.ts');
  const { diffPR, viewPR } = await import('./gh.ts');
  const report = getReport(id) as Report | null;
  if (!report) throw new Error('This review has no report yet.');
  if (!report.confirmed.length) throw new Error('There are no confirmed bugs to post.');
  const [pr, diff] = await Promise.all([viewPR(report.repo, report.pr.number), diffPR(report.repo, report.pr.number)]);
  return { report, plan: planPost(report, ids?.length ? ids : undefined, diff, pr.headRefOid) };
}
export async function previewPost(id: string, ids?: number[]) {
  return (await postInputs(id, ids)).plan;
}
const posting = new Set<string>();
export async function postReview(id: string, ids: number[] | undefined, again: boolean): Promise<{ url: string; inline: number; review: ReviewRow }> {
  const row = getReview(id);
  if (!row) throw new Error('No such review');
  if (row.postedUrl && !again) throw new Error(`Already posted: ${row.postedUrl}`);
  if (posting.has(id)) throw new Error('Already posting this review.');
  posting.add(id);
  try {
    const { postPlan } = await import('./post.ts');
    const { report, plan } = await postInputs(id, ids);
    const out = await postPlan(plan, report);
    db.prepare('UPDATE reviews SET posted_url = ?, posted_at = ? WHERE id = ?').run(out.url, Date.now(), id);
    publishStatus(id);
    return { ...out, review: getReview(id)! };
  } finally {
    posting.delete(id);
  }
}
export function markNotified(id: string): void {
  db.prepare('UPDATE reviews SET notified = 1 WHERE id = ?').run(id);
}
export const pendingNotices = (): ReviewRow[] =>
  (db.prepare("SELECT * FROM reviews WHERE chat_session IS NOT NULL AND notified = 0 AND status NOT IN ('queued', 'running')").all() as any[]).map(toRow);
