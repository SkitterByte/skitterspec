---
github_issue_id: "#482"
---

# Phase 2 — Steps on the review page and the hub ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a phase stopped at its manual steps shows them, with copy buttons on
each block and on each run-all script, on its review page and on the hub's
spec page.

## Tasks

- [ ] Review page: a Steps panel under the `manual` button set, rendered from
      `manualSteps`. Each block gets a copy button, plus "Copy sh script" and
      "Copy PowerShell script"
- [ ] Hub spec item page: the same panel for a row whose phase has open
      steps. Nothing is shown for a spec without them
- [ ] Share the panel's HTML between the two, so they cannot drift
- [ ] Tests: render tests for both pages, plus a stays-silent test (no
      section means no panel)
- [ ] Update `docs/review.html` and `docs/hub.html` and stamp them; run
      `pnpm build && pnpm test`, green
