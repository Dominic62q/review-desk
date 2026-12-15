import { run } from './exec.ts';

export type PRFile = { path: string; additions: number; deletions: number };
export type PR = {
  number: number;
  title: string;
  body: string;
  url: string;
  state: string;
  author: { login: string };
  headRefName: string;
  baseRefName: string;
  headRefOid: string;
  isCrossRepository: boolean;
  headRepositoryOwner?: { login: string };
  additions: number;
  deletions: number;
  changedFiles: number;
  files: PRFile[];
};
export type PRSummary = Omit<PR, 'body' | 'files' | 'url' | 'headRefOid'> & { reviewRequests: { login?: string; name?: string }[] };

async function ghJson<T>(args: string[]): Promise<T> {
  return JSON.parse(await run('gh', args)) as T;
}

const VIEW_FIELDS =
  'number,title,body,url,state,author,headRefName,baseRefName,headRefOid,isCrossRepository,headRepositoryOwner,additions,deletions,changedFiles,files';
const LIST_FIELDS =
  'number,title,state,author,headRefName,baseRefName,headRefOid,isCrossRepository,headRepositoryOwner,additions,deletions,changedFiles,reviewRequests';

export const me = async (): Promise<string> => (await run('gh', ['api', 'user', '-q', '.login'])).trim();

export const viewPR = (repo: string, n: number) => ghJson<PR>(['pr', 'view', String(n), '-R', repo, '--json', VIEW_FIELDS]);

export const listPRs = (repo: string, state: 'open' | 'all' = 'open') =>
  ghJson<PRSummary[]>(['pr', 'list', '-R', repo, '--state', state, '--limit', '50', '--json', LIST_FIELDS]);

export const diffPR = (repo: string, n: number) => run('gh', ['pr', 'diff', String(n), '-R', repo]);

// Repos you own plus repos in your organisations.
// Every repo the user can reach: their own, their organisations', and ones they collaborate on.
// Most recently pushed first.
export async function listRepos(): Promise<string[]> {
  const out = await run('gh', ['api', '--paginate', 'user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member', '-q', '.[] | select(.archived | not) | .full_name']);
  return [...new Set(out.split('\n').map((x) => x.trim()).filter(Boolean))];
}