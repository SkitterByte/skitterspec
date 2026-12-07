---
github_identifier: "#473"
github_url: "https://github.com/SkitterByte/skitterspec/issues/473"
---

# The hub in its agreed design, on phone and desktop

> **Type:** Feature
> **Name:** feat-hub-restyle (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-07
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/473
> **Area:** packages/common/assets/hub/, packages/common/src/hub/{page,server,data,state}.js, packages/common/src/env/inflight.js, docs/hub.html
> **Epic:** epic-hub
> **Waits on:** feat-hub-page
> **Docs:** hub, reference

## Summary

The hub takes the design agreed after it was first built, in its second
round: one list and one open item, the same everywhere, like email. Four
places (Now, Today, Parked, Projects) in a sidebar on a desktop and a bar at
the foot of a phone; one card on every page; each Needs you row named by one
of eight action types; and a spec's own pages shown inside the hub's shell.

## Problem

`feat-hub-page` shipped a one-column page drawn from a first-pass mock-up. A
full design came back afterwards: a token set, one stylesheet, and phone and
desktop screens for every page in the epic. The three specs still to build
all draw on that stylesheet, so it has to land once, first, in one place.
On a desktop the built page is a phone column in the middle of a wide screen.
Phase 2 drew the first design; a second round (2026-12-07) found it too
bold, repetitive, and three different looks across the hub, review and spec
pages, which live on different servers.

## Acceptance criteria

- The hub page links one stylesheet, served by the hub, and carries
  `class="hub c"` on its body (proven by `hub-page.test.js`).
- Every token is defined on bare `:root` before any theme block, the
  neutrals and blue equal the review page's in both themes, and the one
  breakpoint is 760px (proven by `hub-style.test.js`).
- Every board row carries its group (Needs you, Running, Parked, Backlog,
  Done today) and every Needs you row exactly one action type; an unknown
  verb is Needs you, as Look (proven by `env-board.test.js`).
- Every row carries a full start command: folder, `claude`, slash command
  (proven by `env-board.test.js`).
- The hub draws Now, Today, Parked and a project board, with the sidebar and
  the bottom bar both rendered and chosen by width, and the count in the
  page title (proven by `hub-page.test.js` and phase 4's manual step).
- A spec's pages from its project's review server open inside the hub's
  shell, at the hub's address; a project server that cannot be reached is
  drawn as cannot tell, never as empty (proven by `hub-server.test.js`).
- A verdict pressed on a spec's page inside the hub is forwarded to the
  project's server untouched (proven by `hub-forward.test.js`).
- Check's Ask later and Yes are kept in the hub's own state; the hub
  accepts no other write (proven by `hub-server.test.js`).
- Today shows its own read time, separate from the board's (proven by
  `hub-page.test.js`).

## Decisions

1. **The design is `design/` in this folder**, copied from the second
   handoff (`hub-design-2.zip`, 2026-12-07): `tokens.css`, `hub.css`,
   `HANDOFF.md` and the `N…`/`NP…` screens. The pages are drawings with
   invented data. Markup and class names are taken from them; they are never
   shipped. `hub.css` was generated with later rules overriding earlier
   ones: flatten it as it is copied.
2. **The stylesheet ships as an asset and is served, not inlined.**
   `packages/common/assets/hub/{tokens,hub}.css`, served at
   `/<token>/_hub.css` as one file. Rejected: keeping the CSS in `page.js`.
3. **One shell, served by the hub.** The hub fetches a spec's pages from its
   project's review server and shows them inside its own shell: one address,
   one look. Writes still go to the project's server: the page's own
   verdict POST is forwarded untouched (brought forward from
   `feat-hub-verdicts` decision 1, 2026-12-07). Rejected: the same shell on both servers, linked
   across, because the address changes on every open. (Settled 2026-12-07.)
4. **Four places: Now, Today, Parked, Projects.** They replace phase 2's
   Status, Projects matrix and Day. Sidebar and bottom bar are separate
   markup, both rendered, chosen at 760px.
5. **The action type is the engine's, not the page's.** `inflight.js` puts
   it on each Needs you row (`question`, `review`, `steps`, `pickup`,
   `continue`, `complete`, `check`, `look`), so the page maps no verbs.
   `start` and `blocked` move to Backlog, `held` and `parked` to Parked.
   `question` and `steps` have no verb yet and are reserved.
6. **The hub keeps its own state** in `~/.skitterspec/hub/`: a Check's Ask
   later date and a Yes on a parked spec with no agent. It only decides what
   the page draws; the spec changes when `/spec-resume` hears it. This is
   the hub's second write route, beside the forwarded answers. (Settled
   2026-12-07.)
