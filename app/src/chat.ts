import { reactive } from 'vue';
import { oc, modelKey, parseModel } from './oc';
import { api } from './api';
import { approvalChoices, type Choice } from '../../src/approvals.ts';
import type { ReviewRow } from './types';

export type Tool = { id: string; name: string; input: any; status: 'input' | 'run' | 'ok' | 'err' | 'stop'; output: string; t0: number; t1?: number };
export type Part =
  | { k: string; kind: 'reasoning' | 'text'; text: string; done: boolean; t0: number; t1?: number }
  | { k: string; kind: 'tool'; tool: Tool };
export type Msg =
  | { id: string; role: 'user'; text: string; time: number; pending?: boolean }
  | { id: string; role: 'assistant'; parts: Part[]; time: number; t1?: number; model: string; tokens: number }
  | { id: string; role: 'note'; text: string; time: number; tone: '' | 'bad' | 'stop' };
export type Ask = { id: string; sessionID: string; action: string; resources: string[]; save: string[]; toolId?: string; choices: Choice[]; sending?: boolean };
export type Chat = {
  id: string; title: string; created: number; updated: number;
  busy: boolean; busySince: number; model: string; pr?: string;
  msgs: Msg[]; loaded: boolean; loading: boolean; asks: Ask[]; error: string;
};

export const DEFAULT_MODEL = 'opencode-go/deepseek-v4.1-flash#high';

function loadJson<T>(key: string, fallback: T): T {
  try { return JSON.parse(localStorage.getItem(key) ?? '') || fallback; } catch { return fallback; }
}
const savePrSessions = (m: Record<string, string>) => localStorage.setItem('rd.prSessions', JSON.stringify(m));
const savePrHistory = (m: Record<string, string[]>) => localStorage.setItem('rd.prHistory', JSON.stringify(m));

export const chat = reactive({
  list: [] as Chat[], // newest first
  current: '', // '' = a new chat that hasn't been sent yet
  prSessions: loadJson<Record<string, string>>('rd.prSessions', {}), // "owner/repo#1" -> active sessionId
  prHistory: loadJson<Record<string, string[]>>('rd.prHistory', {}), // "owner/repo#1" -> all sessionIds
  online: false,
  listLoading: true,
  draftModel: localStorage.getItem('rd.chatModel') ?? DEFAULT_MODEL,
  reviews: [] as ReviewRow[], // reviews started from chats
  home: '',
  sending: false,
  error: '',
});

export const byId = (id: string) => chat.list.find((c) => c.id === id);
export const prChats = (prKey: string): Chat[] => {
  const ids = new Set(chat.prHistory[prKey] ?? []);
  if (chat.prSessions[prKey]) ids.add(chat.prSessions[prKey]);
  return chat.list.filter((c) => c.pr === prKey || ids.has(c.id));
};
export const prChat = (prKey: string) => {
  const id = chat.prSessions[prKey];
  if (id) return byId(id);
  return undefined;
};
export function selectPrChat(prKey: string, id: string) {
  chat.prSessions[prKey] = id;
  savePrSessions(chat.prSessions);
  const c = byId(id);
  if (c && !c.loaded && !c.loading) void loadHistory(c);
}
export function ensurePrChat(prKey: string) {
  const c = prChat(prKey);
  if (c && !c.loaded && !c.loading) void loadHistory(c);
}
export function resetPrChat(prKey: string) {
  delete chat.prSessions[prKey];
  savePrSessions(chat.prSessions);
}
const isDesk = (s: any) => s?.agent === 'desk' && !s?.parentID;

function newChat(s: any): Chat {
  return {
    id: s.id ?? s.sessionID, title: s.title ?? '', created: s.time?.created ?? Date.now(), updated: s.time?.updated ?? Date.now(),
    busy: !!s.time?.busy && (s.time.busy > (s.time.idle ?? 0)), busySince: s.time?.busy ?? 0,
    model: modelKey(s.model) || '', pr: typeof s.metadata?.pr === 'string' ? s.metadata.pr : undefined,
    msgs: [], loaded: false, loading: false, asks: [], error: '',
  };
}
function sortList() {
  chat.list.sort((a, b) => b.updated - a.updated);
}

// ---------- history ----------
const textOf = (content: any[] | undefined) => (content ?? []).map((c) => c?.text ?? '').join('\n');
const toolStatus = (s: string | undefined, busy: boolean): Tool['status'] =>
  s === 'completed' ? 'ok' : s === 'error' || s === 'failed' ? 'err' : busy ? 'run' : 'stop';

