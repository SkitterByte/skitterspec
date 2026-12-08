---
github_identifier: "#480"
github_url: "https://github.com/SkitterByte/skitterspec/issues/480"
---

# Manual steps are printed with their commands, here and on the pages

> **Type:** Feature
> **Name:** feat-manual-steps-inline
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/480
> **Author:** Reuben Greaves
> **Raised:** 2026-12-08
> **Area:** packages/common/src/env/manual.js (new), packages/common/src/cli.js, packages/common/assets/rules/spec-reports.md, packages/common/assets/skills/spec-next/SKILL.md, packages/common/src/env/report.js, packages/common/src/env/review.js, packages/common/src/hub/page.js, packages/common/assets/hub/hub.css, packages/common/test/manual-steps.test.js (new), docs/reference.html, docs/review.html, docs/hub.html
> **Docs:** reference, review, hub

## Summary

When a phase stops on steps only a person can do, every place that tells you
about them (the terminal report, the review page and the hub's spec page)
shows each step with its full commands, ready to copy. A run-all script does
them in order and pauses at each step only a person can do. Pasting its output
back into `/spec-next` ticks the steps that passed.

## Problem

In `feat-agent-names` phase 2 the report listed the Remote Control
measurement as a table row and said the scripts were in a file. The reader
had to open the phase file, find the blocks and copy them out one at a time.
In the reader's words: the table and "the scripts are in <file>" are not
useful. The steps need step-by-step instructions with the query or script
given right there, so they can be run one at a time, or all at once with the
results pasted back. The cause is a rule in `spec-reports.md`: "A step's
script stays in the phase file, and the row names the step." The review page
and the hub's spec page do no better: neither shows the steps at all.

## Acceptance criteria

- `skitterspec spec-env manual <spec>` prints each open manual step of the
  current phase, numbered, with every script in a fenced block, exactly as
  the phase file has it (proven by `manual-steps.test.js`: "prints each open
  step with its blocks verbatim").
- `--script sh` and `--script ps` print one script that runs the steps in
  order. It pauses with a prompt at each step that has no block in its own
  shell, and marks each step's output with `=== step N: ok ===` or
  `=== step N: exit K ===` (proven by `manual-steps.test.js`: "the sh script
  runs, pauses and marks", run under `sh` with a fake tty input; on
  Windows CI, the PowerShell twin).
- A report with open manual steps prints the `spec-env manual` output above
  its table, so every command is on screen, and the `Next` rows still name
  each step. A path or "the scripts are in" never stands in for them (proven
  by `assets-report-contract.test.js` and `assets-manual-steps.test.js`).
- The review page for a phase stopped at its manual steps, and the hub's
  spec page, show the steps with a copy button on each block and a copy
  button for each run-all script (proven by `review-page` and `hub` render
  tests).
- `skitterspec spec-env manual <spec> --results <file|->` ticks each step
  whose marker says `ok`, writes the pasted output to
  `evidence/phase-N-manual.txt`, and lists the steps that failed or did not
  run. It never ticks a step it has no `ok` marker for (proven by
  `manual-steps.test.js`: "ticks only steps marked ok", plus a stays-silent
  test on output with no markers).
- `/spec-next` passes pasted output to `--results` and asks about each step
  left open (proven by `assets-manual-steps.test.js`).

## Decisions

1. **The engine verb is the one source**: `spec-env manual <spec>`. The
   terminal, the review page and the hub all render from it, so the three
   cannot drift. Rejected: each skill copying the steps out of the phase file
   itself, which is what produced the file-path rows.
2. **The rule changes**: in `spec-reports.md`, "A step's script stays in the
   phase file, and the row names the step" becomes this: the
   `spec-env manual` output goes above the table, verbatim, and the rows name
   the steps. A fenced block above the table already has a precedent: the
   failure quote on a non-`✅` block.
3. **Two shells, sh and PowerShell.** Windows already gates releases. A block
   runs only in its own shell (`sh`/`bash`/`shell` in sh; `powershell`/`pwsh`/`ps1`
   in PowerShell). A block in any other language (sql, kql) or the other
   shell is printed and paused on, the same as a step with no block.
4. **Run-all pauses and prompts** at each step it cannot run: `read` from
   `/dev/tty` in sh and `Read-Host` in PowerShell. That way piping the output
   to `tee` still works. Rejected: skipping those steps, which would make
   "all at once" quietly incomplete.
5. **Paste-back ticks only what passed.** An `ok` marker ticks its step. An
   exit marker, a missing marker or output with no markers at all ticks
   nothing, and `/spec-next` asks about each step left open (negative checks,
   rule 4: a cannot-tell never ticks).
6. **The parser is common's own twin** of sync-core's `parseManualSteps`, with
   a test that both parse the same fixtures the same way. The packages share
   no code (the same pattern `readProof` uses).
7. **Stand alone, not in `epic-hub`.** The core is the verb and the terminal
   reports, and the hub page is one of three places it shows up.

## Solution overview

- `env/manual.js`: `manualSteps(spec)` finds the current phase, the first one
  with open steps, and returns its open steps with their blocks.
  `renderSteps`, `scriptFor(steps, 'sh'|'ps')` and
  `readResults(text) → { ok: [n], failed: [{n, exit}], unrun: [n] }` sit
  beside it. `applyResults` ticks the steps and writes the evidence file.
- `cli.js`: `spec-env manual <spec> [--script sh|ps] [--results <file|->] [--json]`.
- Pages: a Steps panel on the review page under the `manual` button set, and
  on the hub's spec item page. Both are fed from `manualSteps --json`.
- Skills: `/spec-next` §3 *Manual steps* and every report with open steps
  print the verb's output. Pasted output goes to `--results`.

The sh script's shape:

```sh
echo '=== step 1: Open Settings → Business Unit Setup ==='
printf 'Do this step, then press Enter: ' ; read _ </dev/tty
echo '=== step 1: ok ==='
echo '=== step 2: Add the spike hook ==='
( node -e '…' ) ; s=$? ; [ $s -eq 0 ] && echo '=== step 2: ok ===' || echo "=== step 2: exit $s ==="
```

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | add | `spec-env manual <spec> [--script sh\|ps] [--results <file\|->] [--json]` |
| Skill/rule | update | `spec-reports.md` open-manual-steps rule; `/spec-next` §3 Manual steps |
| Route/UI | update | review page Steps panel (`manual` set); hub spec page Steps panel |
| State file | add | `<spec>/evidence/phase-N-manual.txt` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | The verb, its scripts and the report rule | ✅ | [01-verb.md](01-verb.md) |
| 2 | Steps on the review page and the hub | ✅ | [02-pages.md](02-pages.md) |
| 3 | Pasted results tick the steps | ✅ | [03-paste-back.md](03-paste-back.md) |

## Open questions

- [ ] None

## Changelog

- 2026-12-08 — Spec created, from the follow-up raised in `feat-agent-names`.
- 2026-12-08 — Phase 1: the run-all script stops at the first step that is
  not `ok`, so steps that build on each other never run past a failure; an
  unrun step has no marker and stays open. The step header reads
  `=== step N begins: … ===` so step text can never pass for an outcome.
- 2026-12-08 — Found while building phase 1: the hub's agent chip judged
  "Not seen since" against today's date rather than the page's, so a
  `feat-agent-names` test went red the day after it landed. Fixed in its own
  commit (`fix(hub)`, Refs #458).
- 2026-12-08 — Phase 2: the panel shows on the review page's `manual` set
  only, and on the hub only for a Steps item whose page is not served, so the
  steps never appear twice.
- 2026-12-08 — Phase 3: a step is ticked only by its own `ok` marker and only
  when its words still match the script's header; markers are read at the end
  of a line, because a piped run puts the confirm prompt on the marker's line.
- 2026-12-08 — Completed; all phases done, tests green.
