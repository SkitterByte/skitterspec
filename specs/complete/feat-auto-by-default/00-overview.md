---
github_identifier: "#647"
github_url: "https://github.com/SkitterByte/skitterspec/issues/647"
---

# Auto by default: no verdict stop on a green phase

> **Type:** Feature
> **Name:** feat-auto-by-default (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/647
> **Author:** Reuben Greaves
> **Raised:** 2026-12-18
> **Area:** specs/.core/env.config.json, packages/common/src/env/run.js, packages/common/src/eval/{classify,transcript}.js, packages/common/src/eval/scenarios/, packages/common/assets/skills/{spec-init,spec-bug,no-spec}/SKILL.md, docs/reference.html
> **Run:** auto
> **Docs:** reference

## Summary

A phase whose tests are green and whose independent review is clean is
committed without stopping for a verdict. This repo runs that way by default,
`/spec-init` asks new projects whether to, and `/spec-bug` and `/no-spec`
follow the same setting. The one stop left is the decision to land, which the
eval counts as needed.

## Problem

`skitterspec eval sessions --since 2026-12-16` shows 19 avoidable stops in 18
phases. 16 of them are `verdict-on-green`: a run that stopped for a verdict
when its tests were green. The way to skip those stops (`auto.default` in
`env.config.json`) already exists, but this repo never set it. `/spec-bug` and
`/no-spec` have no auto mode at all. The eval also counts a bug's or no-spec's
final page as `verdict-on-green`, even though that page asks whether to land,
which only a person decides.

## Acceptance criteria

- With this repo's config, a spec that has no `Run:` header resolves to auto
  (proven by a `run.test.js` case reading `specs/.core/env.config.json`, and by
  the phase 1 self-check).
- `eval run two-green-phases` without `--auto` in its prompt scores 0
  avoidable stops and 1 needed (`run-end`) on the stub Claude (proven by
  `eval-run.test.js` and the phase 1 self-check).
- `/spec-init` asks for the run mode and writes `auto.default` only when the
  answer is auto. With no answer the shipped fallback stays `supervised`
  (proven by a `spec-init` asset test).
- Under auto, `/spec-bug` and `/no-spec` stop only on their final page, and the
  eval classes that page `run-end` (needed), never `verdict-on-green` (proven
  by a new `bug-green` scenario and `eval-classify.test.js`).
- A spec with `> **Run:** supervised` still stops on every phase (proven by a
  `run.test.js` case).

## Decisions

1. **Set it in this repo's config, and have `/spec-init` ask. The shipped
   fallback stays `supervised`.** An install that never chose keeps today's
   behaviour, so nothing changes for another team without them knowing.
   Rejected: flipping `DEFAULT_AUTO`, which would quietly change every existing
   install.
2. **`/spec-bug` and `/no-spec` follow `auto.default`.** Their green verdict
   stops are the same avoidable stop. Under auto they make no stop before
   their final page, and that page is the run's end.
3. **The final stop stays, and it is needed.** Landing is a person's decision,
   so the end page is classed with the existing `run-end` rule. Rejected:
   completing and landing without asking, because then nobody looks before the
   work reaches main.
4. **The proof is scripted, not usage.** A stub `eval run` with a default
   config is deterministic and costs nothing. Real-session numbers go in the
   completion report but are not asserted, because they depend on what gets
   worked on.
5. **`Run: supervised` stays the way out.** `/spec` already recommends it for
   anything that touches data, auth or a public surface, and a header beats
   the config.

## Solution overview

- Add `"auto": { "default": "auto" }` to `specs/.core/env.config.json`. The
  independent reviewer is already configured, so the auto review gate has
  something to gate on.
- `/spec-init` gains one question, "auto or supervised by default?", and writes
  the key only for auto.
- `/spec-bug` and `/no-spec` resolve the mode with `resolveRun`, the same as
  `/spec-next`. Under auto they run straight through to the final page and
  title it as a paused run end, which the transcript's `paused` signal already
  recognises.
- The eval: run the `two-green-phases` scenario without `--auto` against a
  fixture config that has `auto.default: auto`, and add a `bug-green` scenario.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Config key | update | this repo's `auto.default` → `auto` |
| Skill/rule | update | `/spec-init` asks for the run mode |
| Skill/rule | update | `/spec-bug`, `/no-spec` honour `auto.default` |
| Business rule | update | eval `run-end` covers bug/no-spec final pages |
| CLI command | add | eval scenarios `two-green-phases` (config-driven), `bug-green` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | This repo runs auto, and `/spec-init` asks | ✅ | [01-repo-default-and-init.md](01-repo-default-and-init.md) |
| 2 | `/spec-bug` and `/no-spec` follow auto, and their end page is `run-end` | ✅ | [02-bug-and-no-spec.md](02-bug-and-no-spec.md) |

## Open questions

- None

## Changelog

- 2026-12-18 — Spec created from the 12-16 to 12-18 eval (16 of 19 avoidable
  stops were `verdict-on-green`). Grilled: repo config plus an init question,
  with the shipped fallback unchanged; bug and no-spec included; the end stop
  stays and is needed; the proof is scripted.
- 2026-12-18 — Phase 1: both self-checks' `Expect:` lines were written in
  backticks, which `selfcheck` reads as cannot-tell; unquoted. `/spec-init`
  writes the key by hand in 0a rather than through `skitterspec settings`,
  which skills must not set.
- 2026-12-18 — Phase 2: both skills already stopped once, on their final
  page, so the change is that page under auto: the reviewers read the work
  first, and the title says the run paused for the final review, which the
  eval's existing `run-end` rule classes as needed. No classify rule changed.
- 2026-12-18 — Auto run built phases 1–2 and ended on pause; verdict
  Complete. Completed; all phases done, tests green. `index.html`
  re-read after docs impact flagged it; its one-line chips still hold.
