---
github_issue_id: "#477"
---

# Phase 4 — The shell and four places 🔄

> Spec: [00-overview.md](00-overview.md)

**Goal:** the hub is drawn as the second design: Now, Today, Parked and
Projects, one card, sidebar or bottom bar by width, proven by
`hub-page.test.js` and a look at both widths.

## Tasks

- [x] Copy `design/tokens.css` and `design/hub.css` to
      `packages/common/assets/hub/`, flattening the overrides in `hub.css`
      and checking each screen still renders as drawn
- [x] Rewrite `hub/page.js` to the shell: `class="hub c"`, sidebar and
      bottom bar both rendered, one card component (project badge right,
      agent slot under it, empty until `feat-agent-names`)
- [x] Now (`NNow`, `NPNow`): Needs you oldest first where a time exists,
      Running by project; each row's action type as drawn on `NActions`
- [x] Today (`NToday`, `NPToday`) with its own read time; no Standup or
      Start here blocks
- [x] Parked (`NParked`, `NPParked`): every parked spec, due ones included
- [x] Projects (`NBoard`, `NPProjects`, `NPProject`): all five groups as
      columns on a desktop, folding on a phone
- [x] Rows with no agent show their start command (`NReady`); cannot-tell
      states as `NCannot`, `NPNothing`
- [x] Page title carries the count, `(9) Now`; groups are `details`
- [x] Remove phase 2's Status, matrix and Day markup and their routes,
      redirecting old addresses to their new place
- [x] Update `hub-page.test.js`, `hub-style.test.js` (the body class);
      escaping, no-script and stays-silent tests keep their meaning
- [x] Update `docs/hub.html`; `node scripts/docs-freshness.js verify hub`
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

- [ ] Open the hub on a desktop browser and on the phone, in light and dark,
      and compare Now, Today, Parked and a project with their drawings in
      `design/pages/`

## Notes

- `hub.css` is the design's, with its overrides folded into the first rule
  (`.kb`, `.cd`, `.r .tt`) and the frame added: the sidebar and the bottom
  bar are chosen at 760px, and on a phone an opened item takes the list's
  place (`main.app.open`), with a way back.
- Now opens an item at `?row=`; the item shows the type and sentence, a
  button to the spec's page where its review server is up, and the start
  line. No Copy button: it needs script, which the hub does not have yet.
- `?view=project` answers 301 to `?view=projects`; `_day` is Today.
- Not drawn, as the handoff says: ages, agent numbers and Remote Control
  (`feat-agent-names`); Standup and Start here on Today (not in the digest);
  products under a project in the sidebar (the board carries none).
