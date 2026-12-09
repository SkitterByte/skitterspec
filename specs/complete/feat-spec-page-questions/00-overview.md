---
github_identifier: "#462"
github_url: "https://github.com/SkitterByte/skitterspec/issues/462"
---

# One page per spec: questions answered and manual steps worked on it

> **Type:** Feature
> **Name:** feat-spec-page-questions (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-07
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/462
> **Area:** packages/common/src/env/{serve,review,report,runpage}.js, packages/common/src/env/ask.js (new), packages/common/src/hub/{data,page}.js, packages/common/src/cli.js, packages/common/assets/{review,skills,rules}, docs/
> **Epic:** epic-hub
> **Waits on:** feat-hub-restyle
> **Docs:** review, hub, reference

## Summary

Each spec has one page holding its summary, its review, its manual steps,
its open questions and its history. Manual steps read as a guide: one step at
a time, each script shown in full to copy, with a box to paste the result
back against the query that produced it. When a skill needs a decision part-way through, the question
appears on that page with its options. An answer given there goes back to the
waiting agent, as a review verdict does today. The hub lists every open
question.

## Problem

A review can be answered from a phone. A question cannot: it sits in a
terminal tab until someone finds it. For an unattended run that is the whole
cost of the stop. The report block's rows are already stored beside the
review, but the page shows only the latest, and there is no one place that
says what a spec has done and what it needs.

The worst served part is manual steps. A phase that stops for them says so,
and the reader is sent to a phase file to find the steps. A proof names its
query by file path, so the script has to be opened somewhere else before it
can be run, and the result has no way back except a paste into a terminal.

## Acceptance criteria

- Every open manual step of a spec is on its page as a numbered guide, in
  phase order, with each step's script shown in full and a copy control
  (proven by `node --test packages/common/test/spec-steps.test.js`).
- A proof whose `Query:` names a file shows that file's text inline, never
  only its path (proven by `spec-steps.test.js`).
- A result pasted under a script is stored against that step and that script,
  and `spec-env steps <spec> --json` returns it (proven by
  `spec-steps.test.js`).
- A step marked done on the page is ticked in the phase file by the next
  `/spec-next` or `/spec-resume`, and a posted result is written under that
  step (proven by `spec-steps.test.js` for the engine half, and the phase 5
  manual step).
- A result posted while the agent's session is waiting gets a pass or fail
  shown against that step, with no terminal input (proven by
  `spec-steps.test.js` for the wait and claim, and the phase 5 manual step).
- A step the agent adds mid-run appears on the page on the next load (proven
  by `spec-steps.test.js`).
- A spec's overview and phase files read as formatted pages on its Spec tab,
  with tables, task lists and code blocks drawn as such (proven by
  `node --test packages/common/test/spec-markdown.test.js`).
- HTML written inside a spec file appears as text and runs nothing (proven by
  `spec-markdown.test.js`).
- A spec with no manual steps shows no Steps section (proven by
  `spec-steps.test.js`).

- `spec-env ask` posts a question, and an answer POSTed to the spec's page is
  returned by `spec-env ask wait` and claimed once (proven by
  `node --test packages/common/test/ask.test.js`).
- An answer recorded from the tab closes the question on the page, and a
  later page answer is refused as already answered (proven by `ask.test.js`).
- Two answers arriving inside one wait are not chosen between (proven by
  `ask.test.js`, as the review claim's test does).
- The spec page shows Steps, Questions, Review, Summary, Spec and History, with every
  phase's report rows under History (proven by `spec-page.test.js`).
- A spec with no question shows none, and its page says nothing is open
  (proven by `spec-page.test.js`).
- The hub lists each open question under Needs you with a link to its page
  (proven by `hub-page.test.js`).

## Decisions

1. **A question is a sidecar, like a pass.** `<spec>.questions.json` sits
   beside the notes and the pending store, with the same validation: it is
   text that arrived through a browser.
2. **The agent posts, then ends its turn waiting**, under a banner, as a
   review does. Rejected: raising the terminal picker at the same time. An
   open picker blocks the turn, so a page answer could not reach the agent
   until the picker was dismissed.
3. **Both places still work.** The banner prints the question and its
   options; a reply typed in the tab is recorded with `spec-env ask answer`,
   which closes it on the page. The first answer wins and the second is
   refused, never merged.
4. **Only skill decision points are routed**: an offered unblock, a follow-up
   offer, an autonomous run's stop, and the grill's questions. Permission
   prompts and free-form questions stay in the tab. Rejected: every question,
   which nothing can enforce.
5. **An offered bypass keeps its contract.** It is still offered once, still
   recorded when raised, and the page shows the engine's label verbatim with
   Cancel (`.claude/rules/offered-unblocks.md`).
6. **The wait is the review wait's code, generalised**, with its re-arm
   handling. Phase 1 proves that before anything is built on it.
7. **The spec page is the review server's page for that spec**, grown to the
   design from `feat-hub-page` phase 1. No second server per project.
8. **History is derived**, from the report sidecar, the notes and the
   answered questions. Nothing new is stored for it.

9. **Manual steps are a guide, not a list.** The page shows every open step
   of the spec in phase order, numbered, each with what to do, where, and
   what a good result looks like. Rejected: a link to the phase file, which
   is today's behaviour in a new place.
10. **A script is always shown in full, inline, with a copy control.** That
    holds for a fenced block under a step and for a file a proof's `Query:`
    names. The path is a caption, never the content.
11. **A result goes back against the script that produced it.** A step that
    wants one carries a `Result:` line in the phase file. The page shows a
    paste box under that script and posts it to a `<spec>.steps.json`
    sidecar, keyed by phase, step and script.
12. **The page never writes the repo.** A press of Done and a posted result
    wait in the sidecar. The agent's next run ticks the step, writes the
    result under its `Result:` line (or a proof's `Actual` and `evidence/`),
    and commits it, saying the tick was the reader's. `Passed` on a proof is
    still only ever the reader's press.
13. **A result is untrusted and may be sensitive.** It is size-bounded,
    escaped and never run. The box says that a posted result is committed
    with the spec, so production data is a choice the reader makes knowingly.
14. **The authoring side changes too.** `/spec` and the format rule ask each
    manual step for where, what and the expected result, and whether a result
    is wanted back.

15. **A run stopped at manual steps waits on them, as it waits on a
    review.** A posted result or a Done press wakes the agent. It reads the
    result against the step's expected value, says on the page whether it
    passed, and shows what is next. This amends decision 12: the sidecar is
    still the only thing the page writes, but the agent picks it up at once
    while its session is alive, and on the next run only when it is not.
16. **Steps found mid-run go in the phase file, not the chat.** When the
    agent works out a new step (ask someone for a DNS record, run a check
    while waiting), it adds it under `## Manual steps` and the page shows it.
    Rejected: posting chat text to the page, which leaves the spec and the
    page disagreeing about what was done.
17. **Two more step shapes.** A step may carry a `text` block: a message to
    send to someone, shown to copy like a script, with its blanks named. A
    step may be `Waiting on:` a person; it shows as waiting, with one button
    for "this has happened", and the steps that do not depend on it stay
    open below it.

18. **The spec itself is readable on its page.** A Spec tab renders
    `00-overview.md` and each phase file as HTML, straight from the worktree
    on every request. The markdown files stay the source: portable, readable
    offline, and the only thing anyone edits. Nothing rendered is stored.
19. **The renderer is the engine's own, small and strict.** It covers what a
    spec uses: headings, paragraphs, lists and task lists, tables, fenced
    code, block quotes, links, emphasis and inline code. Raw HTML in a spec
    is shown as text, never passed through. It grows from the one the ta-da page
    already has, so there is one renderer. Rejected: a markdown dependency,
    because the engine ships none and a spec's grammar is narrow.
20. **Links between a spec's files work.** A link to `02-api.md` opens that
    phase on the page; a link out of the spec folder is shown as plain text.
21. **The design in `design/` is what is built** (handoff, 2026-12-07): the
    phone and desktop screens for questions, summary, steps and the spec.
    The page uses the stylesheet `feat-hub-restyle` ships.
22. **Tab order is Steps, Questions, Review, then a divider, then Summary,
    Spec, History.** The page opens on the first tab that needs the reader.
23. **A step is one screen on a phone, and a list beside the step on a
    desktop.** This replaces the accordion in `feat-hub-page`'s phase 1
    notes.
24. **A result is judged pass, fail or problem.** Every step that sends
    something back has "Something went wrong". It posts
    `{kind: "problem", reason, text}` through the route a result uses, with
    the same validation. A pasted error sent as an ordinary result is judged
    a problem too. A problem may come back with a replacement script, shown
    under the old one, which is marked Replaced; the step stays open.
25. **A result moves through empty, draft, sent, read, then its verdict.** A
    sent result is read-only, with "Send a new result". Earlier attempts are
    kept and shown.
26. **The spec page carries script; the hub does not.** Dependency-free, for
    Copy, Paste and drafts only. Copy copies the script exactly as written.
    Paste reads the clipboard, and is hidden where `navigator.clipboard` is
    missing (plain HTTP on the LAN). A draft lives in `localStorage`, keyed
    by spec, step and script, until sent; it does not cross devices. The
    page works with script off: the box and Send are plain form controls.
27. **A message step's blanks fill its preview as they are typed.** Copy and
    "I have sent it" stay off until every blank is filled.
28. **"Since you were here" and "here or at the desk" are sorting aids, not
    gates.** The first shows what changed since this browser last opened the
    spec, after two hours away. The second marks a step with a shell script,
    or a review over about 200 changed lines, as better at the desk.
    Everything still opens everywhere.
29. **No screenshot upload yet.** It is a new upload path and needs a size
    limit and a type check of its own; the button is left out.

## Solution overview

`env/ask.js` holds the question store and the claim, sharing the pending
store's helpers. `spec-env ask <spec> --file <q.json>`, `ask wait`,
`ask answer` and `ask --claim-since` mirror the review verbs. `serve.js`
renders the grown page and receives an answer on the route that receives a
pass. `env/steps.js` reads the open steps, their scripts and query files,
and holds the results store. The skills call `ask` at their decision points; the wording lives in
one shared file the skills point at.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | add | `spec-env ask <spec>`, `ask wait`, `ask answer`, `ask --claim-since` |
| Sidecar | add | `<spec>.questions.json` |
| Route/UI | update | spec page: Summary, Spec, Review, Steps, Questions, History |
| Route | add | GET `/<token>/<spec>/doc/<file>` on the review server |
| CLI command | add | `spec-env steps <spec> --json` |
| Sidecar | add | `<spec>.steps.json` (done presses and results) |
| Route | add | POST a step's result or done press on the review server |
| Spec format | update | a `Result:` line under a manual step |
| Route | add | POST answer on the review server |
| Skill/rule | update | decision points in the lifecycle skills; a shared `ask-wait.md` |
| Route/UI | update | hub lists open questions |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | The question store and its wait | ✅ | [01-ask-engine.md](01-ask-engine.md) |
| 2 | The spec page | ✅ | [02-spec-page.md](02-spec-page.md) |
| 3 | Skills ask through the page | ✅ | [03-skills-ask.md](03-skills-ask.md) |
| 4 | Questions on the hub | ✅ | [04-hub-questions.md](04-hub-questions.md) |
| 5 | Manual steps as a guide | ✅ | [05-manual-steps.md](05-manual-steps.md) |
| 6 | The spec as a page | ✅ | [06-spec-as-page.md](06-spec-as-page.md) |
| 7 | Steps answered while the run waits | ✅ | [07-steps-live.md](07-steps-live.md) |

## Open questions

None.

## Changelog

- 2026-12-07 — Spec created.
- 2026-12-07 — Added manual steps as a guide (decisions 9 to 14, phase 5)
  before the first verdict: scripts inline, results posted back per script.
- 2026-12-07 — Decisions 15 to 17 added from a real session (a DNS request
  to a third party, two curl checks, a result pasted into the terminal): the
  agent waits on steps and answers on the page, steps found mid-run are
  written to the phase file, and a step can be a message to send or a wait
  on a person.
- 2026-12-07 — Decisions 18 to 20 and phase 6 added: the spec's markdown
  files are rendered as pages on a Spec tab; the files stay the source.
- 2026-12-07 — Design handoff applied (decisions 21 to 29): tab order, one
  step per screen, pass / fail / problem, result states, script on the spec
  page for copy, paste and drafts, message blanks, and two sorting aids.
  Waits on `feat-hub-restyle` for the stylesheet. Screens in `design/`.
- 2026-12-08 — Phase 1: the review wait and window take the held list as a
  parameter, so `ask wait` and `--claim-since` reuse them unchanged; a tab
  answer is stored already claimed. `ask wait` has no re-show yet (phase 3).
- 2026-12-08 — Phase 2: Review stays the diff page with a tab strip; the
  other tabs are separate script-free pages, and an answer is a plain form
  post. An option may carry a note, per the design.
- 2026-12-08 — Phase 3: `ask --claim-since --all` added for a batch, since
  two answers in one window answer different questions. Decision 4 narrowed:
  a new spec's first grill has no folder and so no page, and stays in the tab.
- 2026-12-08 — Follow-up surfaced: a brand-new spec's grill cannot be answered
  from a phone, because the page needs the spec's folder; not in scope here.
- 2026-12-08 — Phase 3 passed on a phone: a page answer was claimed, and an
  autonomous run (a throwaway probe spec) stopped on an open decision, took
  the answer from the page and carried on. The phone test found the claim
  printing the options again (fixed) and the restart step missing a build.
- 2026-12-08 — Follow-up surfaced: while a spec is live, `spec-env manual`
  reads the phase file from the detached worktree, which lags the live
  checkout; not in scope here.
- 2026-12-08 — Phase 4: open questions are a new next action, `answer`,
  ranked after a waiting pass. The hub forwards an answer posted from the
  embedded spec page, its second forwarded write.
- 2026-12-08 — Phase 5 re-scoped onto `env/manual.js`, which
  `feat-manual-steps-inline` landed today with the step reader, the Steps
  panel and Copy, the run-all scripts and `--results`. Phase 5 keeps every
  phase's steps on one Steps tab, a result per script, Done from the page and
  the agent applying them. The live wait, judging a result, the problem kind,
  the page script and the `text` and `Waiting on:` shapes move to a new
  phase 7, after the spec-as-page phase.
- 2026-12-08 — Phase 5 built. The `Result:` and `Where:` lines are read in
  `env/manual.js` (`guideSteps`), which owns the `## Manual steps` grammar,
  rather than `env/phases.js`, which owns the proof's. They are bullets
  nested under the step (`- Where:`, `- Result:`), because the tracker's
  parser keeps a task's nested bullets on the ticket and drops a loose
  paragraph; the step's words and sync-core's twin are unchanged. A result
  written back is a `- Sent from the page` bullet and a ```result block,
  never a script. While a spec is live, `resolveSpecWithWorktree` now reads
  the primary checkout rather than the detached worktree, which fixes the
  first follow-up recorded on 2026-12-08. The steps open the page only when a phase in progress has
  every task built; steps in later phases are listed but do not take the
  first tab from a review or a question.
- 2026-12-09 — Phase 5 tried on the phone. Three fixes came out of it: each
  index row now says what it opens onto ("sql script · send its result · tap
  to open") and ends in a chevron; `steps --apply` re-reads the store before
  writing it back, so a press landing mid-apply is kept; and the step screen's
  grid column no longer grows to its longest script line, which pushed the
  page and the Passed button past a phone's right edge.
- 2026-12-09 — Phase 6 built. The ta-da renderer moved to `env/markdown.js`
  and grew lists nested by indent (so a step's script and `Result:` stay
  inside its step), task lists, tables, fences, quotes, rules and links; a
  quote of `**Key:**` lines is drawn as a definition table. On a phone the
  file list is a `<details>` under the file's name, not a separate screen, so
  it works with script off. An empty phase file is listed by its slug.
- 2026-12-09 — Phase 7 built and tried on the phone: a result sent from the
  Steps tab woke the waiting run, was judged fail then pass on the page, and a
  problem was read and answered there, all written back into the phase file.
  The try found two server faults, both fixed with tests: a form post kept
  only five fields, so a problem's reason and a message's blanks were
  dropped; and a refused form post was drawn at its POST address, where every
  relative link and form resolved a folder too deep (the reader's 404). A
  refusal now redirects to the page's own address with the message.
- 2026-12-09 — Completed; all phases done, tests green.
