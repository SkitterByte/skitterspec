---
github_issue_id: "#529"
---

# Phase 2 — Host roster and spec index ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** the project's `skitterspec host` knows every live agent and every
spec, and answers in under a second.

## Tasks

- [x] Roster in the daemon: read `<hub state>/agents/` on every beat landing
      (fs watch) and every 5s, check each pid and its start time, and compute
      `working`/`idle`/`needs-you`/`gone`
- [x] Join open asks, armed review gates and open steps (the host's
      `owedFrom`) per held spec to mark `needs-you`, cached 10s
- [x] A beat from another machine, or with no pid → `cannot-tell` with its
      age; never `working`
- [x] Spec index: every spec in every bucket (and spec branches under
      `land.specDocs: "branch"`, re-read every 60s), with `running` /
      `unconfirmed` / `no-agent` derived from the roster
- [x] `skitterspec host agents|specs [--json]` and the daemon's `/agents` and
      `/specs`; with no host running, the same answer computed on the spot
- [x] Tests (`agent-roster.test.js`, `host-specs.test.js`): dead pid →
      gone, reused pid → gone, foreign machine → cannot tell, in-progress
      unbound → no agent; plus stays-silent tests for a healthy idle agent
      with a day-old beat; an end-to-end test kills a real process that ran
      the real hook and reads it gone; `pnpm test` green

## Manual steps

These run from this worktree, with its own engine, before any release.
Agent mode is what turns the heartbeat on, and only a person sets it.

