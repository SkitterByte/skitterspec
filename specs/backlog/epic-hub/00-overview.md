---
github_identifier: "#453"
github_url: "https://github.com/SkitterByte/skitterspec/issues/453"
---

# The hub: one page for everything in flight

> **Type:** Epic
> **Name:** epic-hub (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-07
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/453
> **Area:** packages/common/src/hub/, packages/common/src/env/{serve,review,report,title,inflight,board}.js, packages/common/src/tada/, packages/common/src/cli.js, packages/common/assets/{hooks,skills,rules,review}
> **Lanes:** 2
> **Docs:** none: an epic holds no code; each member names its own pages

## Summary

One page per machine shows every spec in flight across projects: what needs
you, what is running, what is waiting and what was done. Each spec has one
page for its summary, review, manual steps, questions and history. Manual
steps are a guide with each script inline and a place to paste its result. Sessions carry a fixed
agent name, so a row on the hub says which tab to go to. The hub never drives
a terminal.

## Problem

Work is spread across terminal tabs. Tab titles follow the spec, and drift
after `/clear` or a spec switch. Autonomous runs made it worse: the reader
has to remember which tabs may need a look. The pieces exist but are apart:
`status --board` is terminal text, `/spec-todo` is run by hand, and each
project's review server has its own link that changes on restart. There is no
single place to open in the morning.

Earlier attempts at a web surface stopped at starting clients and driving
terminals. This one does neither.

## Decisions

1. **The hub shows and takes answers. It never drives a terminal.** No
   starting sessions, no typing into one, no permission prompts. Those stay in
   the tab, and the hub names the tab. Rejected: a web client, which is what
   stalled every earlier attempt.
2. **One machine-level server**, with a link that survives restarts so it can
   be bookmarked. Rejected: a route on each project's review server, whose
   link depends on which project is up.
3. **The hub links out before it writes.** Members 1 to 3 add no write route
   to the hub; verdicts and answers are given on the project's own pages.
   Member 4 adds the inline write path last, once the read side is trusted.
4. **Session names are opt-in**, as project code plus number (`SKS 1`).
   Spec-following titles stay the default for projects not using the hub.
5. **Questions reuse the review wait.** A skill's decision point is posted to
   the page and stays answerable in the tab; the first answer wins.
6. **Order.** The hub page comes first: its phase 1 design covers every page
   the later members build, and the others add to its server and page. Agent
   names and questions touch different files, so they can run side by side
   once it lands. Inline verdicts come last (decision 3).
7. **A full design came back after `feat-hub-page` was built** (2026-12-07).
   It lands once, in `feat-hub-restyle`, straight after `feat-hub-page`;
   session numbers and the spec page wait on it, and each spec holds the
   screens it owns in its own `design/` folder.

## Solution overview

Its progress is its members':

- `feat-hub-page`: design pass, the hub server, and the read-only hub.
- `feat-hub-restyle`: the agreed design and its stylesheet, phone and
  desktop. Every member after it builds on that stylesheet.
- `feat-agent-names`: fixed session names and a heartbeat the hub reads.
- `feat-spec-page-questions`: one page per spec, with questions answered and
  manual steps worked there.
- `feat-hub-verdicts`: verdicts and answers given on the hub itself.

## Open questions

None.

## Changelog

- 2026-12-07 — Epic created.
- 2026-12-07 — `feat-hub-restyle` added and the order changed (decision 7)
  after the design handoff; session names became numbers.
