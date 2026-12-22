---
github_identifier: "#658"
github_url: "https://github.com/SkitterByte/skitterspec/issues/658"
---

# Hub rebuilt as the fleet control surface

> **Type:** Feature
> **Name:** feat-hub-control-surface
> **Author:** Reuben Greaves
> **Raised:** 2026-12-21
> **Area:** packages/common/src/hub/page.js, packages/common/src/hub/views/ (new), packages/common/src/hub/agentpage.js, packages/common/src/hub/server.js, packages/common/src/hub/data.js, packages/common/src/hub/usage.js, packages/common/src/hub/canary.js, packages/common/assets/hub/hub.css, packages/common/assets/hub/tokens.css, packages/common/assets/review/page.html, packages/common/assets/review/spec.css, packages/common/src/host/verbs.js, packages/common/src/host/server.js, packages/common/test/hub-*.test.js, docs/hub.html, docs/review.html, docs/runbook.html
> **Docs:** hub, review, runbook

## Summary

The hub is rebuilt to the Claude Design canvas *Agent fleet control surface*:
four fixed views (Needs you, Running, Waiting, Day), a status strip on every
screen, a one-spec page, a System page, and a phase review laid out for
reading on a desktop. It is desktop first and still works on a phone. Two
small additions come with it: capturing a new idea from the hub, and a plain
cause on every run that stopped early.

## Problem

The hub grew one feature at a time (agents home, thread, run controls,
verdicts, relay), and its pages show that. What needs the person, what is
running and what is stuck are spread over sections, filters and folds. The
runbook's daily rhythm (clear what needs you, glance at what's running, tell
stuck from busy) is not what the page is built around. A functional brief,
with no reference to the current screens, went to Claude Design. The canvas
it returned is the target (`design/`, copied from
https://claude.ai/artifact/PmBANoQFNoDBRFpYU23spd on 2026-12-21; brief in
`design/brief.md`).

## Acceptance criteria

- The hub opens on Needs you: a queue across all projects, longest wait first,
  with the oldest item open beside it and a running rail on the right (proven
  by `node --test packages/common/test/hub-needs-view.test.js`).
- Running, Waiting, Day and System each render from a fixture model with the
  groups the canvas shows (proven by `node --test packages/common/test/hub-views.test.js`).
- Every screen carries the strip: data age, self-test, 5h and 7d limits with
  reset times, and each machine. It shows "cannot tell" rather than empty or 0
  when a reading is missing (proven by `hub-strip.test.js`).
- Every address the hub handed out before still opens: `/?row=`, `?only=`,
  `?view=`, `/agent/<project>/<name>`, `/p/<project>/<page>` (proven by
  `node --test packages/common/test/hub-routes.test.js`, unchanged cases green).
- Every write the hub forwarded before still forwards and is still validated
  by the project's server or host: verdicts, answers, step results, Check
  answers, verbs, Stop, messages, assign (proven by the existing
  `hub-forward`, `hub-drive`, `hub-assign`, `hub-check` tests, green
  unchanged).
- A new idea typed on the hub reaches the project's idea list through the
  host, and the hub writes no project file itself (proven by
  `node --test packages/common/test/hub-idea-add.test.js`).
- A run that stopped early shows its cause in words (usage limit, an error
  with its first line, or "ended its turn with phases left") (proven by
  `node --test packages/common/test/hub-stop-cause.test.js`).
- The phase review page has a file list with summary, tests and reviewer
  findings, the change with inline notes, and a verdict bar that says why
  commit is unavailable while a note is open (proven by
  `node --test packages/common/test/assets-review-layout.test.js`, after
  `pnpm build`).
- At 375px every view is one column with a bottom tab bar and no sideways
  scroll (proven by the `phone` cases in `hub-views.test.js`).
- The whole suite is green (proven by `pnpm build && pnpm test`).

## Decisions

1. **The canvas is the target, the data is the limit.** Build every screen
   the canvas draws, but draw only what the hub can prove. Where the canvas
   shows a signal no code produces, leave it out rather than fake it. Rejected:
   building the invented signals (below) in this spec.
2. **Two cheap extras are in scope:** new-idea capture from the hub, and a
   plain stop cause. The idea goes through a new fixed host verb `idea`
   (runs `skitterspec idea add` in the project), so the hub still writes no
   project file. The cause comes from the host's existing `stallReason`,
   sorted into usage limit / error / turn ended, with the raw text kept.