- [x] Turn agent mode on in the worktree
  - Where: a plain terminal tab, not Claude; keep it open for the later steps

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/agent-liveness
  node packages/common/bin/skitterspec.js settings session.title agent
  ```

  - Result: it says `session.title` is now `agent`
  - 2026-12-10 — first marked done, but `session.title` still read `true`:
    the step mixed `/spec-settings` inside Claude with a shell command. It
    is two steps now, both in a plain terminal.

  - Sent from the page, 2026-12-10 16:08 UTC:

  ```result
  ~/code/skitterspec-wt/agent-liveness feat/agent-liveness !8 ?3 ❯ cd /Users/reubengreaves/code/skitterspec-wt/agent-liveness                                          16:00:09
  node packages/common/bin/skitterspec.js settings session.title agent
  skitterspec settings: session.title = agent — commit specs/.core/env.config.json to keep it
  ```

  - 2026-12-10 — ticked from the result above: the Done pressed on the page
    was for this step's earlier wording, and step 2's hooks registering
    shows it held.

- [x] Register the heartbeat hooks in the worktree
  - Where: the same plain terminal tab

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/agent-liveness
  node packages/skitterspec-github/bin/skitterspec-github.js update
  grep -c agent-beat .claude/settings.json
  ```

  - Result: the last line prints a number above 0
  - 2026-12-10 — failed as first written: `packages/common` is the
    uncomposed source and refuses to install. The built GitHub distribution
    is the one to run here.

  - Sent from the page, 2026-12-10 16:09 UTC:

  ```result
  ~/code/skitterspec-wt/agent-liveness feat/agent-liveness !9 ?3 ❯ cd /Users/reubengreaves/code/skitterspec-wt/agent-liveness                                          16:08:30
  node packages/skitterspec-github/bin/skitterspec-github.js update
  grep -c agent-beat .claude/settings.json

  skitterspec resync → /Users/reubengreaves/code/skitterspec-wt/agent-liveness

  updated:
    .claude/settings.json (skitterspec hooks)
    .claude/settings.json (statusLine: usage for the hub, then your own statusline)

  customized (kept):
    .claude/commands/allow-base.md  +2 −2
    .claude/commands/allow-project.md  +2 −2
    .claude/commands/spec-auto.md  +2 −2
    .claude/commands/spec-board.md  +2 −2
    .claude/commands/spec-commands.md  +2 −2
    .claude/commands/spec-epic.md  +2 −2
    .claude/commands/spec-hub.md  +2 −2
    .claude/commands/spec-ide.md  +2 −2
    .claude/commands/spec-live.md  +2 −2
    .claude/commands/spec-settings.md  +2 −2
    .claude/commands/spec-skip.md  +2 −2
    .claude/commands/spec-tab.md  +2 −2
    specs/.core/SETUP.md  +9 −2
    specs/.core/env.config.json.example  +28 −17
    specs/.core/env.config.md  +353 −132
    specs/.core/gating.config.md  +1 −1
    specs/.core/github.config.json.example  +1 −0
    specs/.core/github.config.md  +11 −1

  unchanged:
    .claude/skills/no-spec/SKILL.md
    .claude/skills/spec/SKILL.md
    .claude/skills/spec/kind-routing.md
    .claude/skills/spec-bug/SKILL.md
    .claude/skills/spec-cancel/SKILL.md
    .claude/skills/spec-claim/SKILL.md
    .claude/skills/spec-complete/SKILL.md
    .claude/skills/spec-diff/SKILL.md
    .claude/skills/spec-diff/ask-wait.md
    .claude/skills/spec-diff/review-page.md
    .claude/skills/spec-diff/review-wait.md
    .claude/skills/spec-diff/turn.md
    .claude/skills/spec-epic-next/SKILL.md
    .claude/skills/spec-epic-next/epics.md
    .claude/skills/spec-github-setup/SKILL.md
    .claude/skills/spec-hotfix/SKILL.md
    .claude/skills/spec-idea/SKILL.md
    .claude/skills/spec-incident/SKILL.md
    .claude/skills/spec-init/SKILL.md
    .claude/skills/spec-land/SKILL.md
    .claude/skills/spec-list/SKILL.md
    .claude/skills/spec-next/SKILL.md
    .claude/skills/spec-next/autonomous.md
    .claude/skills/spec-park/SKILL.md
    .claude/skills/spec-pr/SKILL.md
    .claude/skills/spec-push/SKILL.md
    .claude/skills/spec-report-issue/SKILL.md
    .claude/skills/spec-resume/SKILL.md
    .claude/skills/spec-review/SKILL.md
    .claude/skills/spec-reviewed/SKILL.md
    .claude/skills/spec-start/SKILL.md
    .claude/skills/spec-start/isolation.md
    .claude/skills/spec-status/SKILL.md
    .claude/skills/spec-sync/SKILL.md
    .claude/skills/spec-tada/SKILL.md
    .claude/skills/spec-todo/SKILL.md
    .claude/rules/commit-trailers.md
    .claude/rules/negative-checks.md
    .claude/rules/offered-unblocks.md
    .claude/rules/spec-format.md
    .claude/rules/spec-planning.md
    .claude/rules/spec-reports.md
    .claude/hooks/agent-beat.cjs
    .claude/hooks/main-guard.cjs
    .claude/hooks/project-guard.cjs
    .claude/hooks/review-gate.cjs
    .claude/hooks/run-compact.cjs
    .claude/hooks/secret-guard.cjs
    .claude/hooks/session-title.cjs
    .claude/hooks/update-check.cjs
    .claude/hooks/usage-tee.cjs
    .claude/hooks/wait-due.cjs
    specs/.core/gating.config.json.example
    specs/.core/products.config.md
    specs/.core/products.json.example
    specs/.core/
    specs/backlog/
    specs/in-progress/
    specs/complete/
    specs/cancelled/
    CLAUDE.md

  suggestions:
    - scripts/release-hotfix.cjs is installed — to have hotfix land cut its release, set "hotfix": { "releaseWith": "node scripts/release-hotfix.cjs --json" } in specs/.core/env.config.json
    - /spec-ide opens a spec's worktree in your IDE — it would open code (code on PATH). Choose one for this project on this machine with `skitterspec spec-env ide --set <ide>` (or SKITTERSPEC_IDE everywhere, or "ide" in specs/.core/env.config.json for the whole team)

  Re-run with --diff to see the changes those files declined.

  Done. Skills resolve as /spec, /spec-start, /spec-next, /spec-complete, /spec-bug, /spec-review, /spec-init, /spec-live.
  Next: tailor .claude/rules/spec-planning.md + the CLAUDE.md section to this project's stack, then run /spec.
  Per-spec isolation is ON: every in-progress spec gets its own git worktree at /spec-start.
  Release gating is opt-in: re-run with --gating (or copy specs/.core/gating.config.json.example → gating.config.json) to enable it.
  Tracker sync is ON: github — the repo stays the source of truth; /spec-push mirrors a spec up and /spec-status reports drift.
  6
  ~/code/skitterspec-wt/agent-liveness feat/agent-liveness !10 ?3 ❯                                                                                                    16:08:53
  ```

