// Rules shared by the dev server (app/vite.config.ts) and the app gateway (src/gateway.ts).
// The page never sees the app's keys: the gateway adds them on the way through, after checking
// that the request really comes from the app's own page.

// What the page may ask the chat server for. Everything else (files, shells, MCP, credentials…) is refused.
export const CHAT_ALLOW: [string, RegExp][] = [
  ['GET', /^\/api\/event$/],
  ['GET', /^\/api\/location$/],
  ['GET', /^\/api\/session(\?.*)?$/],
  ['GET', /^\/api\/session\/active$/],
  ['POST', /^\/api\/session$/],
  ['GET', /^\/api\/session\/ses_\w+$/],
  ['DELETE', /^\/api\/session\/ses_\w+$/],
  ['GET', /^\/api\/session\/ses_\w+\/message(\?.*)?$/],
  ['POST', /^\/api\/session\/ses_\w+\/(prompt|interrupt|model)$/],
  ['POST', /^\/api\/session\/ses_\w+\/permission\/per_\w+\/reply$/],
  ['GET', /^\/api\/permission\/request$/],
];

// Returns an error message, or '' when the request may go through.
export function checkRequest(port: number, method: string, url: string, h: Record<string, string | string[] | undefined>): string {
  // Right host (stops DNS rebinding), and no other site's origin (stops CSRF).
  const host = String(h.host ?? '');
  const origin = h.origin as string | undefined;
  const site = h['sec-fetch-site'] as string | undefined;
  const okHost = host === `127.0.0.1:${port}` || host === `localhost:${port}`;
  const okOrigin = !origin || origin === `http://${host}`;
  const okSite = !site || site === 'same-origin' || site === 'none';
  if (!okHost || !okOrigin || !okSite) return 'Forbidden';
  if (url.startsWith('/oc/') && !CHAT_ALLOW.some(([m, re]) => m === method && re.test(url.slice(3)))) return 'Not allowed from the app';
  return '';
}