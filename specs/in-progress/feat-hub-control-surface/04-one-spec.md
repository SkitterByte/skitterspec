---
github_issue_id: "#662"
---

# Phase 4 — One spec: phases, mode, steer ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `/spec/<project>/<spec>` shows a spec's phases, its live agent,
what comes next and every way to steer it. Proven by `hub-views.test.js`
(spec cases).

Reference: `design/Spec.dc.html`.

## Tasks

- [ ] Add `views/spec.js`: header (project, kind, epic with progress, state
      with "proven Ns ago", branch and commits), the one-line summary, a
      "Next:" sentence (from the board's next action), and the phase list
      (done with its snapshot link, now with tasks ticked and last actions,
      to do, and a phase with manual steps flagged as where the run will
      stop).
- [ ] Mode: show supervised/autonomous and how the run ends. Switch it only
      where the project's server already offers the auto toggle, forwarded
      as today; otherwise show it read-only with the `/spec-auto` command.
- [ ] Agent and steer rail: the agent's card, the message box (existing
      route) with the last message and when it was picked up, Pause after
      this phase, Stop now, Resume. No park form (out of scope, decision 3).
- [ ] Links to the spec's own tabs where its page is served (Spec, History,
      Reviews).
- [ ] Every spec name across the views links here; `?row=` for a spec that
      needs nothing opens here.
- [ ] Tests: spec cases in `hub-views.test.js` (running, waiting on you,
      not started, complete, no agent, page not served).
      `pnpm build && pnpm test` green.
