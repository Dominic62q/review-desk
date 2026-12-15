// Calls to the app's private OpenCode server, through the dev proxy (which adds the password
// and only lets through the calls the chat needs).
export async function oc<T = any>(path: string, opts: { method?: string; json?: unknown } = {}): Promise<T> {
  const hasBody = opts.json !== undefined;
  const r = await fetch('/oc' + path, {
    method: opts.method ?? (hasBody ? 'POST' : 'GET'),
    headers: hasBody ? { 'content-type': 'application/json' } : undefined,
    body: hasBody ? JSON.stringify(opts.json) : undefined,
  });
  const text = await r.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {}
  if (!r.ok) throw new Error(data?.message ?? data?.error ?? `The chat server answered ${r.status}`);
  return data as T;
}

export type ModelRef = { id: string; providerID: string; variant?: string };
// { providerID: 'opencode-go', id: 'deepseek-v4.1-flash', variant: 'high' } <-> 'opencode-go/deepseek-v4.1-flash#high'
export const modelKey = (m?: ModelRef | null) => (m ? `${m.providerID}/${m.id}${m.variant ? '#' + m.variant : ''}` : '');
export function parseModel(key: string): ModelRef {
  const [full, variant] = key.split('#');
  const i = full.indexOf('/');
  return { providerID: full.slice(0, i), id: full.slice(i + 1), ...(variant ? { variant } : {}) };
}