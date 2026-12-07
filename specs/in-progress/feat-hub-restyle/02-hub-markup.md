---
github_issue_id: "#475"
---

# Phase 2 — The hub in the design ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** the hub's three views are drawn as designed on phone and desktop,
proven by `hub-page.test.js` and a look at both widths.

## Tasks

- [ ] Rewrite `hub/page.js` to the design's markup for By status
      (`design/pages/PHubStatus.html`, `DHubStatus.html`): tile, session
      badge slot, spec, line, age
- [ ] Add the desktop detail pane, chosen by `?row=`, with the row's detail
      and its link; no answer controls
- [ ] Draw By project as the matrix on desktop and stacked on phone
      (`DHubProject.html`, `PHubProject.html`)
- [ ] Draw the Day view (`DHubDay.html`, `PHubDay.html`) with its own read
      time
- [ ] Keep Ready to start, closed, after Done today; keep every cannot-tell
      state, drawn with the design's `state` component (`PNothing.html`)
- [ ] Update `hub-page.test.js` for the new markup; the escaping, no-script
      and stays-silent tests keep their meaning
- [ ] Update `docs/hub.html` and run
      `node scripts/docs-freshness.js verify hub`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

- [ ] Open the hub on a desktop browser and on the phone, in light and dark,
      and compare each view with its drawing in `design/pages/`
