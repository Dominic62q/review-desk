import { reactive } from 'vue';
import { api } from './api';
import type { Candidate, Envelope, Report, ReviewEvent, ReviewRow, StageKey, Status } from './types';

export type Step = { k: number | string; tool: string; detail: string; verb?: string; icon?: string; state?: 'run' | 'done' | 'warn' | 'err' };
export type Agent = {
  id: string; role: string; title: string; model: string;
  state: 'run' | 'done' | 'failed' | 'stopped'; note?: string;
  steps: Step[]; nSteps: number; t0: number; t1?: number;
};
export type Cand = Candidate & { status: 'waiting' | 'confirmed' | 'dropped' | 'unverified'; reason?: string; sameAs?: number };
export type Run = {
  id: string; status: Status; row?: ReviewRow;
  stages: Record<StageKey, '' | 'run' | 'done'>;
  plan?: { reviewers: { id: string; title: string; model: string }[]; verifierModel: string };
  agents: Agent[]; cands: Cand[]; prechecks: { title: string; reason: string }[];
  error?: string; tools: number; t0?: number; t1?: number;
  report: Report | null; markdown?: string;
  live: boolean; // false while replaying history, so old events don't animate
};

const FINAL: Status[] = ['done', 'failed', 'stopped', 'interrupted'];
export const isFinal = (s: Status) => FINAL.includes(s);
const KEEP_STEPS = 4;
const TYPES = ['status', 'plan', 'stage', 'agent', 'step', 'candidate', 'precheck-drop', 'verdict', 'done', 'error'];

function apply(run: Run, { seq, ts, event: e }: Envelope) {
  switch (e.type) {
    case 'status': {
      const r = e.review;
      run.row = r;
      run.status = r.status;
      run.t0 = r.started ?? r.created;
      if (isFinal(r.status)) {
        run.t1 = r.finished ?? ts;
        for (const a of run.agents) if (a.state === 'run') Object.assign(a, { state: 'stopped', t1: run.t1 });
        for (const k of Object.keys(run.stages) as StageKey[]) if (run.stages[k] === 'run') run.stages[k] = '';
        if (r.error) run.error = r.error;
      }
      break;
    }
    case 'plan':
      run.plan = { reviewers: e.reviewers, verifierModel: e.verifierModel };
      break;
    case 'stage':
      run.stages[e.stage] = e.state === 'run' ? 'run' : 'done';
      break;
    case 'agent': {
      let a = run.agents.find((x) => x.id === e.id);
      if (e.state === 'start') {
        if (!a) run.agents.push((a = { id: e.id, role: e.role, title: e.title, model: e.model, state: 'run', steps: [], nSteps: 0, t0: ts }));
        else if (a.state !== 'run') Object.assign(a, { state: 'run', t1: undefined });
      } else if (a) Object.assign(a, { state: e.state === 'done' ? 'done' : 'failed', note: e.note, t1: ts });
      break;
    }
    case 'step': {
      const a = run.agents.find((x) => x.id === e.agent);
      run.tools++;
      if (!a) break;
      a.nSteps++;
      a.steps.push({ k: seq, tool: e.tool, detail: e.detail });
      if (a.steps.length > KEEP_STEPS) a.steps.splice(0, a.steps.length - KEEP_STEPS);
      break;
    }
    case 'candidate':
      run.cands.push({ ...e.candidate, status: 'waiting' });
      break;
    case 'precheck-drop':
      run.prechecks.push({ title: e.finding.title, reason: e.reason });
      break;
    case 'verdict': {
      const c = run.cands.find((x) => x.id === e.id);
      if (c) Object.assign(c, { status: e.status, reason: e.reason, sameAs: e.sameAs });
      break;
    }
    case 'error':
      run.error = e.message;
      break;
  }
}

const runs = new Map<string, Run>();

export function openRun(id: string): Run {
  const have = runs.get(id);
  if (have) return have;
  const run = reactive<Run>({
    id, status: 'queued', stages: { read: '', review: '', verify: '', report: '' },
    agents: [], cands: [], prechecks: [], tools: 0, report: null, live: false,
  }) as Run;
  runs.set(id, run);
  const opened = Date.now();
  const es = new EventSource(`/api/reviews/${id}/events`);
  let queue: Envelope[] = [];
  let frame = 0;
  // Apply everything that arrived since the last frame in one go: one render per frame at most.
  const flush = () => {
    frame = 0;
    const batch = queue;
    queue = [];
    for (const env of batch) apply(run, env);
    if (!run.live && Date.now() - opened > 700 && !isFinal(run.status)) run.live = true;
    if (isFinal(run.status)) {
      es.close();
      if (run.status === 'done' && !run.report) void loadReport(run);
    }
  };
  const onMsg = (m: Event) => {
    queue.push(JSON.parse((m as MessageEvent).data));
    if (!frame) frame = requestAnimationFrame(flush);
  };
  for (const t of TYPES) es.addEventListener(t, onMsg);
  // A replay that ends while the review is still running: whatever arrives next is live.
  setTimeout(() => {
    if (!isFinal(run.status)) run.live = true;
  }, 900);
  return run;
}

async function loadReport(run: Run) {
  try {
    run.report = await api<Report>(`/reviews/${run.id}/report`);
  } catch (e: any) {
    run.error = `Could not load the report: ${e.message}`;
  }
}

export async function markdownFor(id: string): Promise<string> {
  const { markdown } = await api<{ markdown: string | null }>(`/reviews/${id}/markdown`);
  return markdown ?? '';
}
export type { ReviewEvent };