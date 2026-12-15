import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { AGENT, AGENT_TIMEOUT_MS } from './config.ts';
import { run } from './exec.ts';

export type AgentEvent =
  | { kind: 'start'; sessionID: string }
  | { kind: 'tool'; tool: string; detail: string }
  | { kind: 'text'; text: string }
  | { kind: 'tokens'; input: number; output: number };

export type AgentResult = { sessionID: string; text: string; tools: number; tokens: number };

// Every session this process starts, so a crash or Ctrl-C still deletes them.
const live = new Set<string>();
const children = new Set<ReturnType<typeof spawn>>();

function describe(tool: string, input: Record<string, unknown>, cwd: string): string {
  const rel = (p: unknown) => String(p ?? '').replace(cwd + '/', '');
  if (tool === 'read') return rel(input.filePath ?? input.path);
  if (tool === 'grep') return `"${String(input.pattern ?? '')}"${input.path ? ' in ' + rel(input.path) : ''}`;
  if (tool === 'glob') return String(input.pattern ?? '');
  if (tool === 'list') return rel(input.path) || '.';
  return '';
}

export function runAgent(o: {
  cwd: string;
  model: string;
  title: string;
  prompt: string;
  session?: string;
  onEvent?: (e: AgentEvent) => void;
  signal?: AbortSignal;
}): Promise<AgentResult> {
  if (o.signal?.aborted) return Promise.reject(Object.assign(new Error('stopped'), { stopped: true }));
  // We choose the session id ourselves, so it is known (and can be deleted) even if the
  // agent is stopped before it says anything.
  const fresh = !o.session;
  const sessionID = o.session ?? 'ses_' + randomBytes(13).toString('hex');
  const args = ['run', '--format', 'json', '--archived', '--agent', AGENT, '--title', o.title, '-m', o.model, '--session', sessionID, o.prompt];
  live.add(sessionID);
  if (fresh) o.onEvent?.({ kind: 'start', sessionID });

  return new Promise((resolve, reject) => {
    const child = spawn('opencode', args, { cwd: o.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    children.add(child);
    let buf = '';
    let stderr = '';
    let tools = 0;
    let tokens = 0;
    let lastMsg = '';
    const texts = new Map<string, string[]>();

    const timer = setTimeout(() => child.kill('SIGTERM'), AGENT_TIMEOUT_MS);
    const onAbort = () => child.kill('SIGTERM');
    o.signal?.addEventListener('abort', onAbort, { once: true });

    const handle = (line: string) => {
      if (!line.trim()) return;
      let ev: any;
      try {
        ev = JSON.parse(line);
      } catch {
        return;
      }
      const part = ev.part ?? {};
      if (ev.type === 'tool_use') {
        tools++;
        o.onEvent?.({ kind: 'tool', tool: part.tool, detail: describe(part.tool, part.state?.input ?? {}, o.cwd) });
      } else if (ev.type === 'text' && part.text) {
        const list = texts.get(part.messageID) ?? [];
        list.push(part.text);
        texts.set(part.messageID, list);
        lastMsg = part.messageID;
        o.onEvent?.({ kind: 'text', text: part.text });
      } else if (ev.type === 'step_finish' && part.tokens) {
        const t = part.tokens;
        tokens += (t.input ?? 0) + (t.output ?? 0) + (t.reasoning ?? 0);
        o.onEvent?.({ kind: 'tokens', input: t.input ?? 0, output: (t.output ?? 0) + (t.reasoning ?? 0) });
      } else if (ev.type === 'error') {
        stderr += JSON.stringify(ev.error ?? ev) + '\n';
      }
    };

    child.stdout!.on('data', (d) => {
      buf += d;
      let i: number;
      while ((i = buf.indexOf('\n')) >= 0) {
        handle(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
    });
    child.stderr!.on('data', (d) => (stderr += d));
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', onAbort);
      children.delete(child);
      if (o.signal?.aborted) {
        reject(Object.assign(new Error('stopped'), { sessionID, stopped: true }));
        return;
      }
      handle(buf);
      const text = (texts.get(lastMsg) ?? []).join('\n').trim();
      if (code === 0 && text) resolve({ sessionID, text, tools, tokens });
      else reject(Object.assign(new Error(`agent "${o.title}" ${signal ? 'was stopped (' + signal + ')' : 'failed'}: ${stderr.trim().slice(-500) || 'no answer'}`), { sessionID }));
    });
  });
}

export async function deleteSession(id: string): Promise<void> {
  if (!id) return;
  await run('opencode', ['session', 'delete', id]).catch(() => {});
  live.delete(id);
}

export async function stopAll(): Promise<void> {
  for (const c of children) c.kill('SIGTERM');
  await Promise.all([...live].map(deleteSession));
}

// Find the JSON object in a model's answer: fenced blocks first (last one wins), then bare objects.
export function findJson<T>(text: string, valid: (v: any) => v is T): T | null {
  const candidates = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]).reverse();
  const end = text.lastIndexOf('}');
  for (let i = text.indexOf('{'); i >= 0 && i < end; i = text.indexOf('{', i + 1)) candidates.push(text.slice(i, end + 1));
  for (const c of candidates) {
    try {
      const v = JSON.parse(c.trim());
      if (valid(v)) return v;
    } catch {}
  }
  return null;
}

// Ask, and if the answer has no valid JSON, ask the same session once more for just the JSON.
export async function askJson<T>(o: Parameters<typeof runAgent>[0], valid: (v: any) => v is T): Promise<{ value: T; result: AgentResult }> {
  let result = await runAgent(o);
  let value = findJson<T>(result.text, valid);
  if (!value) {
    if (o.signal?.aborted) throw Object.assign(new Error('stopped'), { sessionID: result.sessionID, stopped: true });
    o.onEvent?.({ kind: 'tool', tool: 'retry', detail: 'asking again for the JSON answer' });
    const again = await runAgent({ ...o, session: result.sessionID, prompt: 'Reply again with ONLY the JSON object in the exact format asked for, inside one ```json block. No other text.' });
    result = { ...again, tools: result.tools + again.tools, tokens: result.tokens + again.tokens };
    value = findJson<T>(again.text, valid);
    if (!value) throw Object.assign(new Error(`agent "${o.title}" did not return valid JSON`), { sessionID: result.sessionID });
  }
  return { value, result };
}
