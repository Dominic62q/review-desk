export type Severity = 'high' | 'medium' | 'low';
export type Lens = { key: string; title: string; focus: string };
export type ReviewOptions = { focuses?: string[]; customFocus?: string; reviewers?: number; models?: string[]; verifierModel?: string };
export type Status = 'queued' | 'running' | 'done' | 'failed' | 'stopped' | 'interrupted';
export type ReviewRow = {
  id: string; repo: string; pr: number; status: Status; options: ReviewOptions;
  created: number; started: number | null; finished: number | null; error: string | null;
  confirmed: number | null; dropped: number | null; reportPath: string | null;
  headOid?: string | null; // the commit the review checked
  postedUrl?: string | null; postedAt?: number | null; // posted to GitHub (Phase 4)
  chatSession?: string | null; // the chat that started it
};
export type PRSummary = {
  number: number; title: string; author: { login: string }; headRefName: string; headRefOid?: string; baseRefName: string;
  additions: number; deletions: number; changedFiles: number; isCrossRepository: boolean; state: string;
  createdAt?: string; updatedAt?: string; isDraft?: boolean; reviewRequests?: { login?: string; name?: string }[];
};
export type Finding = { title: string; file: string; line: number; severity: Severity; what_goes_wrong: string; fix: string };
export type Candidate = Finding & { id: number; lenses: string[]; snippet: string };
export type Checked = Candidate & { status: 'confirmed' | 'dropped' | 'unverified'; reason: string; sameAs?: number; also?: { file: string; line: number }[] };
export type Report = {
  repo: string; options: ReviewOptions; reviewers: { title: string; model: string }[]; verifierModel: string;
  pr: { number: number; title: string; url: string; headRefName: string; baseRefName: string; headRefOid: string; additions: number; deletions: number; changedFiles: number; isCrossRepository: boolean; author: string; fromOthers: boolean };
  summary: string; confirmed: Checked[]; dropped: Checked[]; unverified: Checked[];
  failedAgents: { title: string; error: string }[]; removedSecrets: string[]; diffTruncated: boolean;
  stats: { startedAt: string; seconds: number; agents: number; toolCalls: number; tokens: number };
};
export type ReviewEvent =
  | { type: 'status'; review: ReviewRow }
  | { type: 'stage'; stage: StageKey; state: 'run' | 'done' }
  | { type: 'plan'; reviewers: { id: string; title: string; model: string }[]; verifierModel: string }
  | { type: 'agent'; id: string; role: string; title: string; model: string; state: 'start' | 'done' | 'failed'; note?: string }
  | { type: 'session'; sessionID: string }
  | { type: 'worktree'; dir: string }
  | { type: 'step'; agent: string; tool: string; detail: string }
  | { type: 'tokens'; agent: string; n: number }
  | { type: 'candidate'; candidate: Candidate }
  | { type: 'precheck-drop'; finding: Finding; lens: string; reason: string }
  | { type: 'verdict'; id: number; status: Checked['status']; reason: string; sameAs?: number }
  | { type: 'done'; reportPath: string; confirmed: number; dropped: number }
  | { type: 'error'; message: string };
export type Envelope = { reviewId: string; seq: number; ts: number; event: ReviewEvent };
export type StageKey = 'read' | 'review' | 'verify' | 'report';