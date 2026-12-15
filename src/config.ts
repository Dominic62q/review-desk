import { homedir } from 'node:os';
import { join } from 'node:path';

// Everything the engine keeps lives here, never inside your own working copies.
export const HOME = join(homedir(), '.review-desk');
export const REPOS_DIR = join(HOME, 'repos'); // one bare mirror per repo
export const WORK_DIR = join(HOME, 'work'); // throwaway worktrees, one per review
export const REPORTS_DIR = join(HOME, 'reports');

// DeepSeek only (OpenCode Go). The verifier runs on max effort.
export const MODELS = {
  coordinator: 'opencode-go/deepseek-v4.1-flash#high',
  reviewer: 'opencode-go/deepseek-v4.1-flash#high',
  verifier: 'opencode-go/deepseek-v4.1-flash#max',
};

// The OpenCode agent the reviewers run as. `reader` can only read, grep, glob and list:
// no edits, no shell, no web, no .env files, nothing outside the worktree.
export const AGENT = 'reader';

// Models you can pick until you pin others in settings.
export const DEFAULT_PINNED = [MODELS.reviewer, MODELS.verifier];

// When fewer reviewers than focuses are asked for, these go first.
export const FOCUS_PRIORITY = ['callers', 'edge', 'money', 'data', 'security'];
export const MAX_REVIEWERS = 8;
export const MAX_PARALLEL_REVIEWS = 2;
export const PORT = 4317;

export const AGENT_TIMEOUT_MS = 25 * 60 * 1000;
export const DIFF_LIMIT = 80_000; // characters of diff put in the prompt; agents read files for the rest
export const BODY_LIMIT = 4_000;
export const VERIFY_BATCH = 8;

export type Lens = { key: string; title: string; focus: string };

export const LENSES: Lens[] = [
  {
    key: 'money',
    title: 'Money and calculations',
    focus: 'totals, rounding, currency and pesewa maths, quantities, discounts, tax, payment and refund state.',
  },
  {
    key: 'callers',
    title: 'Callers and ripple effects',
    focus: 'code elsewhere in the repo that uses the changed functions, components, props, store state or API fields, and now breaks or behaves differently.',
  },
  {
    key: 'edge',
    title: 'Edge cases',
    focus: 'null, undefined, empty, zero and negative values, duplicates, unexpected API shapes, network failure and retries, offline, double clicks and race conditions.',
  },
  {
    key: 'data',
    title: 'Data and permissions',
    focus: 'who can see or change what, missing checks, wrong user, shop or tenant scoping, data loss, stale cached state, and migrations.',
  },
  {
    key: 'security',
    title: 'Security',
    focus: 'injection (HTML, SQL, shell), secrets in code, unsafe redirects or URLs, auth and token handling, and trusting client input.',
  },
];

// Files that never reach a model: removed from the worktree and from the diff.
export const SECRET_FILE = /(^|\/)(\.env(\..*)?|\.npmrc|\.netrc|id_(rsa|ed25519|ecdsa)|credentials\.json|service-account.*\.json)$|\.(pem|key|p12|pfx|jks|keystore)$/i;