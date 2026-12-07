---
github_issue_id: "#477"
---

# Phase 4 — The shell and four places ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** the hub is drawn as the second design: Now, Today, Parked and
Projects, one card, sidebar or bottom bar by width, proven by
`hub-page.test.js` and a look at both widths.

## Tasks

- [ ] Copy `design/tokens.css` and `design/hub.css` to
      `packages/common/assets/hub/`, flattening the overrides in `hub.css`
      and checking each screen still renders as drawn
- [ ] Rewrite `hub/page.js` to the shell: `class="hub c"`, sidebar and
      bottom bar both rendered, one card component (project badge right,
      agent slot under it, empty until `feat-agent-names`)
- [ ] Now (`NNow`, `NPNow`): Needs you oldest first where a time exists,
      Running by project; each row's action type as drawn on `NActions`
- [ ] Today (`NToday`, `NPToday`) with its own read time; no Standup or
      Start here blocks
- [ ] Parked (`NParked`, `NPParked`): every parked spec, due ones included
- [ ] Projects (`NBoard`, `NPProjects`, `NPProject`): all five groups as
      columns on a desktop, folding on a phone
- [ ] Rows with no agent show their start command (`NReady`); cannot-tell
      states as `NCannot`, `NPNothing`
- [ ] Page title carries the count, `(9) Now`; groups are `details`
- [ ] Remove phase 2's Status, matrix and Day markup and their routes,
      redirecting old addresses to their new place
- [ ] Update `hub-page.test.js`, `hub-style.test.js` (the body class);
      escaping, no-script and stays-silent tests keep their meaning
- [ ] Update `docs/hub.html`; `node scripts/docs-freshness.js verify hub`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

- [ ] Open the hub on a desktop browser and on the phone, in light and dark,
      and compare Now, Today, Parked and a project with their drawings in
      `design/pages/`
