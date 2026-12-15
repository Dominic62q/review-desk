// Auto sizing: how much work a PR is, and how to split it between reviewers.
// Work is not just changed lines: a file whose changes are used by many other files takes longer to review,
// because the reviewer follows those trails. Files that use each other's changes stay with one reviewer.
import { run } from './exec.ts';

export type FileWork = { path: string; lines: number; reach: string[] }; // reach: unchanged files that use names this file changes
export type Use = { name: string; file: string; hits: string[] }; // hits: "path:line"
export type Work = { files: FileWork[]; links: [string, string][]; uses: Use[] };

export const USE_WEIGHT = 12; // one file that uses the change counts like 12 changed lines
export const BASE_SEC = 70; // fixed cost of any reviewer (reading the prompt, first look); fitted on two real PRs
export const TARGET_SEC = 150; // aim for each reviewer to finish in about this long
export const MAX_AUTO = 6;
export const DEFAULT_SEC_PER_UNIT = 0.3; // Muse Ember on a real PR (149 s for 267 units, 360 s for 985); real runs refine it (learnRate)
const GENERIC = 40; // a name used in more files than this is too common to mean anything

export const fileWeight = (f: FileWork) => f.lines + USE_WEIGHT * f.reach.length;

// Names this PR adds or changes (functions, classes, constants, methods).
const NAME = /(?:function\*?|class|const|let|var|def|interface|type|enum)\s+([A-Za-z_$][\w$]{3,})|^\s*(?:async\s+)?([A-Za-z_$][\w$]{3,})\s*\([^)]*\)\s*\{|^\s*([A-Za-z_$][\w$]{3,})\s*:\s*(?:async\s+)?(?:function|\()/;
const COMMON = new Set(['data', 'props', 'emit', 'value', 'item', 'items', 'result', 'error', 'state', 'this', 'self', 'name', 'type', 'list', 'index', 'options', 'params', 'response', 'default', 'mounted', 'created', 'computed', 'methods', 'watch', 'setup', 'render', 'constructor', 'return', 'async', 'await', 'export', 'import', 'const', 'function', 'true', 'false', 'null', 'undefined']);
export function changedNames(diff: string, max = 16): { name: string; file: string }[] {
  const out: { name: string; file: string }[] = [];
  let file = '';
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) file = line.slice(4).replace(/^b\//, '');
    else if ((line.startsWith('+') || line.startsWith('-')) && !line.startsWith('---')) {
      const m = line.slice(1).match(NAME);
      const name = m?.[1] ?? m?.[2] ?? m?.[3];
      if (name && !COMMON.has(name) && !/^(if|for|while|switch|catch)$/.test(name) && !out.some((x) => x.name === name)) out.push({ name, file });
      if (out.length >= max) break;
    }
  }
  return out;
}

// Greps the checkout (or a commit, with rev) for every changed name. No model involved.
export async function scanWork(dir: string, diff: string, files: { path: string; additions: number; deletions: number }[], rev?: string): Promise<Work> {
  const changed = new Set(files.map((f) => f.path));
  const names = changedNames(diff, 40);
  const uses = await Promise.all(
    names.map(async ({ name, file }): Promise<Use> => {
      const out = await run('git', ['grep', '-n', '-w', '-F', '-I', name, ...(rev ? [rev] : []), '--'], { cwd: dir }).catch(() => '');
      const hits = out
        .split('\n')
        .filter(Boolean)
        .map((l) => (rev && l.startsWith(rev + ':') ? l.slice(rev.length + 1) : l).split(':').slice(0, 2).join(':'));
      const where = new Set(hits.map((h) => h.split(':')[0]));
      return { name, file, hits: where.size > GENERIC ? [] : hits };
    }),
  );
  const reach = new Map<string, Set<string>>(files.map((f) => [f.path, new Set()]));
  const links: [string, string][] = [];
  for (const u of uses) {
    for (const h of u.hits) {
      const p = h.split(':')[0];
      if (p === u.file) continue;
      if (changed.has(p)) {
        if (changed.has(u.file) && !links.some(([a, b]) => (a === u.file && b === p) || (a === p && b === u.file))) links.push([u.file, p]);
      } else reach.get(u.file)?.add(p);
    }
  }
  return {
    files: files.map((f) => ({ path: f.path, lines: f.additions + f.deletions, reach: [...(reach.get(f.path) ?? [])].slice(0, 20) })),
    links,
    uses,
  };
}

// How many reviewers, and which files each one gets.
// Connected files stay together unless that group alone is much bigger than a fair share.
export function splitWork(work: Work, secPerUnit = DEFAULT_SEC_PER_UNIT): string[][] {
  const files = work.files.filter((f) => f.lines > 0 || f.reach.length);
  if (files.length <= 1) return [files.map((f) => f.path)];
  const w = new Map(files.map((f) => [f.path, fileWeight(f)]));
  const total = [...w.values()].reduce((a, b) => a + b, 0);
  const n = Math.max(1, Math.min(MAX_AUTO, files.length, Math.ceil((total * secPerUnit) / (TARGET_SEC - BASE_SEC))));
  if (n === 1) return [files.map((f) => f.path)];
  // Groups of connected files (union-find).
  const parent = new Map(files.map((f) => [f.path, f.path]));
  const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
  for (const [a, b] of work.links) if (parent.has(a) && parent.has(b)) parent.set(find(a), find(b));
  const groups = new Map<string, string[]>();
  for (const f of files) groups.set(find(f.path), [...(groups.get(find(f.path)) ?? []), f.path]);
  const share = total / n;
  const weightOf = (g: string[]) => g.reduce((s, p) => s + w.get(p)!, 0);
  const items: string[][] = [];
  for (const g of groups.values()) {
    if (weightOf(g) > share * 1.5 && g.length > 1) for (const p of g) items.push([p]);
    else items.push(g);
  }
  // Biggest first, each to the reviewer with the least work so far.
  items.sort((a, b) => weightOf(b) - weightOf(a));
  const bins: { files: string[]; w: number }[] = Array.from({ length: n }, () => ({ files: [], w: 0 }));
  for (const it of items) {
    const bin = bins.reduce((m, b) => (b.w < m.w ? b : m));
    bin.files.push(...it);
    bin.w += weightOf(it);
  }
  return bins.filter((b) => b.files.length).sort((a, b) => b.w - a.w).map((b) => b.files);
}

// Learns seconds per unit of work from finished reviewers (moving average, so recent runs count most).
export function learnRate(current: number, samples: { sec: number; weight: number }[]): number {
  let rate = current;
  for (const s of samples) if (s.weight > 0 && s.sec > 0) rate = 0.7 * rate + 0.3 * Math.min(5, Math.max(0.05, (s.sec - BASE_SEC) / s.weight));
  return Math.round(rate * 1000) / 1000;
}

// Lines for the reviewer prompt: where else the repo uses the changed names.
export function usesText(work: Work, maxNames = 15): string {
  const changed = new Set(work.files.map((f) => f.path));
  return work.uses
    .map((u) => ({ u, hits: u.hits.filter((h) => !changed.has(h.split(':')[0])).slice(0, 6) }))
    .filter((x) => x.hits.length)
    .slice(0, maxNames)
    .map(({ u, hits }) => `- ${u.name} (from ${u.file}): ${hits.join(', ')}`)
    .join('\n');
}