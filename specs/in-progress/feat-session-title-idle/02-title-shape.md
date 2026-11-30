---
github_issue_id: "#382"
---

# Phase 2 — State-first shape, `.` hand-back 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** the engine answers the state-first shapes on a prompt and `.`
hands a session back, proven by engine and hook tests. The colour is phase 3;
`✅`/`➖` are phase 4.

## Tasks

- [x] `titleFor`: state first, `🔄 <n>/<total> <spec> · <project>`; a spec with
      no phases `<spec> · <project>`; outside a spec `<label> · <project>`;
      and a `finished` input for phase 4, `✅`/`➖ <spec> · <project>`
      (decisions 1–3, 9). The project name stays at the end here; phase 3
      swaps it for the colour
- [x] Treat a current title of `.` as the default, not a hand rename
      (decision 6)
- [x] Tests: each shape; an old-shape hook title is replaced on the next
      prompt; `.` hands back; another hand rename is still left alone; off
      and no engine stay silent
- [x] Update `docs/reference.html` for the new shapes and run
      `node scripts/docs-freshness.js verify reference`
- [x] Run `pnpm build`, `pnpm relink` (commit `.claude/` with the change) and
      `pnpm test` — green before the phase is done

## Manual steps

- [ ] In a fresh session in this worktree, check the phone list shows
      `🔄 1/4 feat-session-title-idle…` after one prompt

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/session-title-idle && claude --remote-control
  ```

- [ ] `/rename .`, check the list shows `.`, send a prompt, and check it is
      retitled from that prompt
