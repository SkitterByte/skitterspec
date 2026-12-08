---
github_issue_id: "#482"
---

# Phase 2 — Steps on the review page and the hub ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a phase stopped at its manual steps shows them, with copy buttons on
each block and on each run-all script, on its review page and on the hub's
spec page.

## Tasks

- [x] Review page: a Steps panel under the `manual` button set, rendered from
      `manualSteps`. Each block gets a copy button, plus "Copy sh script" and
      "Copy PowerShell script"
- [x] Hub spec item page: the same panel for a row whose phase has open
      steps. Nothing is shown for a spec without them
- [x] Share the panel's HTML between the two, so they cannot drift
- [x] Tests: render tests for both pages, plus a stays-silent test (no
      section means no panel)
- [x] Update `docs/review.html` and `docs/hub.html` and stamp them; run
      `pnpm build && pnpm test`, green

## Notes

- The panel is one server-rendered function, `stepsPanelHtml` in
  `env/manual.js`. The review page splices it in ahead of the report
  (`pageHeadFor`, on the `manual` set only), and the hub puts it in a Steps
  item's body. Each page wires the `data-copy` buttons with its own copy
  script.
- The hub reads a Steps row's steps from its worktree on every request
  (`stepsForRow`), and draws them only when the project's page is not being
  served. When it is served, the framed page already shows the same panel.
- Not yet looked at in a browser: no spec has open steps to render right now.
