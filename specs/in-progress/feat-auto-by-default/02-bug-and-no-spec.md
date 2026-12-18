---
github_issue_id: "#649"
---

# Phase 2 — `/spec-bug` and `/no-spec` follow auto, and their end page is `run-end` ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** under auto, a bug fix or a no-spec change makes one stop, its final
page, and the eval classes that stop as needed.

## Tasks

- [ ] `/spec-bug` and `/no-spec`: resolve the mode with `resolveRun` (flags
      `--auto`/`--supervised`, then the header, then the config). Under auto,
      ask nothing between red→green and the final page. Run the independent
      reviewer before rendering, as the auto review gate does
- [ ] Under auto, title their final report as a paused run end
      (`✅ **… paused for the final review**`), so the transcript's `paused`
      signal sees it
- [ ] Eval: add a `bug-green` scenario (a red test, a fix, a final page) that
      expects 0 avoidable and 1 `run-end`. Add a stays-silent case to
      `eval-classify.test.js`: a supervised bug's mid-run green review is still
      `verdict-on-green`
- [ ] Update `docs/reference.html` for the two skills' auto behaviour, then
      `node scripts/docs-freshness.js verify reference`
- [ ] Tests: asset tests for both skills' auto wording, `eval-run.test.js` on
      `bug-green`, `eval-classify.test.js`. `pnpm build && pnpm test` green

## Self-checks

- [ ] A stub bug run under auto stops once, and that stop is needed

  ```sh
  pnpm exec skitterspec eval run bug-green --claude scripts/stub-claude.cjs --json
  ```

  - Expect: `json stops.avoidable = 0`