function fromHistory(m: any, busy: boolean): Msg | null {
  const time = m.time?.created ?? 0;
  if (m.type === 'user') return { id: m.id, role: 'user', text: m.text ?? '', time };
  if (m.type === 'synthetic') return { id: m.id, role: 'note', text: m.payload?.description || m.payload?.text || 'Note', time, tone: '' };
  if (m.type === 'idle') {
    if (m.outcome === 'failed') return { id: m.id, role: 'note', text: m.error?.message ? `The reply failed: ${m.error.message}` : 'The reply failed.', time, tone: 'bad' };
    if (m.outcome === 'interrupted') return { id: m.id, role: 'note', text: 'Stopped', time, tone: 'stop' };
    return null;
  }
  if (m.type !== 'assistant') return null;
  let r = 0, t = 0;
  const parts: Part[] = [];
  for (const c of m.content ?? []) {
    if (c.type === 'reasoning') parts.push({ k: 'r' + r++, kind: 'reasoning', text: c.text ?? '', done: true, t0: c.time?.created ?? time, t1: c.time?.completed });
    else if (c.type === 'text') parts.push({ k: 't' + t++, kind: 'text', text: c.text ?? '', done: true, t0: time });
    else if (c.type === 'tool')
      parts.push({ k: c.id, kind: 'tool', tool: { id: c.id, name: c.name, input: c.state?.input ?? {}, status: toolStatus(c.state?.status, busy), output: textOf(c.state?.content) || c.state?.error?.message || '', t0: c.time?.created ?? time, t1: c.time?.completed } });
  }
  const tk = m.tokens ?? {};
  return { id: m.id, role: 'assistant', parts, time, t1: m.time?.completed, model: modelKey(m.model), tokens: (tk.input ?? 0) + (tk.output ?? 0) + (tk.reasoning ?? 0) + (tk.cache?.read ?? 0) };
}

function toAsk(d: any): Ask {
  const req = { action: d.action, resources: d.resources ?? [], save: d.save ?? [] };
  return { id: d.id, sessionID: d.sessionID, ...req, toolId: d.source?.id, choices: approvalChoices(req) };
}

