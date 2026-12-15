// All calls go through the dev proxy (or, later, the app shell), which adds the service key.
export async function api<T = unknown>(path: string, opts: { method?: string; json?: unknown } = {}): Promise<T> {
  const hasBody = opts.json !== undefined;
  const r = await fetch('/api' + path, {
    method: opts.method ?? (hasBody ? 'POST' : 'GET'),
    headers: hasBody ? { 'content-type': 'application/json' } : undefined,
    body: hasBody ? JSON.stringify(opts.json) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data as any)?.error ?? `The review service answered ${r.status}`);
  return data as T;
}