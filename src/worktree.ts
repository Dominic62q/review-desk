import { existsSync } from 'node:fs';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { REPOS_DIR, SECRET_FILE, WORK_DIR } from './config.ts';
import { run } from './exec.ts';

const slug = (repo: string) => repo.replace('/', '__');

// A bare mirror per repo, separate from any copy you work in. Fetching refs/pull/N/head
// works for PRs from forks too, because GitHub keeps that ref on the base repo.
async function mirror(repo: string): Promise<string> {
  const dir = join(REPOS_DIR, `${slug(repo)}.git`);
  if (!existsSync(dir)) {
    await mkdir(REPOS_DIR, { recursive: true });
    await run('gh', ['repo', 'clone', repo, dir, '--', '--bare', '--filter=blob:none', '--quiet']);
  }
  return dir;
}

export type Checkout = { dir: string; removedSecrets: string[]; cleanup: () => Promise<void> };

export async function checkoutPR(repo: string, n: number, baseRef: string, headOid: string, onDir?: (dir: string) => void): Promise<Checkout> {
  const git = await mirror(repo);
  await run('git', ['-C', git, 'fetch', '--quiet', '--force', 'origin', `+refs/pull/${n}/head:refs/review/pr-${n}`, `+refs/heads/${baseRef}:refs/review/base-${n}`]);
  const got = (await run('git', ['-C', git, 'rev-parse', `refs/review/pr-${n}`])).trim();
  if (headOid && got !== headOid) throw new Error(`PR #${n} moved while fetching (expected ${headOid.slice(0, 7)}, got ${got.slice(0, 7)}). Try again.`);

  await mkdir(WORK_DIR, { recursive: true });
  const dir = join(WORK_DIR, `${slug(repo)}-pr${n}-${Date.now()}`);
  onDir?.(dir);
  await run('git', ['-C', git, 'worktree', 'add', '--detach', '--quiet', dir, got]);

  // Secrets never reach a model: delete them from this throwaway copy.
  const removedSecrets: string[] = [];
  for (const rel of await readdir(dir, { recursive: true })) {
    const p = String(rel);
    if (p.startsWith('.git')) continue;
    if (SECRET_FILE.test(p)) {
      await rm(join(dir, p), { force: true, recursive: true });
      removedSecrets.push(p);
    }
  }

  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    await run('git', ['-C', git, 'worktree', 'remove', '--force', dir]).catch(() => rm(dir, { recursive: true, force: true }));
    await run('git', ['-C', git, 'worktree', 'prune']).catch(() => {});
  };
  return { dir, removedSecrets, cleanup };
}

// Drop diff sections for secret files, then cap the size.
export function cleanDiff(diff: string, limit: number): { text: string; truncated: boolean } {
  const parts = diff.split(/^(?=diff --git )/m).filter((part) => {
    const m = part.match(/^diff --git a\/(\S+) b\/(\S+)/);
    return !m || !(SECRET_FILE.test(m[1]) || SECRET_FILE.test(m[2]));
  });
  const text = parts.join('');
  return text.length > limit ? { text: text.slice(0, limit) + '\n… (diff truncated, read the files for the rest)', truncated: true } : { text, truncated: false };
}
// Remove a worktree left behind by a crash.
export async function removeWorktree(repo: string, dir: string): Promise<void> {
  const git = join(REPOS_DIR, `${slug(repo)}.git`);
  if (existsSync(git)) {
    await run('git', ['-C', git, 'worktree', 'remove', '--force', dir]).catch(() => {});
    await run('git', ['-C', git, 'worktree', 'prune']).catch(() => {});
  }
  await rm(dir, { recursive: true, force: true });
}
