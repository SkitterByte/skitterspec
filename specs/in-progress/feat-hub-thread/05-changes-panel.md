---
github_issue_id: "#572"
---

# Phase 5 — The changes panel beside the thread ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a changes button in the reply box on every turn opens the diff beside the thread, and the verdict stays in the reply box (screen 3).

## Tasks

- [ ] Add the changes button to the reply box: `± 10 files +308 −21`, or `Changes` with no counts yet; pressed while open
- [ ] Render the panel from the diff page's parts: header (Changes, branch, uncommitted/committed, counts), Phase N / Whole spec toggle, close
- [ ] Fold checks to one line (`✓ Checks passed · pnpm build && pnpm test · 6103 passed, 2 skipped`)
- [ ] File list grouped by folder, spec bookkeeping files folded to one line; diff on the right; `j`/`k` next file
- [ ] Line notes made in the panel ride with the Request changes reply (decision 8)
- [ ] Layout: thread and panel share the width about 1 : 1.5; in the hub the list hides while it is open (the framed page tells the hub)
- [ ] The report table's Changes row opens the panel
- [ ] Drop the diff page's own verdict bar where it is the panel: the verdict is the reply box's chips
- [ ] Add `thread-changes.test.js`: button on every turn, counts, bookkeeping folded, line notes sent with Request changes, escaping of file names and diff text
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done.
