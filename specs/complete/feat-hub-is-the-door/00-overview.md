---
github_identifier: "#632"
github_url: "https://github.com/SkitterByte/skitterspec/issues/632"
---

# The hub is the door: every link through the hub, one verdict per pass

> **Type:** Feature
> **Name:** feat-hub-is-the-door (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/632
> **Author:** Reuben Greaves
> **Raised:** 2026-12-17
> **Area:** packages/common/src/hub/ (new link.js, command.js, page.js), packages/common/src/env/review.js, packages/common/src/env/{serve,specpage,thread,epicpage,runpage,ask,steps,manual}.js, packages/common/src/cli.js, packages/common/assets/skills/spec-diff/{review-wait,ask-wait}.md, packages/common/assets/skills/ (skills that relay a stack), docs/hub.html, docs/reference.html
> **Docs:** hub, reference

## Summary

Every page link the workflow hands you opens the hub, on the spec it is
about, instead of the project's review server. An open review offers its
verdict buttons in one place only. The eval's off-hub and double-verdict
counts are how this is judged.

## Problem

`feat-run-evals` measured it. Since its baseline (2026-12-16 → 17) the
workflow handed out 64 review-server links and 0 hub links. 18 specs offered
verdict buttons on both their thread and their review page, up from 10 over
the whole baseline window. The hub already serves every spec's page at its
own address (`hub/forward.js`), but nothing prints that address, so the hub
is a place you go looking for rather than the place the workflow sends you.

## Acceptance criteria

- `spec-env review <spec>` prints a `local` / `network` / `remote` stack of
  hub addresses, each `/<hub token>/?row=<project>/<spec>`, carrying no
  pairing code (decision 4 dropped; proven by
  `packages/common/test/hub-link.test.js` and phase 1's self-check).
- With the hub stopped, the same command starts it and prints the hub stack;
  when it cannot start, it prints today's review-server stack plus a
  `hub: <why>` line (proven by `hub-link.test.js`, which includes the
  fallback and a stays-silent case for a hub already running).
- A verdict pressed through a printed hub link wakes `review wait` and is
  claimed exactly as one pressed on the review server (proven by
  `hub-link.test.js` through the hub's forward, and phase 1's self-check).
- The spec (authoring), ask, steps, epic and run pages, and the re-shown
  banner, hand out hub addresses too (proven by `hub-link-pages.test.js`, one
  case per page).
- An open review's thread offers no Commit, only Request changes; the review
  page keeps its verdict bar (proven by `spec-thread.test.js`, and
  `eval-surfaces.test.js` scoring the 2026-12-15 store as 0 double-verdict).
- A scripted run scores 0 off-hub links and at least one hub link (proven by
  phase 3's manual step, `skitterspec eval run two-green-phases` on real
  claude).

## Decisions

1. **The link is the hub's page with the spec selected**:
   `/<hub token>/?row=<project>/<spec>`. The hub shows that spec's one next
   action with its page framed inside, which is what the hub is for.
   Rejected: the bare proxied page (`/p/<project>/<spec>`), which drops the
   hub around it.
2. **One resolver, `hub/link.js`**, turns (project, spec, page) into the
   hub's three tiers. Every printer calls it, so no page can drift back to
   7760. The tier labels and their order stay as `reviewTierStack` defines
   them (`local` loopback, `network` LAN, `remote` tailnet).
3. **No hub running: start it, else fall back.** The resolver starts the hub
   as `skitterspec up` does. If it cannot, it prints the review-server stack
   as today with a `hub: <why>` line. Cannot-tell keeps a working link
   (`.claude/rules/negative-checks.md` rule 4), and the eval counts that link
   as off-hub, honestly. Rejected: refusing, which leaves no link at all.
4. ~~**The pairing code rides the hub link.**~~ Dropped 2026-12-17 by the
   operator: `feat-hub-easy-access` replaces pairing with one access rule
   (this machine and the tailnet are in, LAN devices log in with a
   password), so hub links carry no `?pair=` code.
5. **Every page link goes through the hub**, not only end-of-phase reviews:
   the authoring page, ask, steps, epic and run pages, and the re-shown
   banner. The `review-wait.md` and `ask-wait.md` banners and every skill
   that relays a stack are updated to the hub's stack.
6. **One surface per open pass: the review page keeps the Commit buttons.**
   The thread's reply box stops offering committing chips for a review item
   and keeps **Request changes**, which its line notes ride with. The verdict is pressed beside the diff it
   judges. Inside the hub, the row's existing verdict forms (which already
   hide the framed page's Commit) are unchanged. Rejected: verdicts on the
   thread, with a read-only review page.
7. **`--json` keeps the review server's tiers** as `direct`, so tooling and
   the tests can still reach the project's server. Only the printed text and
   the banner change.

## Solution overview

- `hub/link.js`: `hubLinks({ project, spec, page })` reads the hub's state
  (`hub status --json` tiers and token), starts it when it is down, adds the
  spec's grant code, and returns tiers shaped as `reviewTierStack` returns
  them, or `{ fallback, why }`.
- `env/review.js`: the printed stack and `waitCovers` come from the hub
  tiers when there are some. `--json` carries both (`tiers`, `direct`).
- The other printers (`cli.js` reshow, `specpage`, `ask`, `steps`,
  `manual`, `epicpage`, `runpage`) call the same resolver.
- `env/serve.js` + `env/specpage.js`: a review item on the thread renders
  its link and a free-text reply, with no verdict chips. A chip POSTed for
  a review item is refused with "the verdict is on the review page".
- Skill text: the banners and the relaying skills name the hub's stack.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI output | update | `spec-env review` stack → hub tiers; `hub:` fallback line |
| CLI output | update | ask, steps, manual, epic, run and re-shown stacks → hub tiers |
| CLI `--json` | add | `direct` (the review server's tiers) beside `tiers` |
| Route/UI | update | thread reply box: no verdict chips for a review item |
| Service | add | `hub/link.js` — the one hub-link resolver |
| Skill/rule | update | `review-wait.md`, `ask-wait.md`, skills that relay a stack |
| Docs | update | `docs/hub.html`, `docs/reference.html` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | The review stack hands out the hub | ✅ | [01-review-through-hub.md](01-review-through-hub.md) |
| 2 | Every other page link through the hub | ✅ | [02-every-page-link.md](02-every-page-link.md) |
| 3 | One verdict per pass, and the eval re-scored | ✅ | [03-one-verdict.md](03-one-verdict.md) |

## Open questions

- None

## Changelog

- 2026-12-17 — Spec created. Grilled: the link is the hub page with the
  spec selected; a stopped hub is started, else the old stack with a reason;
  the review page keeps the verdict buttons; every page link is in scope.
  "Auto by default", the review page's pickup spinner and the canary's
  scratch project on the hub stay out of scope.
- 2026-12-17 — Phase 1: the hub home now trades `?row=<project>/<spec>&pair=<code>`
  for the spec's grant, as `/p/<project>/<spec>` already did. The hub also
  frames the spec page with a code for a device that cannot write, so the
  printed code is a second door, not the only one. The verdict test drives
  the hub's forward to the review server's own POST route; the claim beyond
  it is the route's existing tests.
- 2026-12-17 — Phase 1: new config key `review.viaHub` (default `true`).
  Under `node --test` the hub is asked only with `SKITTERSPEC_HUB_LINKS=1`,
  so the suite's renders never start or print the operator's own hub.
- 2026-12-17 — Phase 2: ask, steps, manual and run pages print no links of
  their own; they are tabs of the spec's page, so the spec's hub link covers
  them. What did print a stack was the re-shown banner, the epic page, its
  members' links and the day's recap. A page that is not a spec's has no
  row, so it opens through the hub's proxy (`p/<project>/<page>`). A status
  or a re-show never starts the hub. `ask-wait.md` defers its stack to
  `review-wait.md`, so only the latter changed.
- 2026-12-17 — Phase 3: decision 6 narrowed, answered on the page (q1): the
  thread keeps Request changes, since its changes panel's line notes ride
  with it; only the committing chips (Commit, Commit & continue, Commit &
  Start, Complete, Push, PR…) left the thread. The eval's double-verdict
  now counts a thread only where the engine would draw a committing chip.
  The tests went into `spec-thread.test.js` and `eval-surfaces.test.js`
  rather than a new file.
- 2026-12-17 — Phase 3: the manual step's script ran the workspace source
  (`packages/common/bin`), which refuses to install into a scenario because
  its assets are uncomposed. It now runs the built distribution
  (`packages/skitterspec/bin`), as `eval run` expects.
- 2026-12-17 — Phase 3: the scripted run scored `1 off-hub · 0 hub`
  because its session called a bare `skitterspec`, the globally installed
  25.9.0 engine, and that engine printed the old `:7721` links. `eval run`
  now puts the engine under test first on the session's PATH, through a
  shim outside the fixture repo that is removed when the run ends
  (`eval-run.test.js`).
- 2026-12-17 — Phase 3: PATH alone did not reach the session. Claude Code
  starts its shell from the user's profile, and that put `~/.local/bin`
  back in front of the shim. The fixture now carries a SessionStart hook
  that appends the export to `$CLAUDE_ENV_FILE`, which runs before every
  Bash command. The shim logs its calls, and `eval run` prints
  `engine: this one, N calls`, or says the session never ran it.
- 2026-12-17 — Completed; all phases done, tests green. review.html
  re-read at completion: it still said the hub offered committing
  buttons; now fixed.
- 2026-12-17 — Decision 4 dropped, at the operator's word before the land:
  hub links carry no `?pair=` code, and the hub home no longer trades
  `?row=&pair=` for a grant. `feat-hub-easy-access` replaces pairing with one
  access rule. The review server's own links, printed when there is no hub,
  keep their code as before.
