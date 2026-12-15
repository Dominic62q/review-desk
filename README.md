# Review Desk

On-demand pull request reviews by a team of read-only DeepSeek agents. Phase 1 is the engine and a command line.

## Use

```sh
node src/cli.ts repos                       # repos you can review
node src/cli.ts prs owner/repo --all     # PRs, mine and from others
node src/cli.ts review owner/repo 144    # full review, prints and saves the report
```

Needs Node 23.6+ (runs the TypeScript directly), a signed-in `gh`, and OpenCode with the OpenCode Go DeepSeek models.

## What a review does

1. Reads the PR with `gh` and checks out its exact commit into a throwaway worktree under `~/.review-desk/work`, from a separate bare mirror under `~/.review-desk/repos`. Your own working copies are never touched. PRs from forks work through `refs/pull/N/head`.
2. Deletes secret-looking files (`.env`, keys, certificates) from that copy and from the diff, so they never reach a model.
3. A coordinator maps the change and its callers.
4. Five reviewers run in parallel, one focus each: money and calculations, callers and ripple effects, edge cases, data and permissions, security.
5. Every finding must point at a real file and line, or it is dropped before verification. Duplicates are merged.
6. A verifier on max effort reopens each finding and confirms or drops it with a reason.
7. The report is saved to `~/.review-desk/reports/<owner>__<repo>/` as Markdown and JSON.
8. Every agent session and the worktree are deleted, even after an error or Ctrl-C.

## Safety

- Agents run as OpenCode's `reader` agent: read, grep, glob and list only. No edits, no shell, no web, no `.env` files, nothing outside the worktree. PR code is never run or installed.
- PR text and code are passed as untrusted data, and agents are told to ignore instructions inside them.
- Nothing is posted to GitHub. Posting comes in phase 4, behind a confirm step, as comments only.

## Layout

- `src/config.ts` models, focuses, limits, secret file pattern
- `src/gh.ts` GitHub through the `gh` CLI
- `src/worktree.ts` mirror, worktree, secret scrubbing, diff cleaning
- `src/agents.ts` runs `opencode run --format json` agents, parses their events and JSON, deletes sessions
- `src/review.ts` the review pipeline, its live events, and the report
- `src/cli.ts` the command line
## Mac app (Phase 3)

`desktop/` is a Tauri 2 window around the app. It starts `node src/cli.ts app` (the gateway in `src/gateway.ts`: the built page on http://127.0.0.1:5174, plus guarded forwarding to the review service and chat server), then loads it. Links to other sites open in the default browser.

Build and install:

```sh
cd app && npx vite build          # the page the app shows
cd ../desktop && npx tauri build  # → target/release/bundle/macos/Review Desk.app
ditto "target/release/bundle/macos/Review Desk.app" "/Applications/Review Desk.app"
```

After changing the front end, `npx vite build` is enough: the app loads the page from `app/dist` each time it opens. Rebuild the app only after changing `desktop/`. The app runs the code from this folder, so keep it where it is.
