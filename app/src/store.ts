import { computed, reactive } from 'vue';
import { api } from './api';
import type { Lens, PRSummary, ReviewRow } from './types';

export type View = '' | 'need' | 'running' | 'done';

export const state = reactive({
  me: '',
  online: true,
  repos: [] as string[],
  reposLoading: true,
  repo: localStorage.getItem('rd.repo') ?? '',
  prState: 'open' as 'open' | 'all',
  prs: [] as PRSummary[],
  prsLoading: false,
  prsError: '',
  reviews: [] as ReviewRow[], // all reviews for the current repo, newest first
  selected: 0,
  view: '' as View,
  query: '',
  pinned: [] as string[],
  defaults: { reviewer: '', verifier: '' },
  allModels: [] as string[],
  focuses: [] as Lens[],
  openCounts: {} as Record<string, number>,
  recent: JSON.parse(localStorage.getItem('rd.recent') ?? '[]') as string[],
  screen: (localStorage.getItem('rd.screen') === 'chat' ? 'chat' : 'prs') as 'prs' | 'chat',
  agentOpen: false,
});

// The review that best describes a PR: one in progress, else the newest finished one, else the newest.
export function bestReview(list: ReviewRow[]): ReviewRow | undefined {
  return list.find((r) => r.status === 'running' || r.status === 'queued') ?? list.find((r) => r.status === 'done') ?? list[0];
}
export const latestByPR = computed(() => {
  const all = new Map<number, ReviewRow[]>();
  for (const r of state.reviews) all.set(r.pr, [...(all.get(r.pr) ?? []), r]);
  return new Map([...all].map(([n, list]) => [n, bestReview(list)!]));
});
export const reviewsFor = (n: number) => state.reviews.filter((r) => r.pr === n);

const isMine = (p: PRSummary) => p.author.login.toLowerCase() === state.me.toLowerCase();
// A finished review whose PR has had new commits pushed since.
export function isOutdated(p: PRSummary, r = latestByPR.value.get(p.number)) {
  return !!r && r.status === 'done' && !!r.headOid && !!p.headRefOid && p.state === 'OPEN' && r.headOid !== p.headRefOid;
}
export function prBucket(p: PRSummary): View {
  const r = latestByPR.value.get(p.number);
  if (isOutdated(p, r)) return isMine(p) ? 'done' : 'need';
  if (r && (r.status === 'running' || r.status === 'queued')) return 'running';
  if (r && r.status === 'done') return 'done';
  return p.state === 'OPEN' && !isMine(p) ? 'need' : '';
}
export const counts = computed(() => {
  const c = { need: 0, running: 0, done: 0 };
  for (const p of state.prs) {
    const b = prBucket(p);
    if (b) c[b]++;
  }
  return c;
});
export const visiblePRs = computed(() => {
  const q = state.query.trim().toLowerCase();
  return state.prs.filter((p) => {
    if (state.view && prBucket(p) !== state.view) return false;
    if (!q) return true;
    return `#${p.number} ${p.title} ${p.headRefName} ${p.author.login}`.toLowerCase().includes(q);
  });
});

export async function loadBasics() {
  const [me, models, focuses] = await Promise.allSettled([
    api<{ login: string }>('/me'),
    api<{ all: string[]; pinned: string[]; defaults?: { reviewer: string; verifier: string } }>('/models'),
    api<Lens[]>('/focuses'),
  ]);
  if (me.status === 'fulfilled') state.me = me.value.login;
  if (models.status === 'fulfilled') Object.assign(state, { allModels: models.value.all, pinned: models.value.pinned, defaults: models.value.defaults ?? state.defaults });
  if (focuses.status === 'fulfilled') state.focuses = focuses.value;
  state.online = [me, models, focuses].some((x) => x.status === 'fulfilled');
  // Start on the saved project, or the one reviewed most recently, without waiting for the
  // full project list (gh is slow to list every organisation).
  if (!state.repo) state.repo = (await api<ReviewRow[]>('/reviews').catch(() => []))[0]?.repo ?? '';
  const repos = loadRepos();
  if (state.repo) void selectRepo(state.repo);
  await repos;
}

