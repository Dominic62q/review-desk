import type { Tool } from './chat';
import { chat } from './chat';

// How a tool call reads in the chat: a verb, the thing it acts on, and an icon.
const MCP: Record<string, [string, string]> = {
  list_projects: ['Listing projects', 'search'],
  list_prs: ['Listing pull requests', 'search'],
  pr_details: ['Reading pull request', 'pr'],
  start_review: ['Starting a review of', 'eye'],
  review_status: ['Checking the review', 'eye'],
  stop_review: ['Stopping the review', 'stop'],
  get_report: ['Reading the report', 'file'],
  list_reviews: ['Listing reviews', 'search'],
  start_fix: ['Making a fix branch for', 'branch'],
  list_fixes: ['Listing fix branches', 'branch'],
  list_models: ['Listing models', 'search'],
  pin_models: ['Pinning models', 'pin'],
};
const home = (s: string) => (chat.home ? s.split(chat.home).join('~') : s);

export function describe(t: Tool): { verb: string; detail: string; icon: string } {
  const n = t.name.replace(/^review-desk_/, '');
  const i = t.input ?? {};
  const path = home(String(i.path ?? i.filePath ?? i.file ?? ''));
  if (MCP[n]) {
    const target = i.repo ? `${i.repo}${i.pr ? '#' + i.pr : ''}` : i.pr ? `#${i.pr}` : '';
    return { verb: MCP[n][0], detail: target, icon: MCP[n][1] };
  }
  switch (n) {
    case 'shell':
    case 'bash':
      return { verb: 'Running', detail: home(String(i.command ?? '')), icon: 'term' };
    case 'read':
      return { verb: 'Reading', detail: path, icon: 'file' };
    case 'grep':
      return { verb: 'Searching', detail: String(i.pattern ?? ''), icon: 'search' };
    case 'glob':
      return { verb: 'Finding files', detail: String(i.pattern ?? ''), icon: 'search' };
    case 'list':
      return { verb: 'Listing', detail: path, icon: 'file' };
    case 'edit':
    case 'write':
    case 'apply_patch':
    case 'patch':
      return { verb: 'Editing', detail: path, icon: 'edit' };
    case 'webfetch':
      return { verb: 'Fetching', detail: String(i.url ?? ''), icon: 'ext' };
    case 'todowrite':
    case 'todo':
      return { verb: 'Updating the plan', detail: '', icon: 'file' };
    default:
      return { verb: n.replace(/_/g, ' '), detail: '', icon: 'term' };
  }
}

export const ACTION_TITLE: Record<string, string> = {
  shell: 'Run a command',
  edit: 'Change files',
  write: 'Write a file',
  external_directory: 'Work outside its folder',
  webfetch: 'Fetch a web page',
  'review-desk_pin_models': 'Change your pinned models',
  'review-desk_start_review': 'Start a review',
  'review-desk_stop_review': 'Stop a review',
  'review-desk_start_fix': 'Make a fix branch',
};
const PAST: Record<string, string> = { Running: 'Ran', Reading: 'Read', Searching: 'Searched', Listing: 'Listed', Editing: 'Edited', Fetching: 'Fetched', Finding: 'Found', Starting: 'Started', Checking: 'Checked', Stopping: 'Stopped', Making: 'Made', Pinning: 'Pinned', Updating: 'Updated' };
// "Running ls" -> "Ran ls", for steps that have finished.
export const past = (verb: string) => verb.replace(/^\w+/, (w) => PAST[w] ?? w);
