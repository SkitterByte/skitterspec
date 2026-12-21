---
github_issue_id: "#661"
---

# Phase 3 — Running: three groups, agent panel, stop cause ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** Running sorts every agent into working, worth a look, and in
progress with nobody on it. Each row says what it means and the smallest
safe thing to do, and a stopped run says why it stopped. Proven by
`hub-views.test.js` (running cases) and `hub-stop-cause.test.js`.

Reference: `design/Running.dc.html`, the runbook's *Is it stuck?* table
(`docs/runbook.html`).

## Tasks

- [ ] Add `views/running.js`: three tables (Spec, Agent, Phase, Doing now,
      Context, What to do) from the model's agents and host sessions.
      *Working*: working agents and queued specs ("starts when a slot
      frees"). *Worth a look*: an agent working whose last tool is old,
      context at 60%+ or compacting. *Nobody on it*: stopped early,
      interrupted, gone, held by Stop, cannot tell. A project whose host is
      not started gets one quiet line.
- [ ] Each row's action is an existing control: Resume / Resume on auto,
      Pause after this phase, Stop now, the `claude --resume` line for a
      gone tab, Resume as hosted. No delete, reset or cancel anywhere.
- [ ] Side panel for the selected agent (`?agent=`): its last steps (from
      the activity the agent page shows today), steer box (the existing
      message route), Pause after this phase, Stop now with its "keeps
      everything" line.
- [ ] `/agent/<project>/<name>` renders this view with that agent selected,
      keeping what the agent page showed: who it is, spec, phase, state,
      context, session id, machine, and the Gone state with both resume
      lines. Retire `agentpage.js`'s own layout.
- [ ] Stop cause: in `host/server.js`, give each stalled/failed session a
      `cause: { kind: 'usage-limit' | 'error' | 'turn-ended', text }` sorted
      from `stallReason`'s input (`lastResult`, `lastError`). Keep `reason`
      as it is. The row shows the cause in words, and for a usage limit adds
      "wait for the 5h reset (<time>) before resuming" when the reset time is
      known.
- [ ] Tests: `hub-stop-cause.test.js` (each kind, an unknown result stays
      "turn-ended" with its raw text, never dropped); running cases in
      `hub-views.test.js` for each group and the agent-page route.
      `pnpm build && pnpm test` green.
