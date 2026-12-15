---
github_identifier: "#609"
github_url: "https://github.com/SkitterByte/skitterspec/issues/609"
---

# Bug: two tabs both called SKS 1

> **Type:** Bug
> **Name:** bug-agent-name-shared
> **Author:** Reuben Greaves
> **Raised:** 2026-12-14
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/609
> **Area:** `packages/common/src/env/agents.js`
> **Docs:** reference

## Symptom

"I currently have two tabs called SKS 1". The record (`~/.skitterspec/hub/agents.json`) held `SKS 1` for one session (`bf1d5134`) and nothing for the other (`21ae2d0b`, beat `name: null`), while both tabs showed `SKS 1`.

## Root cause

`isLive` (`packages/common/src/env/agents.js:90`) treats an entry not seen for a day as gone. Session `bf1d5134` waited three days in `agent wait`, prompting nothing, so its number expired while its tab still read `SKS 1`, and a new tab was given `SKS 1`. On the first tab's next prompt it had no entry, its title named `SKS 1`, and `allocate`'s carry rule (`agents.js:174`), meant for a `/clear`, moved the entry from the running tab to it. Each tab's title changes only on its own prompt, so both kept reading `SKS 1`, and the two would keep taking it from each other.

## Failing test (red)

`packages/common/test/agent-names.test.js`:

- `allocate: a session idle for days whose process still runs keeps its number`
- `allocate: a tab titled with a number another running tab holds does not take it`
- stays silent: `allocate stays silent on a /clear in the same process: the new id still takes the name over`

`node --test packages/common/test/agent-names.test.js` → both fail with `actual: 1, expected: 2`.

## Fix

- [x] An entry whose heartbeat's process is proven running holds its number however long it has been idle; the day rule applies only when that cannot be told
- [x] The carry takes a number over only from a holder not proven running, or from one in the same process (a `/clear`); a tab in another running process keeps it, and the carrier gets the lowest free number
- [x] `agentName` reads this session's own beat too, and passes the binding module's `liveness`
- [x] Failing tests pass; `pnpm test` green

## Impact

_No external surface changes — internal refactor only._

## Changelog

- 2026-12-14 — Bug reproduced; failing test added (red).
- 2026-12-14 — Fixed: a running process keeps its number however long it idles, and a title no longer takes a number from another running tab; tests green.
- 2026-12-15 — Docs: reference.html said a session unseen for a day gives its number back; now says only once its process has stopped.
- 2026-12-15 — Completed; all phases done, tests green.
