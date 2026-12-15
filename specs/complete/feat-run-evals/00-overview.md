# Evals: how much the workflow still needs a person

> **Type:** Feature
> **Name:** feat-run-evals (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-15
> **Area:** packages/common/src/eval/ (new), packages/common/src/cli.js, packages/common/src/env/{review,thread,specpage,sandbox}.js, scripts/stub-claude.cjs, specs/.core/eval-baseline.json (new), docs/reference.html
> **Docs:** reference

## Summary

`skitterspec eval` scores how often the workflow stopped for you, whether each
stop was needed, and whether the pages it sent you to were the hub and agreed
with each other. It scores your real sessions first, and later a fixed set of
scripted runs, against a baseline committed to the repo, so every later change
to the hub or to autonomy shows its effect as a number.

## Problem

The hub and autonomy specs have landed one after another, and none of them
measured whether you are asked less. In use, it still feels like the CLI with
extra pages. On 2026-12-15 a `/no-spec` fix:
- gave out three review links on port 7760, none of them a hub link;
- showed verdict buttons on its thread page, plus an "Open the changes" link
  to a review page with a second set of verdict buttons;
- left that review page saying "Sent — waiting for Claude to pick it up"
  after the verdict had been committed, landed and torn down.

Nothing caught any of it. The next two changes are every link going through
the hub (`feat-hub-is-the-door`) and auto by default. Neither can be judged
without a number from before.

## Acceptance criteria

- `skitterspec eval sessions --since 2026-12-01` prints a scorecard: stops per
  phase, split into needed and avoidable by reason, and the three surface
  counts (proven by `packages/common/test/eval-score.test.js` over fixture
  transcripts, and by the phase 2 self-check).
- Each stop is classed by a rule that is written down, and a stop no rule
  matches is `unclassed`, never `avoidable` (proven by
  `eval-classify.test.js`, which includes a stays-silent case).
- Each review link handed out that is not a hub address counts as `off-hub`
  (proven by `eval-surfaces.test.js`, which includes the 7760 links from the
  2026-12-15 transcript, saved as a fixture with the text removed).
- A spec whose open review is offered buttons on both its thread and its
  review page counts as `double-verdict`. A claimed pass the engine still
  answers `waiting` for counts as `stale-waiting`. Both are proven by
  `eval-surfaces.test.js`, through the engine's own stores and renders.
- `skitterspec eval baseline` writes `specs/.core/eval-baseline.json` holding
  counts only, with no transcript text. `eval` then prints its delta against
  that file (proven by `eval-baseline.test.js`, plus a grep in the self-check
  that finds no message text in the file).
- `skitterspec eval run <scenario>` builds a scripted fixture spec in a
  throwaway repo and scores it the same way. With `--claude scripts/stub-claude.cjs`
  it costs nothing (proven by `eval-run.test.js` on the stub, and by a
  phase 3 self-check).

## Decisions

1. **Real sessions first, scripted runs second.** Transcripts and engine
   records already exist, so a baseline costs nothing today. Scripted runs come
   after, because only they can repeat a scenario before and after a change.
   Rejected: scripted only, which has no baseline from real use and costs
   tokens every time.
2. **Every stop counts and is classed.** A stop is a turn that ends waiting on
   a person: a review banner, a question, a steps wait or a permission prompt.
   Each is classed by a written rule:
   - `needed`: an open decision, a secret, a step whose `Why a person:` names
     a real reason, a red test.
   - `avoidable`: a verdict on a green phase, a step the run could have
     self-checked.
   - `unclassed`: no rule fits.

   The headline is avoidable stops per phase.
3. **A stop no rule matches is `unclassed`, never `avoidable`.** The score
   accuses the workflow, so cannot-tell goes to the harmless bucket
   (`.claude/rules/negative-checks.md` rule 4).
4. **Three surface checks:**
   - `off-hub`: a link whose address is not the hub's.
   - `double-verdict`: two or more surfaces offering buttons for one pass.
   - `stale-waiting`: a page still saying it is waiting after its pass was
     claimed.

   The last two are read from the engine's own renders and stores, never
   scraped from screenshots.
5. **The baseline is committed and holds counts only.** Transcripts contain
   private text. The file keeps numbers, reasons and spec names, never message
   text, so it is safe to commit and to diff in review.
6. **CLI only for now: `eval sessions`, `eval baseline`, `eval run`.** A hub
   panel waits until the numbers have proven useful. Rejected: a hub panel in
   this spec.
7. **Scripted runs never run in `pnpm test`.** On real claude they cost
   tokens, so they run only when asked. The test suite drives them on
   `stub-claude.cjs`.
8. **Transcripts are read in place and never copied.** The reader opens
   `~/.claude/projects/<project>/*.jsonl` for the session's own project only
   (the project guard's boundary), and writes nothing next to them.

## Solution overview

- **Reader** (`eval/transcript.js`): turns a transcript into a list of turns.
  For each turn it records how the turn ended: banner, question, steps wait,
  permission prompt or none. It also records the links the turn printed and
  the spec it was in. Pure over the parsed lines.
- **Classifier** (`eval/classify.js`): applies decision 2's rules to each stop,
  using the engine's records (gate armed or not, test result, a step's
  `Why a person:`) where the transcript alone cannot tell.
- **Surfaces** (`eval/surfaces.js`): checks each link against the hub's
  address (`hub/names.js`). For each pass in the review stores, it asks the
  engine's render which surfaces offer buttons and what state the page shows.
- **Scorecard** (`eval/score.js`): aggregates by phase and spec, compares to
  `specs/.core/eval-baseline.json`, and prints text or `--json`.
- **Scenarios** (`eval/scenarios/`): small fixture specs (two green phases;
  one with a manual step; one with an open decision), each built in a
  `spec-env sandbox` and scored like a real session.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | add | `skitterspec eval sessions [--since] [--json]` |
| CLI command | add | `skitterspec eval baseline` |
| CLI command | add | `skitterspec eval run <scenario> [--claude <path>]` |
| Config/file | add | `specs/.core/eval-baseline.json` (counts only) |
| Docs | update | `docs/reference.html` — the `eval` verbs |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Read and class the stops in real sessions | ✅ | [01-score-real-sessions.md](01-score-real-sessions.md) |
| 2 | Surface checks, scorecard and the committed baseline | ✅ | [02-surfaces-and-baseline.md](02-surfaces-and-baseline.md) |
| 3 | Scripted scenarios in the sandbox | ✅ | [03-scripted-scenarios.md](03-scripted-scenarios.md) |

## Open questions

- None

## Changelog

- 2026-12-15 — Spec created. Sources, classing, surface checks and output
  were settled in the grill: both sources with real sessions first, every stop
  classed, all three surface checks, and CLI output with a committed baseline.
- 2026-12-15 — Phase 1: a background wait waking the session (a
  `<task-notification>`) ends a turn just as a typed prompt does. Without
  that, a run that took its verdict from the page read as one turn and its
  stops went uncounted (129 stops became 315 over 2026-12-01 → 15).
- 2026-12-15 — Phase 1: the `--help` entry and the reference row moved here
  from phase 2, because the docs-claims tests fail on an undocumented
  command. Self-checks call `node packages/common/bin/skitterspec.js`, since
  the `skitterspec` on PATH may be an older build without `eval`.
- 2026-12-15 — Phase 1: a spec's own page (`Commit & Start`) and a `⚠️` phase
  match no rule, so they count as `unclassed` (40 and 28 of them in the first
  read). Whether a spec review is needed is left to a later rule, not guessed.
- 2026-12-15 — Phase 2: `stale-waiting` asks the engine's `passState`. The
  2026-12-15 spinner (a review page stuck on "Sent — waiting for Claude to
  pick it up" after Commit & Land) is the page's own script still asking:
  the store answers `claimed` for that pass. So this check does not see it,
  and the baseline reads 0. The fixture criterion was changed to a store
  that is really stale.
- 2026-12-15 — Phase 2: baseline recorded over 2026-12-01 → 15: 316 stops,
  114 avoidable (1.30 per phase), 678 review-server links against 9 hub
  links, 12 specs offering verdict buttons in two places.
- 2026-12-15 — Phase 3: a scenario runs in a throwaway git repo in the
  system temp folder, not a `spec-env sandbox`. The sandbox hosts
  long-running sessions; a scenario is one headless session, and its own
  repo isolates it as fully. A real run installs the built distribution
  into that repo first, since the workspace source refuses to install.
- 2026-12-15 — Phase 3: the manual step's script now starts with a `cd` into
  the worktree. The first attempt ran from the primary checkout, where
  `main` has no `eval`, and all three runs failed with `unknown command`.
- 2026-12-15 — Phase 3, first real run: two-green-phases "passed" with zero
  stops because `/spec-start` refused (the fixture had no isolation config)
  and built nothing; manual-step and open-decision each ended on a ⏸/⚠️
  report with no banner, which the reader did not count. Three changes:
  fixtures carry `env.config.json` (checkout mode); a report that opens ⏸,
  ⚠️ or ❌ with no banner is a `handback` stop; and each scenario also
  expects a count of phases built, so a refusal cannot pass.
- 2026-12-15 — Baseline re-recorded over 2026-12-01 → 15 with hand-backs
  counted: 415 stops (114 avoidable, 130 needed, 171 unclassed), 1.23
  avoidable per phase, 723 review-server links against 17 hub links, and
  11 specs offering verdict buttons twice. Nothing has shipped against the
  first baseline yet, so this is still the before.
- 2026-12-15 — Phase 3, second real run: all three refused at `/spec-start`.
  The review server wrote `.spec-env/` into a fixture with no `.gitignore`,
  and checkout mode will not switch branches over files that are not the
  spec's. Fixtures now ignore `.spec-env/`, as `/spec-init` wires it. The
  eval did its job: it failed loudly on a run that built nothing.
- 2026-12-15 — Phase 3, third real run: two-green-phases built both phases,
  then sat in `review wait` for ever, since nobody can answer a headless
  run. `eval run` now ends a session once its transcript has been quiet for
  3 minutes (30 at most), with everything it started. The page an auto run
  was told to pause on is a `run-end` stop, needed.
- 2026-12-15 — Phase 3, fourth real run: two-green-phases and manual-step
  PASS with their phases built; open-decision counted its question twice,
  because a failed `agent wait` was re-armed and the report repeated. A
  repeat of the same stop with nothing typed in between now counts once;
  the real transcript re-scores to 1 needed. Baseline re-recorded.
- 2026-12-15 — Completed; all phases done, tests green. Follow-ups not
  taken here: the review page's pickup spinner (to `/spec-bug`), run-all
  manual commands with no `cd`, CLI-only `init` not ignoring `.spec-env/`,
  and a stale global `skitterspec` without `agent wait`.
