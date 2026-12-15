import { readFile } from 'node:fs/promises';
import { stopAll } from './agents.ts';
import { listPRs, listRepos, me } from './gh.ts';
import { reviewPR, type ReviewEvent, type ReviewOptions } from './review.ts';

const [cmd, ...rest] = process.argv.slice(2);
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const t0 = Date.now();
const clock = () => dim(`${String(Math.floor((Date.now() - t0) / 60000)).padStart(2, '0')}:${String(Math.floor(((Date.now() - t0) / 1000) % 60)).padStart(2, '0')}`);

function usage(): never {
  console.log(`review-desk (phase 1)

  node src/cli.ts repos                      repos you can review
  node src/cli.ts prs <owner/repo> [--all]   open PRs (mine and from others)
  node src/cli.ts review <owner/repo> <pr>   run a full review and print the report
      --reviewers N   --focus callers,edge,money,data,security   --custom "text"
      --models a,b    --verifier model
  node src/cli.ts serve                      run the review service for the app and the chat
  node src/cli.ts desk                       run the chat server + bridge (starts the review service too)
  node src/cli.ts app                        run the Mac app's page on http://127.0.0.1:5174 (starts everything else)`);
  process.exit(1);
}

function print(e: ReviewEvent) {
  const short = (id: string) => id.replace(/^lens:/, '').padEnd(12);
  switch (e.type) {
    case 'stage':
      if (e.state === 'run') console.error(`${clock()} ── ${{ read: 'Reading the branch', review: 'Reviewers', verify: 'Verifying', report: 'Writing the report' }[e.stage]}`);
      break;
    case 'plan':
      console.error(`${clock()} plan: ${e.reviewers.map((r) => r.title + ' (' + r.model.split('/').pop() + ')').join(', ')}; verifier ${e.verifierModel.split('/').pop()}`);
      break;
    case 'agent':
      console.error(`${clock()} ${short(e.id)} ${e.state === 'start' ? 'started' : e.state === 'done' ? 'done' : 'FAILED ' + (e.note ?? '')}`);
      break;
    case 'step':
      console.error(`${clock()} ${dim(short(e.agent) + ' ' + e.tool + ' ' + e.detail)}`);
      break;
    case 'candidate':
      console.error(`${clock()} candidate #${e.candidate.id}  ${e.candidate.title}  ${dim(e.candidate.file + ':' + e.candidate.line)}`);
      break;
    case 'precheck-drop':
      console.error(`${clock()} ${dim('dropped before verify: ' + e.finding.title + ' — ' + e.reason)}`);
      break;
    case 'verdict':
      console.error(`${clock()} #${e.id} ${e.status.toUpperCase()}  ${dim(e.reason)}`);
      break;
    case 'error':
      console.error(`${clock()} ERROR ${e.message}`);
      break;
  }
}

let stopping = false;
if (cmd !== 'serve' && cmd !== 'desk' && cmd !== 'app') process.on('SIGINT', async () => {
  if (stopping) process.exit(130);
  stopping = true;
  console.error('\nStopping: deleting agent sessions…');
  await stopAll();
  // reviewPR's finally removes the worktree once its agents exit
  setTimeout(() => process.exit(130), 4000);
});

if (cmd === 'repos') {
  for (const r of await listRepos()) console.log(r);
} else if (cmd === 'prs') {
  const repo = rest[0] ?? usage();
  const [prs, login] = await Promise.all([listPRs(repo, rest.includes('--all') ? 'all' : 'open'), me()]);
  if (!prs.length) console.log('No pull requests.');
  for (const p of prs) {
    const who = p.author.login.toLowerCase() === login.toLowerCase() ? 'mine' : `from ${p.author.login}`;
    const asked = p.reviewRequests?.some((r) => r.login?.toLowerCase() === login.toLowerCase()) ? '  review requested' : '';
    console.log(`#${String(p.number).padEnd(5)} ${p.state.padEnd(7)} ${p.title}\n       ${dim(`${p.headRefName} → ${p.baseRefName} · +${p.additions} −${p.deletions} · ${p.changedFiles} files · ${who}${p.isCrossRepository ? ' · fork' : ''}${asked}`)}`);
  }
} else if (cmd === 'review') {
  const repo = rest[0] ?? usage();
  const n = Number(rest[1]);
  if (!Number.isInteger(n) || n <= 0) usage();
  const flag = (name: string) => {
    const i = rest.indexOf('--' + name);
    return i >= 0 ? rest[i + 1] : undefined;
  };
  const list = (v?: string) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined);
  const options: ReviewOptions = {
    reviewers: flag('reviewers') ? Number(flag('reviewers')) : undefined,
    focuses: list(flag('focus')),
    customFocus: flag('custom'),
    models: list(flag('models')),
    verifierModel: flag('verifier'),
  };
  const { path } = await reviewPR(repo, n, options, print);
  console.log('\n' + (await readFile(path, 'utf8')));
  console.log(dim(`Saved: ${path}`));
} else if (cmd === 'desk') {
  const { startDesk } = await import('./desk.ts');
  const ctrl = new AbortController();
  const { base, password } = await startDesk(ctrl.signal);
  console.error(`Chat server on ${base} (user opencode, password in ~/.review-desk/opencode-password). Ctrl+C to stop.`);
  void password;
  const quit = () => {
    ctrl.abort();
    setTimeout(() => process.exit(0), 1500);
  };
  process.once('SIGINT', quit);
  process.once('SIGTERM', quit);
} else if (cmd === 'app') {
  // The Mac app's backend: the page plus a guarded way through to the services.
  const { startGateway, APP_PORT } = await import('./gateway.ts');
  try {
    await startGateway();
    console.error(`Review Desk on http://127.0.0.1:${APP_PORT}`);
  } catch (e: any) {
    if (e?.code === 'EADDRINUSE') process.exit(0); // already running
    throw e;
  }
} else if (cmd === 'serve') {
  const { serve } = await import('./server.ts');
  await serve();
} else usage();