// Newest first, 200 at a time (the server's limit), up to 600.
async function recent(id: string): Promise<any[]> {
  const out: any[] = [];
  let cursor = '';
  for (let page = 0; page < 3; page++) {
    const r = await oc<{ data: any[]; cursor?: { next?: string } }>(`/api/session/${id}/message?limit=200${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
    out.push(...r.data);
    if (r.data.length < 200 || !r.cursor?.next) break;
    cursor = r.cursor.next;
  }
  return out;
}

export async function loadHistory(c: Chat) {
  if (c.loading) return;
  c.loading = true;
  c.error = '';
  const since = Date.now();
  buffering.set(c.id, []);
  try {
    const [msgs, asks] = await Promise.all([recent(c.id), oc<{ data: any[] }>('/api/permission/request').catch(() => ({ data: [] }))]);
    c.msgs = msgs.slice().reverse().map((m) => fromHistory(m, c.busy)).filter((m): m is Msg => !!m);
    c.asks = (asks.data ?? []).filter((a) => a.sessionID === c.id).map(toAsk);
    if (!c.model) c.model = [...c.msgs].reverse().find((m) => m.role === 'assistant')?.['model' as never] || '';
    c.loaded = true;
    // Events that arrived while loading: replay the ones that came after the snapshot was asked for.
    for (const e of buffering.get(c.id) ?? []) if ((e.created ?? Infinity) >= since) apply(e);
  } catch (e: any) {
    c.error = e.message;
  } finally {
    buffering.delete(c.id);
    c.loading = false;
  }
}

export async function loadChats() {
  chat.listLoading = true;
  try {
    const [list, loc] = await Promise.all([oc<{ data: any[] }>('/api/session?limit=200&order=desc'), chat.home ? null : oc('/api/location').catch(() => null)]);
    if (loc) chat.home = loc.directory ?? loc.data?.directory ?? loc.location?.directory ?? '';
    const keep = new Map(chat.list.map((c) => [c.id, c]));
    chat.list = list.data.filter(isDesk).map((s) => {
      const old = keep.get(s.id);
      if (!old) return newChat(s);
      const fresh = newChat(s);
      return Object.assign(old, { title: fresh.title, updated: fresh.updated, busy: old.busy || fresh.busy, model: fresh.model || old.model });
    });
    sortList();
    chat.online = true;
  } catch (e: any) {
    chat.online = false;
    chat.error = e.message;
  } finally {
    chat.listLoading = false;
  }
}

export async function loadChatReviews() {
  try {
    chat.reviews = (await api<ReviewRow[]>('/reviews')).filter((r) => r.chatSession);
  } catch {}
}
export function onReviewStatus(r: ReviewRow) {
  const i = chat.reviews.findIndex((x) => x.id === r.id);
  if (i >= 0) chat.reviews[i] = r;
  else if (r.chatSession) chat.reviews.unshift(r);
}

// ---------- live events ----------
const buffering = new Map<string, any[]>();
let queue: any[] = [];
let scheduled = false;
function flush() {
  scheduled = false;
  const q = queue;
  queue = [];
  for (const e of q) {
    try {
      apply(e);
    } catch (err) {
      console.warn('chat event', e?.type, err);
    }
  }
}
// At most one UI update per frame, however fast the model streams.
function push(e: any) {
  queue.push(e);
  if (scheduled) return;
  scheduled = true;
  if (document.hidden) setTimeout(flush, 250);
  else requestAnimationFrame(flush);
}

function assistant(c: Chat, id: string, time: number) {
  let m = c.msgs.find((x) => x.id === id);
  if (!m) {
    m = { id, role: 'assistant', parts: [], time, model: c.model, tokens: 0 };
    c.msgs.push(m);
  }
  return m as Extract<Msg, { role: 'assistant' }>;
}
function textPart(m: Extract<Msg, { role: 'assistant' }>, kind: 'reasoning' | 'text', ordinal: number, t: number) {
  const k = (kind === 'reasoning' ? 'r' : 't') + (ordinal ?? 0);
  let p = m.parts.find((x) => x.k === k);
  if (!p) m.parts.push((p = { k, kind, text: '', done: false, t0: t }));
  return p as Extract<Part, { kind: 'reasoning' | 'text' }>;
}
function toolPart(m: Extract<Msg, { role: 'assistant' }>, id: string, name: string, t: number) {
  let p = m.parts.find((x) => x.kind === 'tool' && x.k === id) as Extract<Part, { kind: 'tool' }> | undefined;
  if (!p) m.parts.push((p = { k: id, kind: 'tool', tool: { id, name, input: {}, status: 'input', output: '', t0: t } }));
  if (name) p.tool.name = name;
  return p.tool;
}
const titleTimers = new Map<string, number>();
async function refreshChat(id: string) {
  try {
    const s = (await oc(`/api/session/${id}`)).data;
    const c = byId(id);
    if (c && s) Object.assign(c, { title: s.title ?? c.title, updated: s.time?.updated ?? c.updated, model: modelKey(s.model) || c.model });
  } catch {}
}

function apply(e: any) {
  const d = e.data ?? {};
  const t: number = e.created ?? Date.now();
  if (e.type === 'session.created') {
    if (isDesk(d) && !byId(d.sessionID)) {
      chat.list.unshift(newChat({ ...d, id: d.sessionID, time: { created: t, updated: t } }));
    }
    return;
  }
  if (e.type === 'session.deleted') {
    chat.list = chat.list.filter((c) => c.id !== d.sessionID);
    if (chat.current === d.sessionID) chat.current = '';
    return;
  }
  const c = d.sessionID ? byId(d.sessionID) : undefined;
  if (!c) return;
  if (typeof d.title === 'string' && d.title) c.title = d.title;
  if (e.type === 'permission.asked') {
    if (!c.asks.some((a) => a.id === d.id)) c.asks.push(toAsk(d));
    return;
  }
  if (e.type === 'permission.replied') {
    c.asks = c.asks.filter((a) => a.id !== (d.requestID ?? d.id));
    return;
  }
  if (e.type === 'session.execution.started') {
    c.busy = true;
    c.busySince = t;
    c.updated = t;
    sortList();
    return;
  }
  if (/^session\.execution\.(succeeded|failed|interrupted)$/.test(e.type)) {
    c.busy = false;
    c.updated = t;
    c.asks = [];
    for (const m of c.msgs) if (m.role === 'assistant') for (const p of m.parts) if (p.kind === 'tool' && (p.tool.status === 'run' || p.tool.status === 'input')) Object.assign(p.tool, { status: 'stop', t1: t });
    if (c.loaded && e.type === 'session.execution.failed') c.msgs.push({ id: e.id, role: 'note', text: d.error?.message ? `The reply failed: ${d.error.message}` : 'The reply failed.', time: t, tone: 'bad' });
    if (c.loaded && e.type === 'session.execution.interrupted') c.msgs.push({ id: e.id, role: 'note', text: 'Stopped', time: t, tone: 'stop' });
    // The title is written by OpenCode after the first reply.
    clearTimeout(titleTimers.get(c.id));
    titleTimers.set(c.id, window.setTimeout(() => void refreshChat(c.id), 1200));
    return;
  }
  if (!c.loaded) {
    buffering.get(c.id)?.push(e);
    return;
  }
  switch (e.type) {
    case 'session.inbox.enqueued': {
      const it = d.item ?? {};
      if (it.type === 'user') {
        const text = it.payload?.text ?? '';
        const mine = c.msgs.find((m) => m.role === 'user' && m.pending && m.text === text);
        if (mine) Object.assign(mine, { id: d.inboxID, pending: false });
        else if (!c.msgs.some((m) => m.id === d.inboxID)) c.msgs.push({ id: d.inboxID, role: 'user', text, time: t });
      } else if (it.type === 'synthetic' && !c.msgs.some((m) => m.id === d.inboxID)) {
        c.msgs.push({ id: d.inboxID, role: 'note', text: it.payload?.description || it.payload?.text || 'Note', time: t, tone: '' });
      }
      return;
    }
    case 'session.step.started': {
      const m = assistant(c, d.assistantMessageID, d.started ?? t);
      if (d.model) m.model = c.model = modelKey(d.model);
      return;
    }
    case 'session.step.ended': {
      const m = assistant(c, d.assistantMessageID, t);
      const tk = d.tokens ?? {};
      m.tokens += (tk.input ?? 0) + (tk.output ?? 0) + (tk.reasoning ?? 0) + (tk.cache?.read ?? 0);
      m.t1 = t;
      return;
    }
    case 'session.reasoning.started':
    case 'session.text.started':
      textPart(assistant(c, d.assistantMessageID, t), e.type.includes('reasoning') ? 'reasoning' : 'text', d.ordinal, t);
      return;
    case 'session.reasoning.delta':
    case 'session.text.delta': {
      const p = textPart(assistant(c, d.assistantMessageID, t), e.type.includes('reasoning') ? 'reasoning' : 'text', d.ordinal, t);
      if (!p.done) p.text += d.delta ?? '';
      return;
    }
    case 'session.reasoning.ended':
    case 'session.text.ended': {
      const p = textPart(assistant(c, d.assistantMessageID, t), e.type.includes('reasoning') ? 'reasoning' : 'text', d.ordinal, t);
      Object.assign(p, { text: d.text ?? p.text, done: true, t1: t });
      return;
    }
    case 'session.tool.input.started':
      toolPart(assistant(c, d.assistantMessageID, t), d.id, d.name, t);
      return;
    case 'session.tool.called':
      Object.assign(toolPart(assistant(c, d.assistantMessageID, t), d.id, '', t), { input: d.input ?? {}, status: 'run' });
      return;
    case 'session.tool.success':
    case 'session.tool.failed': {
      const tool = toolPart(assistant(c, d.assistantMessageID, t), d.id, '', t);
      const ok = e.type === 'session.tool.success';
      Object.assign(tool, { status: ok ? 'ok' : 'err', t1: t, output: textOf(d.content) || d.error?.message || '' });
      if (ok && /start_review$/.test(tool.name)) setTimeout(() => void loadChatReviews(), 1500);
      return;
    }
  }
}

export function followChat() {
  const es = new EventSource('/oc/api/event');
  es.onmessage = (m) => {
    try {
      push(JSON.parse(m.data));
    } catch {}
  };
  es.onopen = () => {
    const wasOff = !chat.online;
    chat.online = true;
    // Catch up on anything missed while disconnected.
    if (wasOff) {
      void loadChats();
      const c = byId(chat.current);
      if (c?.loaded) {
        c.loaded = false;
        void loadHistory(c);
      }
    }
  };
  es.onerror = () => (chat.online = false);
}

// ---------- actions ----------
export function openChat(id: string) {
  chat.current = id;
  const c = byId(id);
  if (c && !c.loaded) void loadHistory(c);
}
export const startNewChat = () => (chat.current = '');

export type SendOpts = { prKey?: string; sessionId?: string };

// Returns false if nothing was sent, so the caller can give the text back.
export async function send(text: string, opts?: SendOpts): Promise<boolean> {
  text = text.trim();
  if (!text || chat.sending) return false;
  chat.sending = true;
  chat.error = '';
  let created = '';
  let pending: Msg | null = null;
  let c: Chat | undefined;
  const prKey = opts?.prKey;
  try {
    if (!chat.home) await loadChats();
    if (!chat.home) throw new Error('the chat server has not said where your home folder is yet');
    const targetId = opts?.sessionId ?? (prKey ? chat.prSessions[prKey] : chat.current);
    c = targetId ? byId(targetId) : undefined;
    if (!c) {
      const s = (
        await oc('/api/session', {
          json: {
            agent: 'desk',
            location: { directory: `${chat.home}/.review-desk` },
            metadata: prKey ? { reviewDesk: true, pr: prKey } : { reviewDesk: true },
            model: parseModel(chat.draftModel),
          },
        })
      ).data;
      created = s.id;
      c = byId(s.id);
      if (!c) {
        chat.list.unshift(newChat(s));
        c = chat.list[0];
      }
      Object.assign(c, { loaded: true, model: chat.draftModel, pr: prKey || c.pr });
      if (prKey) {
        chat.prSessions[prKey] = c.id;
        savePrSessions(chat.prSessions);
        const hist = chat.prHistory[prKey] ?? [];
        if (!hist.includes(c.id)) {
          chat.prHistory[prKey] = [c.id, ...hist];
          savePrHistory(chat.prHistory);
        }
      } else {
        chat.current = c.id;
      }
    }
    pending = { id: 'pending_' + Date.now(), role: 'user', text, time: Date.now(), pending: true };
    c.msgs.push(pending);
    c.updated = Date.now();
    sortList();
    await oc(`/api/session/${c.id}/prompt`, { json: { text } });
    return true;
  } catch (e: any) {
    chat.error = `Could not send: ${e.message}`;
    if (c && pending) c.msgs = c.msgs.filter((m) => m !== pending);
    // Don't leave an empty chat behind.
    if (created) {
      await oc(`/api/session/${created}`, { method: 'DELETE' }).catch(() => {});
      chat.list = chat.list.filter((x) => x.id !== created);
      if (prKey && chat.prSessions[prKey] === created) {
        delete chat.prSessions[prKey];
        savePrSessions(chat.prSessions);
      } else if (chat.current === created) {
        chat.current = '';
      }
    }
    return false;
  } finally {
    chat.sending = false;
  }
}

export async function stop(id: string) {
  try {
    await oc(`/api/session/${id}/interrupt`, { method: 'POST' });
  } catch (e: any) {
    chat.error = `Could not stop: ${e.message}`;
  }
}

export async function reply(a: Ask, decision: Choice) {
  a.sending = true;
  try {
    await oc(`/api/session/${a.sessionID}/permission/${a.id}/reply`, { json: { decision } });
    const c = byId(a.sessionID);
    if (c) c.asks = c.asks.filter((x) => x.id !== a.id);
  } catch (e: any) {
    a.sending = false;
    chat.error = `Could not answer: ${e.message}`;
  }
}

export async function setModel(key: string, sessionId?: string) {
  localStorage.setItem('rd.chatModel', key);
  chat.draftModel = key;
  const c = byId(sessionId ?? chat.current);
  if (!c) return;
  const before = c.model;
  c.model = key;
  try {
    await oc(`/api/session/${c.id}/model`, { json: { model: parseModel(key) } });
  } catch (e: any) {
    c.model = before;
    chat.error = `Could not switch model: ${e.message}`;
  }
}

export async function deleteChat(id: string) {
  try {
    await oc(`/api/session/${id}`, { method: 'DELETE' });
    chat.list = chat.list.filter((c) => c.id !== id);
    if (chat.current === id) chat.current = '';
    for (const [k, v] of Object.entries(chat.prHistory)) {
      if (v.includes(id)) {
        chat.prHistory[k] = v.filter((x) => x !== id);
        if (!chat.prHistory[k].length) delete chat.prHistory[k];
        savePrHistory(chat.prHistory);
      }
    }
    for (const [k, v] of Object.entries(chat.prSessions)) {
      if (v === id) {
        const next = prChats(k)[0];
        if (next) chat.prSessions[k] = next.id;
        else delete chat.prSessions[k];
        savePrSessions(chat.prSessions);
      }
    }
  } catch (e: any) {
    chat.error = `Could not delete: ${e.message}`;
  }
}