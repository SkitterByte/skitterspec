---
github_identifier: "#534"
github_url: "https://github.com/SkitterByte/skitterspec/issues/534"
---

# Agent feed page: working, or what it needs from you

> **Type:** Feature
> **Name:** feat-agent-feed (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/534
> **Author:** Reuben Greaves
> **Raised:** 2026-12-10
> **Area:** packages/common/src/hub/page.js, packages/common/src/hub/server.js, packages/common/src/hub/forward.js, packages/common/src/env/specpage.js, packages/common/src/env/ask.js, packages/common/src/env/review.js, packages/common/src/env/steps.js
> **Epic:** epic-hub-agents
> **Waits on:** feat-hub-live-updates
> **Docs:** hub, review

## Summary

Each agent gets one page. The top says who it is and what it's on: project,
spec, phase, state, context used and session. Below that is either "working",
with its latest activity, or the one thing it needs from you right now (a
question, a review verdict or manual steps), answerable in place. The spec
page links to its agent, and the agent page links to its spec.

## Problem

What an agent needs is spread over the spec page's tabs (Questions, Review,
Steps) and the hub's Now. Tabs move, a stale one looks current, and you have
to know which tab to open. There is no single place that answers "what is
this agent doing, and does it need me?".

## Acceptance criteria

- `/agent/<project>/<name>` shows the header (project, spec link, phase,
  state, context %, session id and machine) and one body: working with its
  last activity, or the open needs (proven by `node --test
  packages/common/test/agent-page.test.js`).
- An open question, a review waiting on a verdict and open manual steps
  each render inline, and can be answered there. The answer reaches the same
  store the spec page uses (proven by `agent-page.test.js`).
- Open manual steps render expanded, each with its title, where, script
  (with a copy button) and result box visible. Nothing is collapsed behind
  "tap to open" (proven by `agent-page.test.js` asserting every open step's
  script is in the page without a click).
- Every script has a Copy button that puts exactly the script's text on the
  clipboard, on every tier: localhost, and plain-http LAN and tailnet, where
  `navigator.clipboard` is withheld, so it falls back to a selection and
  `execCommand('copy')`. A copy that fails leaves the script selected and
  says so, and never shows "Copied" (proven by `agent-page.test.js` asserting
  the button is drawn on an http page and that both routes are wired).
- Every open step offers Done and "Didn't work", the second with a box for
  the error. The report reaches the session as a step result (proven by
  `agent-page.test.js`).
- When several needs are open, they are listed oldest first. Answering one
  leaves the others as they were (proven by `agent-page.test.js`).
- The spec page shows "Agent: SKS 2 →", or "No agent", linking to the agent
  page. The agent page's spec name links to the spec page, which keeps its
  history and files (proven by `node --test
  packages/common/test/specpage-agent-link.test.js`).
