---
github_issue_id: "#475"
---

# Phase 2 — The hub in the design 🔄

> Spec: [00-overview.md](00-overview.md)
> **Blocked on:** manual: the design is having another look at the hub's phone layout and at the flow between the hub, review and spec pages; the revised handoff is expected in `tmp/hub-design/` of the primary checkout
> **Proven by:** Reuben saying the revised design is back

**Goal:** the hub's three views are drawn as designed on phone and desktop,
proven by `hub-page.test.js` and a look at both widths.

## Tasks

- [x] Rewrite `hub/page.js` to the design's markup for By status
      (`design/pages/PHubStatus.html`, `DHubStatus.html`): tile, session
      badge slot, spec, line, age
- [x] Add the desktop detail pane, chosen by `?row=`, with the row's detail
      and its link; no answer controls
- [x] Draw By project as the matrix on desktop and stacked on phone
      (`DHubProject.html`, `PHubProject.html`)
- [x] Draw the Day view (`DHubDay.html`, `PHubDay.html`) with its own read
      time
- [x] Keep Ready to start, closed, after Done today; keep every cannot-tell
      state, drawn with the design's `state` component (`PNothing.html`)
- [x] Update `hub-page.test.js` for the new markup; the escaping, no-script
      and stays-silent tests keep their meaning
- [x] Update `docs/hub.html` and run
      `node scripts/docs-freshness.js verify hub`
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

- [ ] Open the hub on a desktop browser and on the phone, in light and dark,
      and compare each view with its drawing in `design/pages/`

## Notes

What is built, against the drawings:

- **Status** is the design's three columns at 760px and wider (Needs you
  box, detail pane, the quieter groups) and one column below it. A Needs you
  row opens the pane; the pane's button opens the spec's page. Below 760px
  there is no pane: the box is drawn a second time with rows that open the
  spec's page directly, as the phone drawing has it, and the header's pill
  is hidden because the box already says it. (Changed after the first look
  on a phone, where the pane repeated the row above it.)
- **Projects** is the matrix on a wide screen and a list per project on a
  narrow one. Both are in the page and chosen by width. The matrix's first
  column is widened inline, because it holds a project name until sessions
  carry a code.
- **Day** shows where each project was left and what is in the way, with its
  own read time.

What the drawings show that is not built here, and where it belongs:

- **The phone's bottom bar.** The header and its three links are used at
  every width. The stylesheet has the bar's look but not its placement.
- **Session numbers, the Remote Control chip, the Agents column and "last
  seen"**: `feat-agent-names`. The badge slot is drawn hollow, holding the
  project.
- **Ages and "longest wait"**: the board carries no times. They arrive with
  the heartbeat in `feat-agent-names`.
- **"You can do from here" and "Better at the desk"**: needs to know what a
  row's step is, which the spec page learns in `feat-spec-page-questions`.
- **The pane's answer buttons and note field, and Next for you**:
  `feat-hub-verdicts`.
- **Start here, Standup and Overnight on the Day view.** The to-do digest
  has no ordering advice, no standup and no event times; the standup is
  written by `/spec-todo`, not by the engine.
- **The phase bar** is drawn only where the board's text says "phase N of
  M".

## Where this was left (2026-12-07)

Everything is committed; the tree is clean. To pick up: `/spec-resume
feat-hub-restyle <what happened>`.

- **Open step**: the manual step above. Reuben looked on a phone once and
  found it "ok for now" but not easy to follow, and the hub, review and spec
  pages disjointed. Two things from that look were fixed (`649db1f6`: no
  pane and no repeated pill below 760px). It has not been checked on a
  desktop or in light theme by a person.
- **Offered, not yet answered**: (1) give hub rows plain sentences in place
  of the board's shorthand ("7 of 7 ✅ · clean"), here, before completing;
  (2) add a restyle of the review tab to `feat-spec-page-questions`, which
  today embeds the old diff page unchanged. Neither is in any spec.
- **When the revised design arrives**: read its `HANDOFF.md`, copy the hub
  screens over `design/` here, and compare with what is built. Screens for
  other pages go to the specs that own them, as last time (session numbers
  `feat-agent-names`, spec page `feat-spec-page-questions`, inline answers
  `feat-hub-verdicts`), each in its own worktree and commit.
- **The running hub** was started from this worktree
  (`node packages/common/bin/skitterspec.js hub start`). It keeps the code it
  started with: after any change to `packages/common/src/hub/`, run `hub
  stop` then `hub start`. If this worktree is removed while it runs, stop it
  first and start it from the primary checkout once this has landed.
- **Not specced, raised more than once**: `status --board --all-projects`
  takes 26s and `todo --all-projects` 249s on this machine; the hub does not
  notice a newer engine and restart itself, as the review server does.
- **The other members** (`feat-agent-names`, `feat-spec-page-questions`,
  `feat-hub-verdicts`) and `epic-hub` are amended to the first handoff and
  committed on their own branches, in their own worktrees. None is pushed.
