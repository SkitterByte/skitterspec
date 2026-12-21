---
github_issue_id: "#663"
---

# Phase 5 — Waiting, and Start work / New idea ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** Waiting shows what isn't moving on purpose and is where new work
starts. Start work and New idea open over any view, and a new idea reaches
the project through its host. Proven by `hub-views.test.js` (waiting, start)
and `hub-idea-add.test.js`.

Reference: `design/Waiting.dc.html`, `design/Start.dc.html`.

## Tasks

- [ ] Add `views/waiting.js`: Parked (what it waits on, when it asks next,
      what ends it), Not started (ready with a free-slot note, or blocked
      behind a named spec), Ideas (with Turn into a spec, the existing
      `spec` verb), Done today, and each epic with its members and what
      unblocks the most (from `epic status`). A list that couldn't be read
      says so, never "none".
- [ ] Start work (`s`, or Start on a card): a panel with supervised or
      autonomous and how it ends (pause, push, PR), sent as the existing
      `start` verb's run flags. It says whether a slot is free or it will
      queue, and warns when the 5h window is over 80% used. A refusal shows
      the host's own words and that nothing started.
- [ ] Hand to a terminal: the existing assign, listing that project's tabs
      as idle and listening, busy, or not listening with the
      `/spec-resume <spec>` line to type.
- [ ] New idea (`i`): one line and a project picker. Add host verb `idea` in
      `host/verbs.js` that runs `skitterspec idea add <text>` in the project
      (no session, no prompt) and add `POST /_idea/<project>` to the hub,
      forwarded like a verb. "Save and turn into a spec" sends `idea`, then
      `spec` on the new id.
- [ ] Tests: `hub-idea-add.test.js` (the route forwards to the host, the
      host runs `idea add`, the hub writes nothing; a refusal comes back in
      the host's words; empty text is refused); waiting and start cases in
      `hub-views.test.js`. `pnpm build && pnpm test` green.