3. **Out of scope, each captured with `/spec-idea` once the spec lands:**
   scheduled start at the limit reset ("Start at 13:40"), expected test-suite
   duration and process CPU signals, the "waiting on a person but not parked"
   nudge, the fortnight quality check (no records exist), parking a spec from
   the hub, and the "how much the 5h window will last" forecast.
4. **Manual steps with a result box are already real** (`- Result:` on a
   step). The canvas's *Hands* board is built as the steps view of an item,
   not as a new phase type.
5. **The review page is rebuilt to the canvas layout, in place.** The
   project's review server keeps rendering it (`assets/review/page.html`), and
   the hub keeps embedding it, so it looks the same standalone and in the hub
   and the pass-back, press ids and claim rules are untouched. Rejected: the
   hub drawing diffs itself, which would fork the pass-back.
6. **Keep the name and the colours.** It is still the hub, not "Fleet". The
   canvas palette is mapped onto `tokens.css`, and dark mode stays.
7. **Server-rendered HTML stays.** Views become modules under
   `packages/common/src/hub/views/`, each drawn from the board model exactly
   as `page.js` is now. Live updates keep using `/_fragment/<key>`. Everything
   works with scripts off. Keyboard shortcuts (`1`–`4`, `j`/`k`, Enter, `o`,
   `s`, `i`, `p`, and `[`, `]`, `r`, `n` in a review) are a small script that
   enhances links and buttons already there.
8. **New paths, old ones redirect.** Views live at `/`, `/running`,
   `/waiting`, `/day`, `/system` and `/spec/<project>/<spec>`. The agent page
   becomes Running with that agent selected; `/agent/<project>/<name>` still
   answers. Every pre-existing address keeps working.
9. **Tests that pin old markup are rewritten; tests that pin behaviour are
   not.** Routing, access, forwarding, driving and relay tests stay as they
   are and must stay green.
10. **This spec goes before `feat-hub-self-clearing-needs`,** which rebases
    onto the new views when it starts. Its data changes (`needs.js`,
    `nextaction.js`) are not touched here.
11. **Autonomous, ends on pause.** The project default (`auto.default:
    auto`) runs it overnight; `--then pause` leaves the branch for a morning
    end check. No push.

## Solution overview

- **Frame** (phase 1): strip, four-view nav with the Needs you count, Start
  work and New idea buttons, bottom tab bar under 760px, keyboard script,
  routes and redirects. Each view starts as a placeholder over the current
  home so every phase ships.
- **Views** (phases 2–7): one module each, drawn from the existing model
  (`buildModel`, agents, ideas, usage, canary, checks). The *Kinds* board
  defines each need's headline, sentence and one action. The *States* board
  defines the empty, partial, stale, cannot-tell, failed and relay-queued
  states.
- **Review** (phase 8): `assets/review/page.html` re-laid to the *Review*
  board, keeping every existing control and its wiring.
- **Phone and docs** (phase 9): a pass over each view at 375px against the
  `P-*` boards, then `docs/hub.html`, `docs/review.html` and the runbook's
  hub wording updated and stamped.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | update | hub home becomes Needs you; new `/running`, `/waiting`, `/day`, `/system`, `/spec/<project>/<spec>` |
| Route/UI | update | `/agent/<project>/<name>` renders Running with that agent selected |
| Route/UI | add | `POST /_idea/<project>`, forwarded to the host's `idea` verb |
| Service | add | host verb `idea` (runs `skitterspec idea add`) |
| Domain object | update | host session record exposes a stop cause `{ kind, text }` |
| Route/UI | update | review page layout (`assets/review/page.html`, `spec.css`) |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Frame: strip, nav, routes, keyboard, tokens | ✅ | [01-frame.md](01-frame.md) |
| 2 | Needs you: queue, open item, running rail | ✅ | [02-needs-you.md](02-needs-you.md) |
| 3 | Running: three groups, agent panel, stop cause | ✅ | [03-running.md](03-running.md) |
| 4 | One spec: phases, mode, steer | ✅ | [04-one-spec.md](04-one-spec.md) |
| 5 | Waiting, and Start work / New idea | ✅ | [05-waiting-start.md](05-waiting-start.md) |
| 6 | Day: morning and evening | ✅ | [06-day.md](06-day.md) |
| 7 | System and every state | ✅ | [07-system-states.md](07-system-states.md) |
| 8 | Phase review page | ✅ | [08-review.md](08-review.md) |
| 9 | Phone pass and docs | ✅ | [09-phone-docs.md](09-phone-docs.md) |

## Open questions

- None

## Changelog

- 2026-12-21 — Spec created from the Claude Design canvas *Agent fleet
  control surface*; artboards and brief copied into `design/`.
