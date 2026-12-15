// Phase 4: post confirmed findings to the pull request as one GitHub review of type COMMENT.
// Never approves or requests changes. Only runs when the user presses Post in the app (no chat tool posts).
import { run } from './exec.ts';
import type { Checked, Report } from './review.ts';

export type InlineComment = { id: number; path: string; line: number; body: string };
export type PostPlan = {
  repo: string; pr: number; commit: string;
  body: string; inline: InlineComment[]; inBody: number[]; // ids that go in the summary (not on a changed line)
  note: string; // why some findings can't be inline, if any
};

// Lines on the new side of the diff that GitHub accepts comments on (added and context lines in a hunk).
export function commentableLines(diff: string): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  let file = '';
  let line = 0;
  let inHunk = false;
  for (const l of diff.split('\n')) {
    if (l.startsWith('diff --git ')) { inHunk = false; file = ''; continue; }
    if (l.startsWith('+++ ')) { file = l.slice(4).replace(/^b\//, ''); if (file === '/dev/null') file = ''; continue; }
    if (l.startsWith('--- ')) continue;
    const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (h) { line = Number(h[1]); inHunk = true; continue; }
    if (!inHunk || !file) continue;
    if (l.startsWith('-') || l.startsWith('\\')) continue;
    if (l.startsWith('+') || l.startsWith(' ') || l === '') {
      if (!out.has(file)) out.set(file, new Set());
      out.get(file)!.add(line++);
    }
  }
  return out;
}

// Finding text came from models that read untrusted PR content: no pings, no images, no raw HTML.
export function clean(s: string, max = 1500): string {
  return String(s ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/!\[/g, '[')
    .replace(/@(?=[\w-])/g, '@​')
    .replace(/\r/g, '')
    .trim()
    .slice(0, max);
}

const SEV: Record<string, string> = { high: 'High', medium: 'Medium', low: 'Low' };
const where = (c: Checked) => [`\`${c.file}:${c.line}\``, ...(c.also ?? []).map((a) => `\`${a.file}:${a.line}\``)].join(', ');

function findingBody(c: Checked, withPlace: boolean): string {
  return [
    `**${SEV[c.severity] ?? 'Low'}: ${clean(c.title, 200)}**${withPlace ? ` (${where(c)})` : ''}`,
    '',
    clean(c.what_goes_wrong),
    '',
    `**Fix:** ${clean(c.fix)}`,
    ...(!withPlace && c.also?.length ? ['', `Also at ${c.also.map((a) => `\`${a.file}:${a.line}\``).join(', ')}.`] : []),
  ].join('\n');
}

export function planPost(report: Report, ids: number[] | undefined, diff: string | null, currentHead: string): PostPlan {
  const pick = report.confirmed.filter((c) => !ids || ids.includes(c.id));
  const commit = report.pr.headRefOid;
  const moved = currentHead && currentHead !== commit;
  const lines = !moved && diff ? commentableLines(diff) : new Map<string, Set<number>>();
  const inline: InlineComment[] = [];
  const inBody: Checked[] = [];
  for (const c of pick) {
    if (lines.get(c.file)?.has(c.line)) inline.push({ id: c.id, path: c.file, line: c.line, body: findingBody(c, false) });
    else inBody.push(c);
  }
  const n = pick.length;
  const head = `Automated review of \`${commit.slice(0, 7)}\`: ${n} confirmed ${n === 1 ? 'bug' : 'bugs'}. Each one was re-checked against the code by a separate verifier before posting.`;
  const parts = [head];
  if (inline.length && inBody.length) parts.push('', `${inline.length} ${inline.length === 1 ? 'is' : 'are'} commented on the lines below. ${inBody.length === 1 ? 'This one is' : 'These are'} not on a changed line:`);
  if (inBody.length) parts.push('', ...inBody.map((c) => findingBody(c, true)).join('\n\n---\n\n').split('\n'));
  return {
    repo: report.repo, pr: report.pr.number, commit,
    body: parts.join('\n'), inline, inBody: inBody.map((c) => c.id),
    note: moved ? 'New commits were pushed after this review, so every finding goes in the summary instead of on a line.' : '',
  };
}

// Posts the review. If GitHub refuses a line comment, posts everything in the summary instead.
export async function postPlan(plan: PostPlan, report: Report): Promise<{ url: string; inline: number }> {
  const send = async (p: PostPlan) => {
    const payload = { commit_id: p.commit, event: 'COMMENT', body: p.body, comments: p.inline.map(({ path, line, body }) => ({ path, line, side: 'RIGHT', body })) };
    const out = await run('gh', ['api', '-X', 'POST', `repos/${p.repo}/pulls/${p.pr}/reviews`, '--input', '-'], { input: JSON.stringify(payload) });
    return JSON.parse(out) as { html_url: string };
  };
  try {
    const r = await send(plan);
    return { url: r.html_url, inline: plan.inline.length };
  } catch (e: any) {
    if (!plan.inline.length || !/422|Unprocessable|line/i.test(String(e?.message ?? e))) throw e;
    const flat = planPost(report, [...plan.inline.map((c) => c.id), ...plan.inBody], null, plan.commit);
    const r = await send(flat);
    return { url: r.html_url, inline: 0 };
  }
}