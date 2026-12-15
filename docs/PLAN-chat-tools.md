# Plan: chat tools

Goal: you talk to the app like an agent in a harness ("review PR 144 with 3 reviewers, just money and edge cases", "why was #3 dropped?", "fix it on a branch"), and it does it. PR review is one set of tools the chat can use.

## Shape

```
Review Desk app (Phase 2 screens)
   │  chat                         │  live review screens
   ▼                               ▼
OpenCode server  ── MCP tools ──▶  Review service (our engine, always running)
(chat agent "desk")                  ├─ runs reviews (read-only DeepSeek agents)
   │ edit / shell (ask first)        ├─ keeps reviews and reports in SQLite
   ▼                                 └─ streams live events to the screens
your repos (worktrees)
```

- The chat brain is OpenCode: sessions, editing, shell, approvals, stop, model choice.
- The review engine becomes a small always-running service with an id per review, so a 15-minute review never blocks the chat.
- The chat reaches the engine through MCP tools. The screens reach it through HTTP and live events.

## Tools the chat gets

| Tool | What it does | Asks first? |
|---|---|---|
| `list_projects` | Repos you can review, with open PR counts | No |
| `list_prs` | PRs in a repo: open/all, mine/from others, review requested, last review result | No |
| `pr_details` | Files, size, author, fork or not, branch | No |
| `start_review` | Starts a review and returns its id at once. Options: number of reviewers, which focuses, custom focus text, effort (High/Max), verifier effort | No (read-only) |
| `review_status` | Stage, running agents, findings so far | No |
| `stop_review` | Stops a review and cleans up | No |
| `get_report` | The report for a review, or the latest one for a PR | No |
| `post_review` | Posts a review as a comment on GitHub (Phase 4) | Always |

Explaining a finding, comparing two reviews, or reading code needs no special tool: the chat agent reads the reports and the code itself.

## Model picker (a setting)

- Settings lists every model your OpenCode account can use (read from OpenCode, so new models appear on their own). You pin the few you want.
- Pinned models show up in two places: the chat's model menu, and the reviewer setup (which model each reviewer and the verifier use).
- Defaults: DeepSeek V4.1 Flash, High for reviewers and Max for the verifier.
- The chat can use pinned models by name: "review #144 with DeepSeek High and DeepSeek Max" sets the reviewers' models for that run. Only pinned models can be chosen this way.

"Spin 3 models on this PR" means 3 reviewers, each on one of your pinned models. A "compare" request means two `start_review` calls with different settings, then the chat compares the reports.

## Doing things (fixes, commands)

- Uses OpenCode's normal edit and shell tools, as the chat agent `desk`.
- Edits and commands show an approval card: allow once, allow for this project, or deny.
- Always asks, with no "always allow": push, delete, deploy, anything on GitHub, anything outside the project.
- Fixes happen on a new local branch in a separate worktree, never in your open working copy.
- Reviewers stay read-only, whatever the chat is allowed to do.

## When a review finishes

The service tells the chat session ("Review of #144 finished: 5 confirmed bugs"), so the assistant can answer straight away. The screen animates the whole run either way.

## Engine changes needed

1. Review options: reviewer count, chosen focuses, custom focus text, and a model per reviewer and for the verifier (from the pinned list).
2. A review registry: ids, status, and stopping one review without touching others.
3. SQLite (built into Node 24) for reviews, findings and the event log, so a screen can replay a run.
4. A limit on reviews running at once (start with 2) to stay inside the Go plan's limits.
5. HTTP and live-event endpoints for the screens.
6. An MCP server exposing the tools above.

## Keeping your normal OpenCode untouched

The app starts its own OpenCode server with its own config (the `desk` agent and the review tools). Your everyday OpenCode setup and sessions are not changed. To check first: that OpenCode lets an app point a server at its own config.

## Build order

| Step | What | Check |
|---|---|---|
| A | Engine as a service: options, registry, SQLite, stop, limit | Two reviews at once, stop one, the other finishes |
| B | MCP server with the tools | Each tool called by hand |
| C | `desk` agent and its own config, tried in plain OpenCode chat | "Review #143 with 2 reviewers" works end to end, approvals appear for edits |
| D | "Review finished" message into the chat | The assistant reacts without being asked |

Then Phase 2 builds the screens on top of this.