---
github_identifier: "#511"
github_url: "https://github.com/SkitterByte/skitterspec/issues/511"
---

# Hub-hosted agents — spike

> **Type:** Chore
> **Name:** chore-hub-hosted-agents-spike (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/511
> **Author:** Reuben Greaves
> **Raised:** 2026-12-09
> **Area:** scripts/spikes/hub-host/ (new, throwaway), package.json (devDependency), this spec's Findings
> **Docs:** none: spike — throwaway code under scripts/spikes, nothing shipped; the follow-up feature updates hub

## Summary

Find out whether the hub can host one Claude agent session per spec through
the Claude Agent SDK. You would start a spec from the hub with no terminal
open, and its questions and review pages would come back to the hub. The
result is a written go/no-go and a follow-up feature spec, not shipped code.

## Problem

Every spec needs a CLI agent that someone starts by hand in a tab. A spec that
turns up new work mid-phase specs it in the same agent, which holds the first
spec up. And starting work from the hub isn't possible: with no agent running,
someone has to open a terminal, start one and point it at the spec. The aim is
for the hub to start, list and talk to a session per spec, scaling up and
down with the work. Four unknowns stand in the way: whether the SDK can run on
a subscription login, whether a hosted session keeps skitterspec's hooks and
skills, whether its questions can reach the hub, and whether the review gate
works with no terminal attached.

## Acceptance criteria

- A hosted session runs `/spec-next` on a toy spec in its own worktree, and
  that worktree's commit carries the phase (proven by `node
  scripts/spikes/hub-host/run.js <spec> next` and `git log` in that worktree).
- Login and billing are known: subscription or API key, with the measured cost
  of one phase run (proven by the Findings row, with the SDK's usage output
  quoted).
- Each hosted session appears in the hub as its own agent, and the main guard
  refuses an edit on the base branch from inside one (proven by `skitterspec
  hub` agents output listing two ids, and the guard's refusal quoted in
  Findings).
- A question raised in a hosted session is answered on the hub page, from a
  phone, and the session carries on with that answer (proven by phase 2's
  manual step result).
- A spec started from the spike page with no terminal open reaches its phase 1
  review page, and the verdict pressed there resumes it (proven by phase 3's
  manual step result).
- The same works on Windows, or the gap is named (proven by phase 4's Findings
  row from the VM run).
- A follow-up `feat-` spec exists, or the Findings say why there is none
  (proven by `ls specs/backlog`).

## Decisions

1. **Chore spike, not the feature.** Throwaway code plus written findings. The
   real hub feature is its own `feat-` spec, written from them. Code written to
   find out is never code shipped by accident.
2. **The spike lives in `scripts/spikes/hub-host/`, on loopback only.** It is a
   separate process bound to `127.0.0.1`, reusing skitterspec's existing
   `spec-env` commands and the ask/answer routes. No hub package code changes.
   The hub is reachable over LAN and tailnet, and a route that starts an agent
   must not ride along in a shipped package before its security is designed.
3. **Hosted sessions, not sub-agents.** Each spec gets its own SDK session
   with its own cwd and session id. Sub-agents share their parent's id, can't
   keep a `cd`, and report only to the parent, which is everything the hub
   needs to avoid.
4. **A fixed set of commands, never free text.** The spike page offers
   `start`, `next` and `resume` for a spec name the project knows. The
   follow-up feature keeps this rule over the network.
5. **If login needs an API key, record it and keep going.** Finish the phases,
   record the cost per phase run, and decide between option 4 (hosted) and
   option 1 (a terminal tab per spec) in the Findings with real numbers.
6. **Questions go through the existing ask channel.** `spec-env ask` and its
   claim already carry a question to the page and an answer back. The spike
   wires the SDK's question and permission callbacks into it rather than
   inventing a second channel.
7. **Rejected: option 1 first.** A hub button that opens a terminal tab is
   cheap, but it proves nothing about option 4, and option 4 is the target. It
   stays the fallback, named in the Findings if option 4 fails.

## Solution overview

`run.js <spec> <start|next|resume>` starts one Agent SDK session with its cwd
in the spec's worktree, the project's settings loaded (so `.claude/` skills,
rules and hooks apply), and a prompt fixed by the verb. Its question and
permission callbacks post through `spec-env ask` and block on the claim.
`server.js` is a loopback page listing the project's specs, with three buttons
that call `run.js` and a list of the sessions running. Each phase writes its
results into **Findings** below.

## Impact

_No external surface changes — a throwaway spike under scripts/spikes; the
follow-up feature owns any hub change._

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | One hosted session: login, hooks, skills, session id | ✅ | [01-one-hosted-session.md](01-one-hosted-session.md) |
| 2 | Questions and permissions reach the hub | ✅ | [02-questions-to-hub.md](02-questions-to-hub.md) |
| 3 | Start from a page, review gate, two at once | ✅ | [03-launch-and-gate.md](03-launch-and-gate.md) |
| 4 | Windows, findings, follow-up spec | ⬜ | [04-windows-and-findings.md](04-windows-and-findings.md) |

## Findings

| Question | Answer | Evidence |
|----------|--------|----------|
| Login: subscription or API key? | Subscription. No `ANTHROPIC_API_KEY` was set and every session reported `apiKeySource: "none"`, the claude.ai login. Whether the subscription terms cover SDK-hosted sessions is still open | init message of sessions `5611e526…`, `6d9b5282…`, `21ffd12f…`; SDK `@anthropic-ai/claude-agent-sdk@0.3.337` |
| Cost of one phase run | About $1.06 for `/spec-start` plus phase 1 of a one-task toy (24 turns, 75 s, mostly cache reads). A wake-up turn when the review wait timed out added $0.71. On a subscription this is the reported equivalent, not a bill | `run.js chore-spike-toy start`: `total_cost_usd` 1.059 at the first result, 1.767 at the second; 1.31M cache-read and 83k cache-write tokens |
| Project skills, rules and hooks load? | Yes, once the worktree is bootstrapped. Before bootstrap, the lifecycle skills link into `packages/` that isn't built yet, so they were missing and the session followed `/spec-start` by hand from its file. After bootstrap, `spec-start`, `spec-next`, `spec-resume` and `spec-complete` all load. Hooks ran on start (three `hook_started`) | toy run log `.spec-env/hub-host/chore-spike-toy.jsonl`; probe session `21ffd12f…` `slash_commands` |
| Distinct session id per hosted session? | Yes. Each `query()` gets its own id, separate from the session that started it, and it survives a background-task wake-up | `5611e526…`, `6d9b5282…`, `21ffd12f…`; not listed in the hub, because agent mode is off in this repo |
| Guards fire inside a hosted session? | Yes. The main guard refused a Write in the primary checkout on `main`, and no file was written | `probe-guard.js`, session `5611e526…`: `PreToolUse:Write hook error: spec-env main: the primary checkout is on the base branch…` |
| Questions and permissions reach the page? | Yes, both ways, from a phone. The session asked 16 times in 4½ minutes: 15 permission prompts (13 Bash, 2 Write) and one AskUserQuestion. Each answer came back and the build carried on with the picked greeting. Two problems: the volume (a terminal's allow rules evidently don't cover these, so a hosted session needs its own allowlist or an "allow for this run" default), and the page shows a newly posted question only after a reload | session `86d22c19…`, `chore-spike-ask.jsonl`: `q8 claimed … "hey (Recommended)" via page`; `wave.js` `GREETING = 'hey'`; run cost $1.08 |
| Review gate and wait work hosted? | Yes, once the host owns the wait. `run.js` keeps the session open, waits on the engine's gate in its own process with no 2-hour cap, and sends a fixed "claim it" prompt to the same session when the verdict lands. A **Commit** pressed on the phone woke `chore-spike-toy`, which ran `/commit` (`9ffb1a1f`). A **Request changes** woke `chore-spike-ask` twice (once with no comment, when it changed nothing and said so; once with "howdy", when it made the change). Gap: after the change the session didn't re-render the page, so the host was waiting on the old one | toy logs: `host.woke arrived: 012317` → `committed 9ffb1a1f`; `woke arrived: 341100`, `woke arrived: 211690` → `GREETING = 'howdy'` |
| Two sessions at once? | Yes. Both were started from the spike page in the same second, each in its own worktree with its own session id, and each claimed only its own verdict. Permission prompts dropped to none once Bash and in-worktree edits were allowed by policy | sessions `d630e943…` (toy), `a89503e5…` (ask); `server.js` log `resume chore-spike-toy → pid 31508`, `resume chore-spike-ask → pid 31625` |
| Windows | — | — |
| Verdict: option 4, option 1, or neither | — | — |

## Open questions

- None

## Changelog

- 2026-12-09 — Spec created.
- 2026-12-09 — Phase 1 deviations: the hosted run used `start` (which builds
  phase 1) rather than `next`. The phase is uncommitted until its toy page
  gets a verdict, which is phase 3's question. Logs go to the gitignored
  `.spec-env/hub-host/<spec>.jsonl`, not `scripts/spikes/hub-host/logs/`.
  The "appears in the hub" check can't be run because agent mode is off in
  this repo, so distinct init session ids stand in for it.
- 2026-12-10 — Phase 2: questions are asked on a second toy,
  `chore-spike-ask`. `chore-spike-toy`'s phase 1 gate holds a verdict only a
  person can give, so a hosted `next` there would be refused. A session's
  unanswered question waits with no limit.
- 2026-12-10 — Follow-up surfaced: the spec page doesn't show a newly posted
  question until it is reloaded. That matters for any session asking
  several in a row; it goes into the follow-up feature spec.
- 2026-12-10 — Phase 3: the host owns the review wait. A session's own
  `review wait` is refused, and `run.js` waits instead and wakes the same
  session. Bash and edits inside the spec's worktree are allowed without
  asking, which took the 15 prompts of phase 2 down to none. Edits outside
  the worktree and questions still go to the page. The spike page gates on
  the hub's own token, read from `skitterspec hub url`. Both toys were
  started with `resume` over loopback (curl), because the reader was on a
  phone and the page is loopback-only.