- [x] Tab A: open a new terminal tab and start Claude in the worktree
  - Where: a new terminal tab; call it tab A

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/agent-liveness
  claude
  ```

  - Result: Claude starts, showing /Users/reubengreaves/code/skitterspec-wt/agent-liveness as its folder

- [x] Tab A: bind this session to the spec
  - Where: tab A, typed at Claude's prompt, not in a shell

  ```sh
  ! node packages/common/bin/skitterspec.js agent bind feat-agent-liveness
  ```

  - Result: it prints `agent: bound to feat-agent-liveness.`

  - Sent from the page, 2026-12-10 16:16 UTC:

  ```result
  !  node packages/common/bin/skitterspec.js agent bind feat-agent-liveness
  agent: bound to feat-agent-liveness. Also claimed by a386c221-35e7-4bad-88f0-a11c0b910e67, which could not be proven running.

  This session is now bound to feat-agent-liveness. It isn't the only claim on the spec: session a386c221… also claims it, and the system couldn't confirm that session is still running. If that's a session you closed earlier, the claim is stale and you can ignore it. If it's still open somewhere, two sessions now hold this spec, and you'll want to stop one before building phase 2.

  Worked for 4s · done 16:09
  ```

- [x] Tab B: open a second terminal tab and start Claude in the same folder
  - Where: another new terminal tab; call it tab B

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/agent-liveness
  claude
  ```

- [x] Tab B: close the tab
  - Where: tab B; press Cmd+W, or click the tab's ✕. Do not type /exit

- [x] Check the list within 10 seconds of closing tab B
  - Where: a third terminal tab, a plain shell, not Claude

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/agent-liveness
  node packages/common/bin/skitterspec.js host agents
  ```

  - Result: two agent lines. One reads `gone` (tab B). The other reads `idle` or `working` and names `feat-agent-liveness` (tab A)

  - Sent from the page, 2026-12-10 16:17 UTC:

  ```result
  ~/code/skitterspec-wt/agent-liveness feat/agent-liveness !10 ?3 ❯ cd /Users/reubengreaves/code/skitterspec-wt/agent-liveness                                         16:17:15
  node packages/common/bin/skitterspec.js host agents
  skitterspec host: not running, so this was read just now, without each spec's questions and reviews
    ea9e83ca  needs-you    feat-agent-liveness  permission
  ~/code/skitterspec-wt/agent-liveness feat/agent-liveness !10 ?3 ❯     
  ```

  - Problem from the page, 2026-12-10 16:17 UTC: It gave an error

  ```result
  ~/code/skitterspec-wt/agent-liveness feat/agent-liveness !10 ?3 ❯ cd /Users/reubengreaves/code/skitterspec-wt/agent-liveness                                         16:17:15
  node packages/common/bin/skitterspec.js host agents
  skitterspec host: not running, so this was read just now, without each spec's questions and reviews
    ea9e83ca  needs-you    feat-agent-liveness  permission
  ~/code/skitterspec-wt/agent-liveness feat/agent-liveness !10 ?3 ❯     
  ```

  - 2026-12-10 — what it showed. Tab B was not listed at all, because closing
    a tab with Cmd+W runs Claude Code's SessionEnd hook, so it ended cleanly
    and was dropped. That is the better outcome, and the expected result was
    wrong to ask for `gone`, which is for a session that dies without
    saying so (covered by the end-to-end test in `agent-roster.test.js`).
    Both beats carried the real `claude` pid (48038, 31201), which confirms
    the macOS process chain under real Claude Code. The defect: tab A read
    `needs-you · permission` while idle, because Claude Code's "waiting for
    your input" notice arrives as the same Notification event as a
    permission prompt. Fixed: the beat records `notice` (`permission` or
    `idle`), and only `permission` is needs-you (`noticeOf`, with tests).

- [x] Tab A: leave Claude
  - Where: tab A, at Claude's prompt; type `/exit`

- [x] Put the worktree's settings back
  - Where: the third terminal tab, the plain shell

  ```sh
  git -C /Users/reubengreaves/code/skitterspec-wt/agent-liveness status --short
  git -C /Users/reubengreaves/code/skitterspec-wt/agent-liveness checkout -- specs/.core/env.config.json .claude/settings.json
  ```

## Notes

- A real Windows Claude Code session's process chain is unmeasured: `vm` runs
  under `prl_tools_service`. It is checked once this ships, by
  `skitterspec host agents` in the VM naming a Windows session with a pid.
