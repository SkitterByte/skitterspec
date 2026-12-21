---
github_issue_id: "#660"
---

# Phase 2 — Needs you: queue, open item, running rail ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the home is three columns: the queue across every project, longest
wait first; the oldest item open in the middle with its one action; a quiet
running rail on the right. Proven by `hub-needs-view.test.js`.

Reference: `design/Main.dc.html`, `design/Kinds.dc.html` (each need's
headline, sentence and one action), `design/Hands.dc.html` (manual steps with
results).

## Tasks

- [ ] Add `views/needs.js`. Queue rows come from the model's needs (today's
      `needsEntries`): kind headline ("Give a verdict", "Answer a question",
      "Allow or refuse", "Do 3 manual steps", "Sign off a proof", "A wait is
      due", "Read a new spec", "Open the pull request", "A run stopped",
      "Your answer was not delivered", "Pick up"), wait age, spec, project
      chip and one sentence. Order and ageing stay as `needsEntries` does
      them now.
- [ ] The open item (`?row=`, else the oldest) shows a headline sentence,
      the facts behind it, and one primary action, using the controls the
      hub already forwards: verdict buttons, question answer, step result
      form, Check answers (Yes / Ask later / Stop asking), verbs (Resume,
      Complete, Open PR), Pick up, and the not-delivered reasons. Where the
      project's page is served, embed it below as today.
- [ ] Manual steps open as the *Hands* board shows: one step at a time,
      each script copyable, its `Result:` box and the "What happened?"
      choice, sent through the existing step route. Steps already sent show
      what came back.
- [ ] After an action, the next item opens (a `next=` on the redirect), and
      the item says which one comes next.
- [ ] Running rail: per project, slots in use of `host.maxSessions`, each
      working agent's last action, age and context, queued specs, "in
      progress with nobody on it", an idle project's "runner not started
      yet, that is normal", and a cannot-tell project as last read.
- [ ] Empty queue: "Nothing needs you", with how many projects were read and
      when. Never drawn while a project is still being read or unreadable
      (that is phase 7's state, stubbed here as "at least N").
- [ ] Tests: new `hub-needs-view.test.js` over a fixture model with one of
      each need kind: order, headline, the one action's form target, next
      item, rail groups, empty and partial reads. `pnpm build && pnpm test`
      green.
