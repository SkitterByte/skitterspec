---
github_identifier: "#520"
github_url: "https://github.com/SkitterByte/skitterspec/issues/520"
---

# Hub-hosted agents

> **Type:** Feature
> **Name:** feat-hub-hosted-agents (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/520
> **Author:** Reuben Greaves
> **Raised:** 2026-12-10
> **Area:** packages/common/src/env/specpage.js, packages/common/src/hub/ (page.js, server.js, forward.js, agents.js), packages/common/src/env/ask.js, packages/common/src/host/ (new), packages/common/src/cli.js, specs/.core/env.config.json schema
> **Docs:** hub, review, reference, runbook

## Summary

Start, continue and finish any spec from the hub, with no terminal open. A
per-project host runs one Claude session per spec, brings its questions and
review pages to the hub, and wakes it when you answer from your phone. It
also fixes the spec page's Questions tab so several questions are easy to
answer at once.

## Problem

Every spec needs a terminal tab with an agent in it, started by hand. A spec
that finds new work specs it in the same agent and holds itself up. And with
no agent running, nothing can be started from the hub: in your words, *"I
can't kick anything off from the hub, and that might be the real gap."* The
spike (`chore-hub-hosted-agents-spike`, #511) showed that a host process can
run sessions with the same skills, hooks, login and review gate as a tab,
and named what's missing: a host that owns every wait, a permission policy,
a Questions tab that handles a stream of questions, Windows spawning, and a
start credential separate from the hub's read link.

## Acceptance criteria

- On the spec page, a question posted while the page is open appears without
  a reload. Several open questions go in one Send, and picking an answer on
  one never clears another (proven by `node --test
  packages/common/test/specpage-questions.test.js` and phase 1's manual step).
- `skitterspec host` runs once per project. It starts a session for a spec in
  that spec's worktree, records its session id, and refuses a second session
  for the same spec (proven by `node --test packages/common/test/host.test.js`).
- A hosted session's questions, permission prompts and review pages reach the
  hub, and the answer pressed on the phone wakes the same session, however
  long it waits (proven by phase 3's manual step).
- After the host restarts, a session that was waiting is woken by an answer
  given during the restart (proven by `host-restart.test.js` and phase 3's
  manual step).
- Starting, answering or pressing a verdict from the hub needs a paired device
  token. The hub's read link alone gets 403 (proven by `node --test
  packages/common/test/hub-drive.test.js`).
- A spec can be started, continued, resumed, specced from an idea and
  finished from the hub on a phone, and every push is asked on the page first
  (proven by phase 4's manual step).
- The same flow runs on Windows (proven by phase 5's VM manual step and the
  Windows CI suite).

## Decisions

1. **One feature, the Questions tab first.** Phase 1 fixes it on its own, so
   terminal sessions benefit before hosting ships: live updates, one Send for
   every open question, and no reset of others' choices.
2. **A host daemon per project: `skitterspec host`.** It owns that project's
   sessions and waits, and the hub talks to it. One crash costs one project,
   and the read-mostly hub never runs code-writing sessions itself.
   Rejected: sessions inside the hub process.
3. **Hosted sessions drive your own `claude` CLI, never the Agent SDK, and
   never sub-agents.** The host spawns the installed, unmodified `claude`
   binary per spec: `claude -p --input-format stream-json --output-format
   stream-json --verbose`, `--resume <session id>` to go on, cwd in the spec's
   worktree. The CLI holds the login, and skitterspec never reads, stores or
   passes credentials. Never `--bare`, which skips the subscription login.
   Rejected: the Agent SDK, whose docs rule out claude.ai login in products
   built on it (see 12).
4. **The host owns every wait.** Review, ask and steps waits run in the host
   with no time limit. A session's own `review wait` is refused with a note
   to end its turn, and the host wakes the same session with a fixed "claim
   it" prompt (spike phase 3).
5. **Re-attach after a restart.** The host records each session's id and
   what it waits on. On restart it re-arms the waits and resumes the session
   by id. A session interrupted mid-turn is shown as such, with a Resume
   button.
6. **Paired device tokens drive; the hub link only reads.** `skitterspec host
   pair` (typed at the machine) mints a token per device. It can be revoked
   and rotated, and is stored hashed. Starting, answering and verdicts need
   one; a leaked read link can't do any of them. Rejected: the hub token
   alone; tailnet-only.
7. **Fixed verbs, no prompt box.** `start`, `next`, `resume`, `spec
   idea:<id>`, `complete` and `pr`, each for a spec or idea the engine
   resolves. The host builds every prompt. The only text a person sends is an
   answer or an idea, and that is theirs to send.
8. **Discoveries become ideas.** A hosted session that finds work for another
   spec runs `/spec-idea` and keeps going. The idea shows on the hub with
   "Spec it", which starts a separate session.
9. **The spike's permission policy, configurable.** Bash and edits inside the
   spec's worktree are allowed; publish, land and teardown outside a finishing
   verb are refused; anything else asks on the page. `host.permissions` in
   `env.config.json` widens or narrows it. Project hooks and guards run in
   every session regardless.
10. **Three sessions per project; extras queue.** `host.maxSessions`
    (default 3). A session waiting on a person doesn't count toward it. A
    queued start is shown and can be cancelled.
11. **Finishing from the hub, pushes asked.** The page's Complete, Push branch
    and Open PR buttons drive `/spec-complete` or `/spec-pr` in a hosted
    session. Every push or remote write is a page question first.
12. **Login is whatever your own Claude Code uses.** Checked 2026-12-10.
    The Agent SDK overview says: "Unless previously approved, Anthropic does
    not allow third party developers to offer claude.ai login … for their
    products, including agents built on the Claude Agent SDK." The Claude
    Code legal page does not prevent "an end user from signing in to the
    unmodified Claude Code binary with their own Claude subscription", and
    the headless docs script `claude -p` with `--resume`. So the host only
    spawns your CLI. An `ANTHROPIC_API_KEY` you set in your own terminal
    takes over, as the docs say. Assumption on the record: the legal page's
    "Developers building products … including those using the Agent SDK,
    should use API key authentication" names the SDK, not a wrapper of the
    CLI, and plan limits assume "ordinary, individual usage". This is not a
    legal opinion, and three sessions at once may hit plan limits sooner.
13. **On Windows, the engine runs through `node`.** The host spawns the
    package's JS entry, never `.bin/` shims (`ENOENT`/`EINVAL` in the spike),
    as the hooks already do, and runs `claude` by its resolved `claude.exe`.

## Solution overview

`skitterspec host [--project <dir>]` is a daemon per project, started on first
use by the hub, with a registry under `~/.skitterspec/host/<project>/`. For
each spec it runs your `claude` CLI in stream-json mode, so the session stays
open across turns. The host answers its permission prompts by the policy and
sends questions through `spec-env ask`. When a turn ends, the host reads
the engine's gate, waits, and pushes the fixed wake prompt. The hub lists each
project's sessions (spec, verb, session id, state: working, asking, waiting
on a verdict, queued, interrupted) with Stop, and offers the verbs on spec
and idea rows. Drive routes go through the hub to the project's host and need
a paired device token. The Questions tab polls the store it already serves.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | add | `skitterspec host [start\|stop\|status]`, `host pair\|revoke\|rotate` |
| Config key | add | `host.maxSessions`, `host.permissions`, `host.claude` (path to the CLI) in env.config.json |
| Route/UI | update | spec page Questions tab: live list, one Send for a batch |
| Route/UI | add | hub: sessions list with Stop; start/next/resume/spec/complete/pr on rows |
| Endpoint | add | hub drive routes (POST, paired token), forwarded to the project's host |
| Service | add | host daemon: CLI sessions, policy, waits, restart re-attach |
| Dependency | none | uses the installed `claude` CLI; no Agent SDK |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Questions tab: live, one Send, no reset | ✅ | [01-questions-tab.md](01-questions-tab.md) |
| 2 | Host daemon: sessions, policy, login | ✅ | [02-host-daemon.md](02-host-daemon.md) |
| 3 | Host-owned waits, restart re-attach, queue | ✅ | [03-waits-and-restart.md](03-waits-and-restart.md) |
| 4 | Drive from the hub: pairing, verbs, finishing | ✅ | [04-hub-drive.md](04-hub-drive.md) |
| 5 | Windows and docs | ✅ | [05-windows-and-docs.md](05-windows-and-docs.md) |

## Open questions

- None

## Changelog

- 2026-12-10 — Spec created from the findings of
  `chore-hub-hosted-agents-spike` (#511).
- 2026-12-10 — Phase 1: the hub's question list is unchanged. Its options
  are one-tap send buttons, so the reset never happened there.
- 2026-12-10 — Course change before phase 2: the Agent SDK's docs rule out
  claude.ai login in products built on it, so the host drives your own
  `claude` CLI headless instead (decisions 3 and 12 rewritten; answered on
  the page, q4 "Drive your own Claude Code CLI instead").
- 2026-12-10 — Phase 2: `skitterspec host` is allowlisted in the docs-claims
  test until phase 5 documents it.
- 2026-12-10 — Phase 3: a session ends its process after every turn, and the
  host resumes it by id once what it waits on lands. That makes a host
  restart the same path as an ordinary wake.
- 2026-12-10 — Phase 4 deviations. Pairing gates the new drive routes
  (start, continue, stop). Answers and verdicts sent through the hub are not
  gated, because the same answers reach each project's review page through
  its own link, and gating one copy would protect nothing; gating both is a
  follow-up. "Spec it" on idea rows waits for the hub to list ideas. The
  manual step takes a spec that exists rather than one from an idea.
- 2026-12-10 — Phase 5: the Windows hosted run waits for the next release
  (answered on the page, q5). Its code, docs and tests are done, and the 68
  new tests pass in the Windows VM.
- 2026-12-10 — Landed phases 1–4 and phase 5's docs onto main, so a release
  can carry `skitterspec host` for the Windows run; spec stays In Progress.
- 2026-12-10 — Fixed before release: a session ended before its transcript
  was flushed, which the release suite caught as a flaky test.
- 2026-12-10 — Fixed in the Windows check: a backlog spec with its authoring
  worktree offered Next and Resume instead of Start, and pairing landed on an
  empty Now. It now lands on Projects, saying the device is paired.
- 2026-12-10 — Fixed in the Windows check: Windows sessions run commands
  through PowerShell, which the policy now treats as Bash; and the hub's
  phone bar drew its five places in four columns, wrapping to two rows.
- 2026-12-10 — Phase 5's Windows run done on a local install rather than
  the npm release, which was cut but not yet approved; the wait on it is
  removed.
- 2026-12-10 — Completed; all phases done, tests green. Deferred as
  follow-ups: pairing for answers and verdicts (hub and review pages), an
  ideas list on the hub with Spec it, the framed spec page not growing to
  fit on a phone, the hub not seeing a project Claude Code never ran in,
  and the hub item updating only on reload.