7. **Ready to start is kept** as Backlog, closed.
8. **No web fonts, icon library or emoji.** Groups are `details`, so they
   fold with no script.
9. **Plain words.** Cards carry sentences ("Every phase is done"), not the
   board's shorthand ("7 of 7 ✅ · clean").

## Solution overview

`inflight.js` regroups the board and stamps each row with its action type,
a start command and a sentence (phase 3). `page.js` is rewritten to the
shell: four places, one card, the project board (phase 4). `server.js`
gains a read-only forward to each project's review server and wraps what
comes back in the shell (phase 5). A small `hub/state.js` keeps Check's
answers, behind the hub's one new write route (phase 6).

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Asset | update | `assets/hub/{tokens,hub}.css` to the second design |
| Engine | update | `inflight.js` groups, action type, start command, sentence |
| CLI | update | `status --board` shows Parked and Backlog for Waiting |
| Route/UI | update | hub page: Now, Today, Parked, Projects; sidebar and bottom bar |
| Route | add | GET `/<token>/p/<project>/<spec>/…`, forwarded and wrapped |
| Route | add | POST `/<token>/check/<project>/<spec>`, hub state only |
| Store | add | `~/.skitterspec/hub/` check answers |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | The stylesheet, served | ✅ | [01-stylesheet.md](01-stylesheet.md) |
| 2 | The hub in the design | ✅ | [02-hub-markup.md](02-hub-markup.md) |
| 3 | Groups and action types | ✅ | [03-action-types.md](03-action-types.md) |
| 4 | The shell and four places | ✅ | [04-shell.md](04-shell.md) |
| 5 | Spec pages inside the shell | ✅ | [05-spec-pages.md](05-spec-pages.md) |
| 6 | Check and Parked | ✅ | [06-check.md](06-check.md) |

## Open questions

None.

## Changelog

- 2026-12-07 — Spec created from the design handoff.
- 2026-12-07 — Parked: phase 2 waits on the design's second look at the phone
  layout and the flow between pages. Where it was left is at the end of
  02-hub-markup.md.
- 2026-12-07 — Phase 2: parts of the drawings wait on data other specs bring
  (ages, session numbers, here-or-desk, the Day view's standup); each is
  listed with its owner in 02-hub-markup.md. The phone's bottom bar is not
  built. Decision 4 as built: a Needs you row opens the pane at every width.
- 2026-12-07 — Unblocked: the design's second look at the phone layout and
  the flow between pages. Seen: the second handoff, `hub-design-2.zip`,
  agreed by Reuben apart from four points to settle.
- 2026-12-07 — Settled from the handoff: the hub proxies a spec's pages into
  its own shell (decision 3); Check's answers live in the hub's own state
  (decision 6). Decisions 3 to 7 rewritten to the second design; `design/`
  replaced. Phase 2 closed with its manual check superseded, and phases 3 to
  6 added rather than reworking it in place.
- 2026-12-07 — Phase 3: the start line opens in the spec's worktree rather
  than the project, so a bare `/spec-next` resolves there; the terminal
  board's groups are now Needs you, Running, Parked, Done today, Backlog.
- 2026-12-07 — Phase 4 checked on desktop and phone: "looks good". Two
  asks from that look: ereqs is not split into its products (ereqs,
  tendering), and every command shown needs a Copy button. Copy needs
  script, so the hub carries one small script for it; everything else
  still works with script off. Added to phase 4.
- 2026-12-07 — Phase 5: the hub forwards the review page's own verdict
  POST to the project's server, so a verdict pressed inside the hub is not
  lost. Settled with Reuben over a read-only frame or framing the project
  server directly. `feat-hub-verdicts` decision 1 is now built here.
- 2026-12-07 — Phase 6 looked at on the hub: "looks good". From that look,
  Parked's Until a date becomes a calendar by day, with a countdown
  coloured by how near it is; due Checks join it and the Due now column
  goes. The engine's next action now carries the day a wait turns (`on`).
- 2026-12-07 — Completed; all phases done, tests green.
