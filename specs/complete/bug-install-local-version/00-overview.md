# Bug: install:local prints 0.0.0 instead of the installed version

> **Type:** Bug
> **Name:** bug-install-local-version
> **Author:** Reuben Greaves
> **Raised:** 2026-12-10
> **Area:** `scripts/install-local.js`
> **Docs:** none: dev-only release script; RELEASING.md already says what it prints

## Symptom

`pnpm install:local` installs the fresh tarballs, then reports each one as
`skitterspec: 0.0.0` rather than the version and commit it just installed.
The global install itself is right — `skitterspec --version` in a plain shell
prints `25.6.0 (a6b316b034ca)`.

```
$ pnpm exec skitterspec --version
0.0.0
$ pnpm exec sh -c 'command -v skitterspec'
…/skitterspec/node_modules/.bin/skitterspec
```

## Root cause

`scripts/install-local.js` asked for the version by bare name
(`run(d, ['--version'])`). Run as a pnpm script, PATH puts the workspace's
`node_modules/.bin` first, and its `skitterspec` is the workspace link to the
unbuilt package, whose `package.json` carries `0.0.0`. The report read that
copy, not the global one npm had just installed.

## Failing test (red)

`scripts/install-local.test.js` — *reports the version of the global bin it
installed, not a PATH-shadowing one*: a bare `--version` answers `0.0.0`, the
global bin answers `25.6.0 (…)`, and the report must show the latter. Paired
with *a global prefix npm cannot name reports cannot tell, not a guess*.
`node --test scripts/install-local.test.js`; red output was
`skitterspec: 0.0.0`.

## Fix

- [x] Resolve the global bin through `npm prefix -g` (`globalBin`) and ask that
      path for `--version`; `cannot tell` when npm cannot name the prefix
- [x] Failing test now passes (GREEN); `pnpm test` — 5815 passed, 0 failed
- [x] None further — the `--vm` side runs `vm <bin>` in the VM's own shell,
      which has no workspace `.bin` ahead of it

## Impact

_No external surface changes — internal refactor only._

## Changelog

- 2026-12-10 — Bug reproduced; failing test added (red).
- 2026-12-10 — Fixed: report asks the global bin npm installed into; test green.
- 2026-12-10 — Completed; fix done, tests green.