let reposToken = 0;
export async function loadRepos(fresh = false) {
  const t = ++reposToken;
  state.reposLoading = true;
  try {
    const list = await api<string[]>(fresh ? '/repos?fresh=1' : '/repos');
    if (t !== reposToken) return;
    state.repos = list;
    if (state.repos.length && (!state.repo || !state.repos.includes(state.repo))) {
      await selectRepo(state.recent.find((r) => state.repos.includes(r)) ?? state.repos[0]);
    }
    void loadOpenCounts();
  } catch {
    // Keep existing repos on transient failure.
  } finally {
    if (t === reposToken) state.reposLoading = false;
  }
}

let prsToken = 0;
export async function selectRepo(repo: string) {
  state.repo = repo;
  localStorage.setItem('rd.repo', repo);
  state.recent = [repo, ...state.recent.filter((r) => r !== repo)].slice(0, 8);
  localStorage.setItem('rd.recent', JSON.stringify(state.recent));
  state.view = '';
  state.agentOpen = false;
  await loadPRs();
}

let lastLoad = 0;
export async function loadPRs() {
  const t = ++prsToken;
  const repo = state.repo;
  if (!repo) return;
  lastLoad = Date.now();
  state.prsLoading = true;
  state.prsError = '';
  try {
    const [prs, reviews] = await Promise.all([
      api<PRSummary[]>(`/prs?repo=${encodeURIComponent(repo)}&state=${state.prState}`),
      api<ReviewRow[]>(`/reviews?repo=${encodeURIComponent(repo)}`),
    ]);
    if (t !== prsToken) return;
    if (state.prState === 'open') state.openCounts[repo] = prs.length;
    // Nothing open, but there are past reviews: show all PRs so they can be read.
    if (!prs.length && reviews.length && state.prState === 'open') {
      state.prState = 'all';
      state.reviews = reviews;
      return loadPRs();
    }
    state.prs = prs.sort((a, b) => b.number - a.number);
    state.reviews = reviews;
    if (!state.prs.some((p) => p.number === state.selected)) state.selected = state.prs[0]?.number ?? 0;
  } catch (e: any) {
    if (t === prsToken) state.prsError = e.message;
  } finally {
    if (t === prsToken) state.prsLoading = false;
  }
}

// Open PR counts for the sidebar, a few repos at a time.
async function loadOpenCounts() {
  const order = [...state.recent.filter((r) => state.repos.includes(r)), ...state.repos.filter((r) => !state.recent.includes(r))];
  const queue = order.filter((r) => state.openCounts[r] == null).slice(0, 40);
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let r = queue.shift(); r; r = queue.shift()) {
        try {
          state.openCounts[r] = (await api<PRSummary[]>(`/prs?repo=${encodeURIComponent(r)}&state=open`)).length;
        } catch {}
      }
    }),
  );
}

export function upsertReview(r: ReviewRow) {
  if (r.repo !== state.repo) return;
  const i = state.reviews.findIndex((x) => x.id === r.id);
  if (i >= 0) state.reviews[i] = r;
  else state.reviews.unshift(r);
}

// Status changes for every review, so list chips update live.
export const statusListeners = new Set<(r: ReviewRow) => void>();
export function followStatuses() {
  const es = new EventSource('/api/events');
  es.addEventListener('status', (m) => {
    const r: ReviewRow = JSON.parse((m as MessageEvent).data).event.review;
    upsertReview(r);
    for (const f of statusListeners) f(r);
  });
  es.onopen = () => (state.online = true);
  es.onerror = () => (state.online = false);
}

export async function setPinned(models: string[]) {
  const { pinned } = await api<{ pinned: string[] }>('/models/pinned', { method: 'PUT', json: { pinned: models } });
  state.pinned = pinned;
}
// Reload the PR list when you come back to the window (at most every 30 s), or on demand.
// Only lists are fetched: nothing is reviewed in the background.
export function refreshOnFocus() {
  const maybe = () => {
    if (document.visibilityState === 'visible' && state.repo && !state.prsLoading && Date.now() - lastLoad > 30_000) void loadPRs();
  };
  window.addEventListener('focus', maybe);
  document.addEventListener('visibilitychange', maybe);
}

export function setScreen(s: 'prs' | 'chat') {
  state.screen = s;
  localStorage.setItem('rd.screen', s);
}
export function setAgentOpen(v: boolean) {
  state.agentOpen = v;
}
// Jump from the chat to a PR in the PR desk.
export async function openInDesk(repo: string, pr: number) {
  setScreen('prs');
  state.prState = 'all';
  if (state.repo !== repo) await selectRepo(repo);
  else await loadPRs();
  state.selected = pr;
}
