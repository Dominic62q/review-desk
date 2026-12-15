// Which buttons an approval card may show. "Always" is offered only when it is narrow
// and the action is safe to repeat without asking.
export type PermissionRequest = { action: string; resources: string[]; save?: string[] };
export type Choice = 'once' | 'always' | 'reject';

// Shell commands that must be asked about every single time.
const ALWAYS_ASK_SHELL = [
  /^git\s+push\b/, /^git\s+(reset|clean|rebase|checkout\s+--|restore|branch\s+-[dDmM]|tag\s+-d|worktree\s+remove|stash\s+(drop|clear))\b/,
  /^gh\s+(pr|issue|release|repo|api|workflow|secret)\b/, /^(rm|rmdir|mv|trash|sudo|chmod|chown|dd|kill|pkill|launchctl)\b/,
  /^(curl|wget|ssh|scp|rsync|nc|open)\b/, /^(npm|pnpm|yarn|bun)\s+(publish|deploy)\b/, /\bdeploy\b/, /[|>]\s*(sh|bash|zsh)\b/,
];
const ALWAYS_ASK_ACTIONS = new Set(['external_directory', 'webfetch', 'review-desk_pin_models']);

// "*" (everything) is too broad for any action; for shell, so is a bare program ("git *").
function tooBroad(action: string, p: string): boolean {
  if (/^[*/]*$/.test(p.trim())) return true;
  if (action === 'shell') return p.replace(/\s*\*$/, '').trim().split(/\s+/).filter(Boolean).length < 2;
  return false;
}

export function approvalChoices(r: PermissionRequest): Choice[] {
  const save = r.save ?? [];
  let always = save.length > 0 && !ALWAYS_ASK_ACTIONS.has(r.action) && !save.some((p) => tooBroad(r.action, p));
  if (r.action === 'shell' && r.resources.some((c) => ALWAYS_ASK_SHELL.some((re) => re.test(c.trim())))) always = false;
  return always ? ['once', 'always', 'reject'] : ['once', 'reject'];
}