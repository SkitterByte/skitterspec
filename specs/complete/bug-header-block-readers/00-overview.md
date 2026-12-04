---
github_identifier: "#446"
github_url: "https://github.com/SkitterByte/skitterspec/issues/446"
---

# Bug: header readers take a field from anywhere in the file

> **Type:** Bug
> **Name:** bug-header-block-readers (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-04
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/446
> **Area:** packages/common/src/env/{run,specstate,epic,resume}.js, packages/sync-core/src/{normalize,summary,header}.js
> **Docs:** none: internal parsing fix, no documented behaviour changes

## Symptom

A spec whose body quotes the header grammar takes on the example's value.
`> **Run:** auto` inside a fenced block under `## Solution` makes
`parseRunHeader` answer `auto`, so the spec builds without stopping for
review. The same happens to `Status`, `Developer`, `Epic`, `Waits on`,
`Lanes`, `Area`, `Severity`, `Incident`, `Gating` and `Blocked on`, wherever
they are read. `feat-wait-reminders` hit it first: its own example held its
first build as parked.

## Root cause

Five readers match `^>\s*\*\*<Field>:\*\*` with the `m` flag over the whole
text: `headerValue` in `packages/common/src/env/run.js:40`, `header` in
`env/specstate.js:40` and `env/epic.js:36`, `read` in `specHeaders`
(`packages/sync-core/src/normalize.js:462`) and `headerValue` in
`sync-core/src/summary.js:149`. None knows where the header block ends or
skips fences. `env/resume.js` already reads the header block only
(feat-wait-reminders).

## Failing test (red)

`packages/common/test/header-block-readers.test.js` feeds each reader an
overview whose header block names nothing and whose body quotes every header in
a backtick fence, a tilde fence and below a `## `. Run with
`node --test packages/common/test/header-block-readers.test.js`.

```
✖ Run: in a fenced example does not make a run autonomous
  'auto' !== null
✖ spec state takes no Status, Developer or Epic from the body
  'Complete' !== null
✖ epic headers take no Epic, Waits on, Lanes or Area from the body
✖ the sync projection takes no push-time header from the body
✖ the ticket block carries no Gating or Blocked on quoted in the body
```

## Fix

- [x] Export `headerLines` and `headerValue` from `env/resume.js` and use them
      in `run.js`, `specstate.js` and `epic.js`
- [x] Add `sync-core/src/header.js` with the same reader (sync-core depends on
      no common package) and use it in `normalize.js` and `summary.js`; a twin
      test holds the two to one answer
- [x] Failing test now passes (GREEN); run `pnpm build` then `pnpm test`
- [x] Hardening: none beyond the twin test

## Impact

_No external surface changes — internal refactor only._

## Changelog

- 2026-12-04 — Bug reproduced; failing test added (red). Surfaced while
  completing feat-wait-reminders. No spec in this repo has a header below its
  first `## ` outside a fence, so the narrower read drops nothing.
- 2026-12-04 — Fixed: every header reader now reads the header block only,
  through `resume.js` in common and a twin `header.js` in sync-core; test
  green. Two sync-core readers matched `\s*(.+)`, which on an empty value
  could take the next line; the shared reader stops at the line end.
- 2026-12-04 — Completed; fix done, tests green.
