---
github_identifier: "#588"
github_url: "https://github.com/SkitterByte/skitterspec/issues/588"
---

# Auto review gate: an independent reviewer checks each phase before it is committed

> **Type:** Feature
> **Name:** feat-auto-review-gate (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/588
> **Author:** Reuben Greaves
> **Raised:** 2026-12-11
> **Area:** packages/common/src/env/ (reviewers.js, new reviewers/claude.js, review.js, run.js, runpage.js), packages/common/assets/hooks/review-gate.cjs, packages/common/assets/skills/spec-next/ (autonomous.md, SKILL.md), packages/common/assets/core/env.config.md, specs/.core/env.config.json, docs/review.html, docs/reference.html
> **Run:** auto
> **Epic:** epic-unattended-runs
> **Waits on:** none
> **Docs:** review, reference

## Summary

In an auto run, each phase is read by a reviewer that did not write it: a
fresh session given the diff, the phase's tasks and the spec's acceptance
criteria. A blocking finding goes back to the builder to fix. If the reviewer
still objects after the fix limit, the run stops and asks you, with the
findings on the page.

## Problem

`spec-next/autonomous.md` says reviewer findings are "recorded on the snapshot
and never acted on", and `SKILL.md` says "findings never gate". This repo
configures no `review.reviewers`, so `--run-reviewers` does nothing here. An
auto run therefore commits anything its own tests pass, and those tests were
written by the session that wrote the code. Nothing independent stands
between a phase and its commit, so the final page is the first real review of
every phase at once.

## Acceptance criteria

- A reviewer entry `{ "name": "independent", "use": "claude" }` runs a fresh headless session over the diff and returns findings as checks, each with a file, line, level and message (proven by `node --test packages/common/test/reviewer-claude.test.js` with a stub `claude`).
- The reviewer session can read and search the worktree and can change nothing (proven by `reviewer-claude.test.js` asserting its argument list).
- In an auto run with the gate on, `git commit` in the spec's worktree is refused while the checks for the current diff hold a blocking finding, or were not run for that diff (proven by `node --test packages/common/test/auto-gate.test.js`).
- The loop hands blocking findings to the builder, re-reviews after a fix, and stops the run after `maxFixAttempts` with a review need listing them (proven by `node --test packages/common/test/assets-autonomous-run.test.js` and phase 3's manual step).
- A reviewer that fails or times out stops the run as "reviewer did not run"; it is never read as a pass (proven by `auto-gate.test.js`).
- A project with no reviewers, a supervised run, and a gate turned off behave exactly as today (proven by stays-silent cases in `auto-gate.test.js`).
- The run's final page lists, per phase, the reviewer's outcome and how many fix rounds it took (proven by `node --test packages/common/test/env-run-pages.test.js`).

## Decisions

1. **The reviewer is a bundled adapter, `claude`**, beside `coderabbit` in `BUNDLED_ADAPTERS`. It runs the person's own `claude` CLI headless, as `host/session.js` does, so it needs no key and no service. Rejected: a reviewer subagent inside the builder's session, which shares the builder's context and its blind spots.
2. **Read-only by construction.** The session is started with read and search tools only, in the spec's worktree. The project's hooks still run inside it.
3. **It is given three things**: the diff, the phase file, and the spec's acceptance criteria with their proofs. It is asked whether the diff does what the phase says, whether each criterion this phase claims is really proven by the named test, and for correctness bugs. It returns JSON lines in the generic reviewer shape, so the page code does not change.
4. **Blocking means level `error`.** Warnings and notes stay advisory, as every finding is today.
5. **Fix, re-review, then stop.** The builder gets the blocking findings as text, fixes, and the engine reviews the new diff. The limit is the run's `maxFixAttempts`, shared in spirit with red tests but counted separately. Rejected: stop at once (too many interruptions), and commit-and-flag (no gate at all).
6. **The engine enforces it, not the skill.** `review-gate.cjs` already refuses `git commit` while the gate is armed; it gains one more reason. A skill instruction alone is a request.
7. **Not run is not a pass.** A reviewer that failed is cannot-tell, and here the harmless branch is to stop and ask. The need offers the engine's recorded bypass (`.claude/rules/offered-unblocks.md`): "Commit this phase unreviewed", once per phase, answered only by the operator.
8. **On by default where a reviewer is configured**: `auto.gate` is `"blocking"` unless set to `"off"`. A project with no reviewers has nothing to gate on and is unchanged, and its run page says "unreviewed".
9. **A supervised phase is unchanged.** A person is the gate there. Findings stay checks.
10. **This repo turns it on**, by adding the `claude` reviewer to `specs/.core/env.config.json` in phase 3.

## Solution overview

`reviewers/claude.js` builds the prompt from the diff file, the phase file and
the overview's criteria, runs `claude -p` with a read-only tool list and a
timeout, and parses findings. `spec-env review … --snapshot` already runs
reviewers and caches by diff hash; it now writes `gate: { blocking, ran }`
beside the checks and prints it in `--json`. `review-gate.cjs` reads that for
a spec whose run record is auto with the gate on. `autonomous.md` step 2
becomes: render, read the gate, fix and re-render while blocking and under the
limit, then commit or stop. `run phase` records `review: { outcome, rounds }`,
which `runpage.js` shows.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Config key | add | `review.reviewers[].use: "claude"` (`model`, `timeoutMs` optional) |
| Config key | add | `auto.gate`: `"blocking"` (default with a reviewer) or `"off"` |
| Business rule | update | auto: a phase is not committed over a blocking finding or an unrun review |
| Hook | update | `review-gate.cjs` refuses the commit, with an `offer` for the unrun case |
| Run record | update | `phases[].review { outcome, rounds }`; stop reason `review` |
| Skill/rule | update | `spec-next/autonomous.md` step 2 and stop conditions; `SKILL.md` "findings never gate" scoped to supervised |
| Route/UI | update | run page and final page: reviewer outcome per phase |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | The `claude` reviewer adapter | ✅ | [01-claude-reviewer.md](01-claude-reviewer.md) |
| 2 | The engine's gate on an auto commit | ✅ | [02-engine-gate.md](02-engine-gate.md) |
| 3 | The loop fixes, re-reviews and stops; this repo turns it on | ✅ | [03-loop-and-enable.md](03-loop-and-enable.md) |

## Open questions

- None

## Changelog

- 2026-12-11 — Spec created. Grilled: fix, re-review up to the fix limit, then stop.
- 2026-12-16 — Phase 1: the adapter shape gains an optional `prepare(entry, ctx)`, which writes the diff and the prompt under the worktree's gitignored `.spec-env/reviewers/` (outside the diff, inside what the session may Read) and is cleaned up when the run settles. The pass marker is a bare `NO_FINDINGS` line. A timeout reports the runner's existing `timeout` state rather than `failed`; both read as "did not run", which is what phase 2 gates on. `timeout` (seconds) still works beside `timeoutMs`, and `timeoutMs` wins.
- 2026-12-16 — Phase 2: the gate's logic is `env/autogate.js`; the hook still decides nothing. The reviewers' reading (`gate`) lives in the checks cache, but the offers raised and bypasses taken live on the run record (`review: { offered, bypasses }`), because every render rewrites the cache. The bypass is `spec-env run unreviewed <spec>`, bound to the diff hash it was taken against, and refused unless the gate says `not-run`. `review gate --json` reports the auto gate under `auto`, beside `state`, so `/spec-next`'s pre-flight is unchanged. `run phase` judges `review.outcome` from the last reading, not the tree (the commit has emptied it), and takes `--rounds`; `run stop` takes `--kind review`. A typo in `auto.gate` leaves it on.
- 2026-12-16 — Phase 3: rebased the branch onto main before editing `autonomous.md`, which had moved on (deferred manual steps, `--steps-open`); conflicts in `run.js`, `config.js`, `cli.js` and `env-run.test.js` kept both sides. The proofs named `assets-autonomous.test.js` and `runpage.test.js` are the existing `assets-autonomous-run.test.js` and `env-run-pages.test.js`, extended rather than duplicated. A `stale` reading is re-rendered and is not a round. `docs/runbook.html` also updated: its reviewer step now names the `claude` reviewer.
- 2026-12-16 — Autonomous run: phases 1–3 built and committed (fe99b773, 257908af, 3427560f); ended on pause. No context compactions. Phase 3's manual step is deferred to the operator.
- 2026-12-16 — Completed; all phases done, tests green. Deferred, on the operator's answer: phase 3's manual step (a toy spec on auto from a hosted session, the reviewer blocking an uncovered function). It needs the landed code where the hub's hosted sessions run, so it is done after this lands.
