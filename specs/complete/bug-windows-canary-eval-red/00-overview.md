---
github_identifier: "#652"
github_url: "https://github.com/SkitterByte/skitterspec/issues/652"
---

# Bug: Windows CI red on the 25.10.0 release

> **Type:** Bug
> **Name:** bug-windows-canary-eval-red (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/652
> **Author:** Reuben Greaves
> **Raised:** 2026-12-21
> **Area:** `packages/common/src/canary.js`, `packages/common/src/eval/run.js`, their two test files, `docs/reference.html`
> **Docs:** reference

## Symptom

The `windows (node 24)` job failed on all three release pushes of 2026-12-21
(`skitterspec@25.10.0`, `skitterspec-github@5.9.0`,
`skitterspec-azure-boards@5.9.0`) and on main's CI run, with the same three
tests red each time. Each `stage` job was skipped, so nothing is on npm.

```
✖ run --drill stall: the session is ended mid-turn, resumed once, and the run completes
  {"expected":"the session ended by the drill","seen":"no start time was recorded with the pid","why":"the drill could not end it"}
✖ run --drill stall: a run that completes with no resume fails the drill, naming both
  + 'the session ended by the drill'
  - 'one automatic resume after the kill'
✖ a real run puts the engine under test first on the session PATH, not the global one
  exec "C:\\hostedtoolcache\\windows\\node\\24.24.0\\x64\\node.exe" "D:\\a\\skitterspec\\…\\skitterspec.js" "$@"
```

Main was last pushed on 2026-12-16, so Windows had not run the canary or the
eval's PATH shim before this release.

## Root cause

Two separate causes, both Windows-only.

- **The stall drill.** `killSession` (`canary.js`) signals a pid only while its
  start time matches the one the host recorded, and `procStart`
  (`env/sandbox.js:29`) returns null on `win32` by design: no `ps`, so
  cannot-tell, so no signal. `canary run --drill stall` therefore built a whole
  scratch project on Windows and then failed at the kill. The two drill tests
  expect the kill and ran on every platform.
- **The PATH shim.** `pathHook` (`eval/run.js`) wrote
  `export PATH="C:\\…\\bin":"$PATH"` for the session's shell. That shell is Git
  Bash on Windows, whose PATH is colon-separated, so the entry split at the
  drive colon and named nothing. The test also compared the `sh` shim's text
  with a raw path, while the shim quotes paths as JSON (doubled backslashes).

## Failing test (red)

- `packages/common/test/canary.test.js` — "run --drill stall on Windows is
  refused before anything is built, saying why" and "only the stall drill, and
  only on Windows, is refused". Red: `canary.drillRefusal is not a function`.
- `packages/common/test/eval-run.test.js` — "the PATH hook names a Windows
  directory the way its shell reads one". Red: `shPath is not a function`.

Run: `node --test packages/common/test/canary.test.js packages/common/test/eval-run.test.js`.
Both are driven with an injected platform, so they are red and green on any
machine. The three tests that failed in CI are proven only by a Windows run.

## Fix

- [x] `canary run --drill stall` on Windows is refused up front, by name,
      pointing at `--drill host`; nothing is built and no result is written.
      The two stall-drill tests are skipped on `win32` with that reason.
- [x] `pathHook` writes a drive-letter directory in the shell's form
      (`/c/…`); the PATH test compares against the same form and the shim's
      JSON-quoted path.
- [x] `docs/reference.html` says the stall drill is refused on Windows.
- [x] New tests green; `pnpm test` green.
- [x] The branch's `windows (node 24)` CI job is green.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `skitterspec canary run --drill stall` exits 1 on Windows before building |
| CLI command | update | `skitterspec eval run` session PATH entry on Windows is `/c/…` |

## Changelog

- 2026-12-21 — Bug reproduced; failing tests added (red).
- 2026-12-21 — Decided: refuse the stall drill on Windows rather than add a
  Windows start-time reader. `procStart` also feeds agent liveness
  (`host/roster.js`, `env/binding.js`), so a new reader would change what
  counts as a live agent on Windows, and the drill's second test relies on a
  SIGTERM handler that Windows does not run.
- 2026-12-21 — Fixed: drill refusal, shell-form PATH, tests; suite green.
- 2026-12-21 — The live-round-trip CRLF failure reported with this is not in
  these runs; it was pinned by `c2f0b224` on 2026-12-16.
- 2026-12-21 — Windows proven: the branch's `windows (node 24)` job passed (CI run 50826426187).
- 2026-12-21 — Completed; fix done, tests green on macOS, Linux and Windows.
