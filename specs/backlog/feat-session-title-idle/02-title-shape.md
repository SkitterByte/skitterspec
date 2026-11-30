---
github_issue_id: "#382"
---

# Phase 2 — State-first shape, finished state, `.` hand-back ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the engine answers the new shapes on a prompt, proven by engine and
hook tests. Whether `✅` arrives early is phase 3's job.

## Tasks

- [ ] `titleFor`: state first, `🔄 <n>/<total> <spec> · <project>`; a spec with
      no phases `<spec> · <project>`; outside a spec `<label> · <project>`;
      finished `✅`/`➖ <spec> · <project>` (decisions 1–3, 9). The project
      name stays at the end here; phase 3 swaps it for the colour
- [ ] `sessionTitle`: keep `lastSpec` in the record; in no spec, read that
      spec's bucket (`complete`/`cancelled`) or, if it was specless, whether
      its worktree still exists (decision 4)
- [ ] Reset the label on the first prompt outside a spec after a finished
      state (decision 5)
- [ ] Treat a current title of `.` as the default, not a hand rename
      (decision 6)
- [ ] Tests: each shape; an old-shape hook title is replaced on the next
      prompt; `✅` and `➖` from the bucket; specless gone → `✅`; the label
      resets after a finish; `.` hands back; another hand rename is still
      left alone; off and no engine stay silent
- [ ] Update `docs/reference.html` for the new shapes and run
      `node scripts/docs-freshness.js verify reference`
- [ ] Run `pnpm build`, `pnpm relink` (commit `.claude/` with the change) and
      `pnpm test` — green before the phase is done

## Manual steps

- [ ] In a fresh session in this worktree, check the phone list shows
      `🔄 <n>/<total> feat-session-title-idle…` after one prompt
- [ ] `/rename .`, check the list shows `.`, send a prompt, and check it is
      retitled from that prompt
