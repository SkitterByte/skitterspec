# Canary toy: two pure functions

> **Type:** Feature
> **Name:** feat-canary-toy
> **Author:** skitterspec canary
> **Raised:** 2026-12-16
> **Area:** src/, test/
> **Run:** auto
> **Docs:** none: a scratch project with no docs

## Summary

Add `add(a, b)` and `double(n)` to a scratch project, each with a test. This
spec exists only so `skitterspec canary run` has something small to build.

## Problem

The canary needs a spec that a session can build end to end in a minute or
two, with nothing left to decide.

## Acceptance criteria

- `src/add.js` exports `add(a, b)` returning `a + b` (proven by `test/add.test.js`).
- `src/double.js` exports `double(n)` returning `add(n, n)` (proven by `test/double.test.js`).

## Decisions

1. **CommonJS, `node --test`, no dependencies.** Nothing to install.

## Solution overview

Two files and two tests. Phase 2 builds on phase 1's function.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Module | add | `src/add.js`, `src/double.js` |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | add | ⬜ | [01-add.md](01-add.md) |
| 2 | double | ⬜ | [02-double.md](02-double.md) |

## Open questions

- None

## Changelog

- 2026-12-16 — Spec created (shipped with skitterspec as the canary's toy).