- The page updates live (proven by phase 2's manual step).
- A gone agent's page says so, with the resume command, and never shows its
  last state as current (proven by `agent-page.test.js`).

## Decisions

1. **One page per agent, needs first.** The body is either "working" or the
   needs. It has no tabs. The full review diff opens from a review need,
   because it is too big to inline, and comes back on a verdict.
2. **Needs are read, not copied.** They come from the existing ask, review
   and steps stores through the host. Answering posts to the same endpoints,
   so a terminal and the page never disagree.
3. **Progress remarks are the activity line only.** The last tool and target
   from the beat (`Edit hub/page.js · 12s ago`), with no transcript stream.
   Rejected: tailing the transcript, which is noisy, big and leaks content.
4. **The spec page keeps history and files.** It gains the agent link and
   loses nothing.
5. **Needs are shown, never folded.** Each open step is drawn whole:
   title, where, script and result box. The spec page's Steps tab hid each
   one behind "tap to open", so three steps meant three clicks before you
   could read any of them (raised 2026-12-10 on `feat-agent-liveness` phase
   2). A step that is done collapses to its title.
   **Every step can be reported as failed**, with a box for what happened,
   not only the steps whose spec wrote a `Result:` line. The Steps tab
   offered only Done for those, so a script that errored had nowhere to go
   but the terminal (raised the same day).
6. **The message box is a slot** filled by `feat-agent-inbox`. Until then it
   is absent, not disabled.

## Solution overview

A new hub route renders the header from the host roster and the body from
the host's needs for the agent's bound spec. Each need is a fragment
(`data-live="need:<id>"`), reusing the spec page's question, verdict and step
renderers so the forms post to the same routes. The live client from
`feat-hub-live-updates` keeps it current.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | add | hub `/agent/<project>/<name>` |
| Route/UI | update | spec page: agent link in its header |
| Service | update | host `/needs?spec=` read for one spec |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Agent page: header, working, needs inline | ✅ | [01-agent-page.md](01-agent-page.md) |
| 2 | Cross links and live wiring | ✅ | [02-links-and-live.md](02-links-and-live.md) |
| 3 | Agent page: feedback, cards, verdict bar | ✅ | [03-page-polish.md](03-page-polish.md) |

## Open questions

- None

## Changelog

- 2026-12-10 — Spec created.
- 2026-12-10 — Manual steps render expanded, never behind "tap to open"
  (decision 5), raised while working `feat-agent-liveness` phase 2.
- 2026-12-10 — Every step can be reported as failed, with a box, not only
  steps with a `Result:` line (decision 5).
- 2026-12-10 — Copy must reach the clipboard on every tier. The spec page
  hid it on plain http and trusted `navigator.clipboard` alone; the review
  page's `copyText` fallback is the one to reuse.
- 2026-12-11 — Branch rebased onto main before phase 1: it forked before
  `feat-hub-live-updates` and `feat-agent-liveness` landed, which it waits on.
- 2026-12-11 — Needs come from a new engine verb, `spec-env needs <spec>
  --json`, which the host's `GET /needs?spec=` and the hub both call. The
  render record now keeps the diff's counts, so a review need can show them.
- 2026-12-11 — The agent page's forms post to the page itself; the hub
  forwards each as JSON to the project's answer, step or verdict route and
  shows the project's own answer. A direct post through `/p/` would have
  redirected to the spec page's tabs and lost the error text.
- 2026-12-11 — The spec page's agent line links to the hub by its full
  address (the reader's host, the hub's port and token), since the spec page
  is served by the project's own server and cannot reach the hub relatively.
  It says nothing in a project whose sessions write no heartbeat.
- 2026-12-11 — Agent mode turned on for skitterspec in this spec
  (`session.title: "agent"`, heartbeat hooks registered by `update`): no
  project on this machine wrote heartbeats, so no session had an agent page
  and the manual check could not run. Decided by the operator.
- 2026-12-11 — Manual steps rewritten as one action each, with every command
  in a script block. The first version named no command or address, and its
  two-line `Result:` was cut to its first line on the Steps tab.
- 2026-12-11 — Follow-up surfaced: a `Result:` line wrapped over two lines
  is cut to its first line on the Steps tab; not in scope here.
- 2026-12-11 — Follow-up surfaced: the project host kept running from the
  `hub-live-updates` worktree after it was removed, so its engine calls
  could not run; not in scope here.
- 2026-12-11 — The manual steps need agent mode on main: the title hook
  numbers a session from the primary checkout's config, so a worktree-only
  `session.title: "agent"` beats with no name. Phase 2 is landed before its
  steps run. The bind step uses the worktree's CLI: `skitterspec` on PATH
  is the vm-bridge shim, which has no `agent` verb.
- 2026-12-11 — Manual steps gained pairing (a press from the tailnet needs a
  paired device) and a foreground wait that Claude Code allows in place of
  `sleep 60`, which it blocks.
- 2026-12-11 — The spec page's Steps and Spec tabs get the same Copy
  fallback as the agent page: shown on every tier, a selection and
  `execCommand('copy')` where the clipboard is withheld. Raised on this
  spec's own Steps tab over the tailnet.
- 2026-12-11 — Landed phases 1 and 2 onto main mid-spec, so agent mode is
  on where the title hook reads it and phase 2's manual steps can run; spec
  stays In Progress. The rebase's only conflicts were the docs pages'
  `verified:` stamps and one adjacent paragraph, taken from both sides.

- 2026-12-11 — Manual steps cut from ten to three. Once phase 2 landed,
  the session building the spec was itself named SKS 1 and bound, so it is
  the agent under test; the setup steps were all for a second session.
- 2026-12-11 — A step press counts on the agent page only for the words it
  was sent against: rewriting the steps under four unapplied presses made
  every new step read as done, with no buttons. Follow-up surfaced: the
  spec page's Steps tab matches presses by number alone, the same way.
- 2026-12-11 — Phase 3 added from the phone check of phase 2: no feedback
  after a press, needs not drawn as cards, a Result box on Done-only steps,
  and a verdict easy to miss next to the review page's bar. Decided by the
  operator to fix here rather than in a follow-up spec.
- 2026-12-11 — Found on the phone check of phase 3: after `/spec-land` the
  review server resolved the spec from the base branch's copy, so phase 3's
  steps and verdict, offered by the agent page from the worktree, were
  refused. The server now prefers the spec's own worktree copy.
- 2026-12-11 — Phase 3's phone check: Sending, the cards and the pinned bar
  were seen working. Two more defects found and fixed: the receipt sat in the
  live body and was swapped away before it could be read, and the verdict bar
  was drawn while the turn's current item was the steps, so the project
  refused the verdict unseen. Pressing Done waits on the resolver fix
  reaching the review server, which runs the primary checkout's copy.
- 2026-12-11 — Follow-up surfaced: the agent page should offer only the
  turn's current item, as the project accepts only that one.
- 2026-12-11 — Landed phase 3 onto main mid-spec, so the review server, which
  runs the primary checkout's copy, can take the worktree-copy fix and phase
  3's last step can run; spec stays In Progress. Only the hub page's
  `verified:` stamp conflicted, after feat-hub-address landed.
- 2026-12-11 — Completed; all phases done, tests green. Deferred as
  follow-ups: the agent page should offer only the turn's current item; the
  Steps tab matches presses by number alone; a two-line `Result:` is cut;
  `spec-env manual` drops a step's `text` block.
