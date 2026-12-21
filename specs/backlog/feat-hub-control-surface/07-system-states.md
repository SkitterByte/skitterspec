---
github_issue_id: "#665"
---

# Phase 7 — System and every state ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** System answers "can I trust what the other screens say?", and every
view draws the empty, partial, stale, cannot-tell, failed and relay-queued
states the canvas defines. Proven by `hub-views.test.js` (system and state
cases).

Reference: `design/System.dc.html`, `design/States.dc.html`.

## Tasks

- [ ] Add `views/system.js`: self-test (last result, when, version, what it
      waited for and the `skitterspec canary status` line on a failure, a
      Run again button only if the hub already runs the canary on a
      schedule; otherwise the command to copy), plan limits with reset
      times, live feed per project (last read, runner up / not started /
      cannot tell), machines (this one, relay ones with last seen and queued
      answers), and access (this machine, tailnet, LAN password set or not,
      relay on or off). The restart and start commands are real ones
      (`skitterspec restart`, `skitterspec up`), not placeholders.
- [ ] States, across every view:
  - proven empty: what was read and when, and that you can close the page;
  - first read after a restart: "At least N", the projects still reading,
    rows usable as they arrive, never 0 while reading;
  - lost feed: rows greyed with their age frozen, the banner, and after 2
    minutes the restart command;
  - one project unreadable: "N need you, and <project> cannot be read, so
    there may be more", dashed row, title "N+";
  - board unreadable: one banner, no empty groups;
  - through the relay with the laptop asleep: answers shown as queued with
    "delivers when <machine> is back".
- [ ] Usage that can't be read draws dashed, empty bars with "cannot tell ·
      last read <time>", never 0%.
- [ ] Tests: system and state cases in `hub-views.test.js`, one per state
      above, each asserting the absent thing is not drawn as empty or zero
      (`.claude/rules/negative-checks.md`, rule 3). `pnpm build && pnpm test`
      green.