- 2026-12-21 — Phase 1: the relay renders the hub page, so
  `packages/relay/src/render.js` and `server.js` changed too (outside
  `Area:`). Needs you under a project filter lives at `/needs?project=x`,
  because bare `/?project=x` keeps redirecting to `./#p-x`. Every page
  carries `<base href="/">`. The agent page stays in its old frame until
  phase 3.
- 2026-12-21 — Phase 2: "Allow or refuse" and "Read a new spec" are not
  drawn, because the model holds no permission prompt or spec-authoring
  verdict to prove them (decision 1). A finished spec is headlined "Every
  phase is done" and offers Complete, Open PR and Resume, since the hub
  can't tell trunk from PR landing. Hands' copy-all, message steps with
  blanks and proofs in Hands link to the spec page instead. The rest of the
  old home lives on in the Running, Waiting and Day placeholders until their
  phases. `host/drive.js` and `env/manual.js` changed too (slots, step guide).
- 2026-12-21 — Phase 3: "Worth a look" is a working agent quiet for 15
  minutes, context at 60% or more, or one compaction in its current phase.
  A usage limit is read from the session's error text (usage, 5-hour,
  weekly or rate limit, 429); a bare "limit reached" is not, since a
  context limit says the same. `host/drive.js` used to drop `stall` and
  `error`, so the hub's "why it stopped" lines were always empty; they now
  show. The side panel's step log is one line: the model keeps only the last
  tool. `env/serve.js` changed too (it returns the run record).
- 2026-12-21 — Phase 4: the mode is shown read-only with the `/spec-auto`
  command, because the hub forwards only its pinned writes and the run
  page's `run/mode` toggle is not one of them (`hub-forward.test.js`).
  Epic progress, commit count, per-phase test results and session length
  are left out: nothing in the model carries them cheaply. Spec detail is
  read per request by the new `hub/specread.js`.
- 2026-12-22 — Phase 5: host verb `idea` takes one line of at most 300
  characters, refuses control characters and a leading `--` (it would be
  read as an `idea add` flag such as `--dir`), and runs no session. The
  hub's `POST /_idea/<project>` sits behind the access rule and accepts only
  `text` and `and`. `_drive` now takes `mode` and `then` for Start. Epics on
  Waiting are read with `epic status --json`, cached for five minutes. The
  agent page and the relay don't draw the panels yet; a refusal redraws over
  Waiting rather than the view the panel was opened from.
- 2026-12-22 — Phase 6: the hub reads the day again (`readTodo`,
  `readTada`, 600s timeout), which `9f89f2b6` had dropped as unused. It
  reads only on Day, only the tab shown, cached for ten minutes and served
  stale. Evening is the default tab from 16:00. Standups are built from the
  digest's facts, not prose. The old Today content is a "Today so far"
  block on both tabs. The `readDay` assertion in `hub-page.test.js` was
  replaced with a comment, since its premise no longer holds.
- 2026-12-22 — Phase 7: a new write, `POST /_canary`, behind the access
  rule and same-origin. It runs the hub's existing canary scheduler once,
  and is offered only where a project sets `hub.canary.every`; elsewhere
  System shows `skitterspec canary run`. The board is one read of every
  project, so the first read shows all of them as reading rather than
  "2 of 5". The lost feed is noticed by the live client, with a
  `<noscript>` read time for pages without scripts. The relay's render
  changed too (its machines, and queued times).
- 2026-12-22 — Phase 8: no finding dispositions are drawn on the review
  page, because it supports none (they live in `/spec-pr`); an inline
  finding offers "Answer it" only. `flag` shows as "blocking" and `confirm`
  as "advisory", but a supervised commit is still never gated on a finding.
  The page copies the hub's tokens into its own `:root` (it loads nothing
  external), and a test keeps the copy in step. Inside the hub's frame it
  drops its full-height floor and fixed bar (`html.framed`).
- 2026-12-22 — Phase 9: on a phone the running rail is hidden from Needs
  you (Running has its own tab), Running's rows become cards, and only the
  current manual step shows. Start work and New idea get their own phone
  links. `docs/reference.html` was re-read and stamped as well: this branch
  touched `env/manual.js` and `env/serve.js`, which it covers, and nothing
  it says changed.
- 2026-12-22 — Autonomous run: phases 1–9 built and committed, each
  through the independent reviewer with nothing blocking, no compactions;
  ended on pause with phase 9's phone check open.
- 2026-12-22 — Completed; all phases done, tests green (6884, 2
  skipped). Deferred by the operator at completion: phase 9's manual
  step, "Open the hub on your phone and clear one need end to end", was
  not run.
