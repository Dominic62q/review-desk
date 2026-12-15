// Fix branches: every change the chat makes happens on a new branch in its own folder
// under ~/.review-desk/fixes, never in the user's open working copy.
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { HOME } from './config.ts';
import { run } from './exec.ts';

export const FIXES_DIR = join(HOME, 'fixes');

const cleanName = (s: string) =>
  String(s).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').replace(/\.{2,}/g, '.').slice(0, 40);

export type Fix = { dir: string; branch: string; repo: string; base: string };

export async function startFix(repoDir: string, name: string, base?: string): Promise<Fix> {
  const repo = realpathSync(resolve(String(repoDir).replace(/^~(?=\/|$)/, homedir())));
  const top = (await run('git', ['-C', repo, 'rev-parse', '--show-toplevel'])).trim();
  const short = cleanName(name);
  if (!short) throw new Error('Give the fix a short name, e.g. "null-stock".');
  const branch = `fix/${short}`;
  const exists = await run('git', ['-C', top, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`]).then(() => true, () => false);
  if (exists) throw new Error(`Branch ${branch} already exists. Pick another name.`);
  const from = base ? String(base) : 'HEAD';
  if (!/^[\w./-]+$/.test(from) || from.startsWith('-')) throw new Error('Bad base branch.');
  await run('git', ['-C', top, 'rev-parse', '--verify', '--quiet', `${from}^{commit}`]).catch(() => {
    throw new Error(`No branch or commit called ${from}.`);
  });
  const dir = join(FIXES_DIR, `${cleanName(basename(top))}--${short}`);
  if (existsSync(dir)) throw new Error(`${dir} already exists.`);
  // Adds a branch and a worktree entry to the repo's .git; files in the open working copy are not touched.
  await run('git', ['-C', top, 'worktree', 'add', '--quiet', '-b', branch, dir, from]);
  return { dir, branch, repo: top, base: from };
}

export async function listFixes(): Promise<Fix[]> {
  if (!existsSync(FIXES_DIR)) return [];
  const out: Fix[] = [];
  for (const name of readdirSync(FIXES_DIR)) {
    const dir = join(FIXES_DIR, name);
    try {
      const branch = (await run('git', ['-C', dir, 'branch', '--show-current'])).trim();
      const common = (await run('git', ['-C', dir, 'rev-parse', '--path-format=absolute', '--git-common-dir'])).trim();
      out.push({ dir, branch, repo: common.replace(/\/\.git\/?$/, ''), base: '' });
    } catch {}
  }
  return out;
}