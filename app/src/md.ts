import { marked } from 'marked';
import DOMPurify from 'dompurify';

// Model text can quote PR content, so it is sanitised: no images (tracking pixels), styles or forms,
// and links open outside the app.
DOMPurify.addHook('afterSanitizeAttributes', (n) => {
  if (n.tagName === 'A') {
    n.setAttribute('target', '_blank');
    n.setAttribute('rel', 'noopener noreferrer');
  }
});
const cache = new Map<string, string>();
export function md(src: string): string {
  const hit = cache.get(src);
  if (hit != null) return hit;
  const html = DOMPurify.sanitize(marked.parse(src, { async: false, gfm: true }) as string, {
    FORBID_TAGS: ['img', 'style', 'form', 'input', 'button', 'iframe', 'video', 'audio', 'svg'],
    FORBID_ATTR: ['style', 'class', 'id'],
  });
  if (cache.size > 400) cache.clear();
  cache.set(src, html);
  return html;
}
// Rough plain text for the run card's answer preview.
export const plain = (s: string) =>
  s.replace(/```[\s\S]*?```/g, ' ').replace(/^\s*(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '').replace(/\*\*|__|`|\|/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();