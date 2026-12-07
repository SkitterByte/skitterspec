---
github_identifier: "#458"
github_url: "https://github.com/SkitterByte/skitterspec/issues/458"
---

# Session numbers: a fixed name per session, and a heartbeat

> **Type:** Feature
> **Name:** feat-agent-names (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-07
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/458
> **Area:** packages/common/src/env/title.js, packages/common/src/hub/{agents,data,page}.js, packages/common/assets/hooks/{session-title,agent-beat}.cjs, packages/common/src/env/{hooks,config}.js, packages/common/src/settings/, docs/
> **Epic:** epic-hub
> **Waits on:** feat-hub-restyle
> **Docs:** hub, reference

## Summary

A project can give each session a fixed name, such as `SKS 1`, as its tab
title. The name never changes, so `/clear` and spec switches cannot leave it
stale. The hub shows that name as a badge in front of each spec and whether it is working or
waiting.

## Problem

Tab titles follow the spec. That helped, but the title is only as fresh as
the last prompt: after `/clear`, a tidy-up or a spec switch it can name work
the tab no longer holds. With runs going unattended, the reader also cannot
tell which tab has stopped and wants them without visiting each one.

## Acceptance criteria

- With `session.title` set to `agent`, a session's title is `<code> <number>`
  from its first prompt and is the same after `/clear` and after a spec
  switch (proven by `node --test packages/common/test/agent-names.test.js`).
- Two live sessions with one project code never share a number (proven by
  `agent-names.test.js`).
- With the setting unset, titles behave exactly as before (proven by the
  existing `title` tests passing unchanged).
- A session that stops and waits is shown as waiting on the hub within one
  page load, with the agent name on its spec's row (proven by
  `hub-agents.test.js`).
- A session started under Remote Control is marked as such on the hub, and
  one with no signal carries no marker (proven by `agent-beat.test.js` and
  `hub-agents.test.js`).
- A heartbeat older than its limit is shown with its age and never as
  working (proven by `hub-agents.test.js`, with the fresh case as its pair).

## Decisions

1. **Opt-in: `session.title: "agent"`** in `env.config.json`. The default
   stays spec-following. Rejected: replacing spec-following titles, a
   breaking change for projects that do not run the hub.
2. **The title is `<session.code> <number>` and nothing else**, such as
   `LSC 1`, falling back to the project name where no code is set. Rejected:
   adding the spec name to the title. A `/clear` or a spec switch would make
   it stale again, which is the fault this spec exists to fix. The hub is
   where `LSC 1` is shown beside its spec.
3. **The number is the lowest one free for that project code**, recorded in
   `~/.skitterspec/hub/agents.json` against the session id. A number returns
   to the pool when its session ends or its heartbeat is a day old. Rejected:
   a list of words (`SKS otter`), dropped in the design pass: a number is
   shorter in a tab and sorts.
4. **The name is applied on the first prompt.** The harness does not apply a
   title a `SessionStart` hook returns (measured in
   `bug-title-stale-after-spec`), so allocation happens at `SessionStart` and
   the existing `UserPromptSubmit` hook sets it.
5. **A hand-chosen title still wins.** `/spec-tab <name>` and `/rename` keep
   the meaning they have today.
6. **The heartbeat is a file per session** in `~/.skitterspec/hub/agents/`,
   written by hooks: name, project, working directory, state (`working`,
   `waiting`, `ended`) and the time. The hub derives the spec from the
   working directory, as a bare `spec-env resolve` does.
7. **A heartbeat is a claim with an age, never a fact.** A crashed session
   writes no `ended`. The hub shows the age, and past the limit says
   `not seen since`, never `working`.
8. **Every cannot-tell in the hooks is silence**, as in `session-title.cjs`.

9. **The heartbeat says whether the session is on Remote Control.** The
   engine already reads `CLAUDE_CODE_BRIDGE_SESSION_ID` to tell a bridged
   session (`detectReader`, `env/review.js`). The hook reads the same signal
   on every beat and writes `remote: on` or `remote: unknown`. Never `off`:
   the variable is an undocumented harness internal, so its absence proves
   nothing. The hub shows a marker on agents that are on, and nothing
   otherwise.
10. **It updates on the next beat, not on the change.** No hook fires when
    Remote Control is switched, so the hub learns of it at the session's next
    prompt, stop or notification. Phase 2 measures whether a hook's
    environment changes at all when it is switched mid-session; if it does
    not, the marker reflects how the session started, and the page says so.

## Solution overview

`title.js` gains an agent mode that answers the recorded name or `null`. A
new `agent-beat.cjs` hook writes the heartbeat on `SessionStart`,
`UserPromptSubmit`, `Stop`, `Notification` and `SessionEnd`. `hub/agents.js`
reads the files and `hub/data.js` joins them to the board's rows.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Config key | add | `session.title: "spec" \| "agent"` |
| Hook | add | `agent-beat.cjs` |
| Hook | update | `session-title.cjs` (agent mode) |
| State file | add | `~/.skitterspec/hub/agents.json`, `agents/<session>.json` |
| Route/UI | update | hub rows carry agent and state; an Agents list |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Fixed names as titles | ✅ | [01-names.md](01-names.md) |
| 2 | The heartbeat | ✅ | [02-heartbeat.md](02-heartbeat.md) |
| 3 | Agents on the hub | ✅ | [03-hub-agents.md](03-hub-agents.md) |

## Open questions

None.

## Changelog

- 2026-12-07 — Spec created.
- 2026-12-07 — Decisions 9 and 10 added: the heartbeat carries whether the
  session is on Remote Control, read from the signal `detectReader` uses.
- 2026-12-07 — Design handoff applied: sessions are numbered per project
  code (`LSC 1`), not named from a word list (decisions 2 and 3); the title
  never carries the spec name; the hub draws the name as a badge. Waits on
  `feat-hub-restyle`, which draws the empty badge slot. Screens in `design/`.
- 2026-12-07 — Phase 1: the number is allocated on the first prompt, not at
  `SessionStart` (decision 4 amended). The start hook fires only on `/clear`,
  and the title is applied on the first prompt anyway. A `/clear` keeps its
  number by the carried title, not an id (see `01-names.md` Notes).
- 2026-12-07 — Phase 1: the code is the project's (the default product's),
  never a spec's product, so a spec switch across products cannot rename a
  session. Branch rebased onto `main` for the hub code it builds on.
- 2026-12-07 — Phase 2: the heartbeat registers per project config (a
  `when` on the hook entry), so `init`/`update` add it only in agent mode
  and turning the mode on takes an `update`. The engine's own
  `.claude/` relink check follows the same rule. The Remote Control
  measurement is a manual step on a spike, since only a person can switch
  it mid-session.
- 2026-12-07 — Follow-up surfaced: a report's manual-step rows name each
  step but leave its script in the phase file ("the scripts are in
  <file>"), here and on the online page. Every step should carry its
  commands inline, runnable one at a time or all at once with the output
  pasted back. Not in scope here.
- 2026-12-07 — Phase 2, measured: a hook's environment follows Remote
  Control mid-session (on → off seen in one session; the variable is read
  fresh per event). Decision 10 resolves to its first branch: the hub marker
  follows the switch on the next beat, and phase 3's page need not say it
  reflects how the session started.
- 2026-12-07 — Phase 3: the board JSON gains `worktree` (additive) for the
  agent join; staleness is 2h for working and a day for waiting; the
  no-agent line is said only where a project's sessions beat. The resume
  line uses the session id, not the name (see `03-hub-agents.md` Notes).
- 2026-12-07 — Completed; all phases done, tests green. The hub's Agents
  view has not yet been looked at in a browser.
