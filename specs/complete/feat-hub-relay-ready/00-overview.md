---
github_identifier: "#484"
github_url: "https://github.com/SkitterByte/skitterspec/issues/484"
---

# Relay-ready hub: machine id and verdict envelope

> **Type:** Feature
> **Name:** feat-hub-relay-ready (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-08
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/484
> **Area:** packages/common/src/env/{agents,hooks,review,serve}.js, packages/common/src/hub/{agents,data}.js, packages/common/assets/review/page.html, packages/common/src/cli.js, docs/
> **Epic:** epic-hub
> **Waits on:** none
> **Docs:** hub, review

## Summary

Two small changes that let a later online relay of the hub work without
rework. Every agent heartbeat says which machine it came from. Every verdict
says which phase and commit it was given against, so a verdict that arrives
late or twice cannot act on work that has moved on.

## Problem

The hub was weighed as an online service (2026-12-08). The conclusion was to
relay the local hub rather than move it: the hub sends its model up over an
outbound connection and collects queued verdicts. Two facts it relies on are
not recorded today. A heartbeat (`session`, `name`, `project`, `cwd`,
`state`, `at`, `remote`) does not say which machine it came from, so beats
from two machines cannot be told apart. A verdict
(`{ version: 1, spec, generatedAt, action, … }`) does not say what it was
given against. A resend also mints a new code, so a queued verdict delivered
twice could be claimed twice, or claimed after the phase moved on. Both are
cheap to fix now and costly once a relay exists.

## Acceptance criteria

- Every heartbeat the `agent-beat` hook writes carries `machine: { id, label }`,
  and the id is the same across beats and restarts (proven by
  `node --test packages/common/test/agent-beat.test.js`).
- The hub model carries each agent's machine, and the hub page renders
  byte-identically to before (proven by `hub-page.test.js`).
- A beat with no `machine` (written before this) is still listed (proven by
  `hub-agents.test.js`).
- A verdict carries `phase`, `head` and a per-press `passId`. A second
  receipt of the same `passId` returns the first code, or `spent` once it was
  claimed or replaced, and never mints a second (proven by
  `env-review-envelope.test.js`).
- A pass whose `phase` or `head` no longer matches the spec is refused at
  claim time, left pending, and the refusal names what it was for and what is
  current (proven by `env-review-envelope.test.js`).
- A pass with none of the new fields claims exactly as it does today (proven
  by `env-review-envelope.test.js`).

## Decisions

1. **Relay, not move.** This spec builds no relay. It records the two facts a
   relay needs and changes nothing a reader sees, apart from the stale-pass
   refusal. Rejected: a hosted hub, because it cannot read worktrees,
   unpushed work, gates or heartbeats.
2. **The machine id is minted, and the label is separate.** A random id is
   minted once into `~/.skitterspec/hub/machine.json` with a `label` that defaults
   to the short hostname and can be edited there. Rejected: the hostname as
   the id, because it changes when a machine is renamed and puts the
   machine's name into every beat.
3. **Record only; nothing is drawn.** A local hub only ever sees one machine,
   so a label would be noise. The relay spec decides how to show it.
4. **The envelope is `phase` + `head` + `passId`, minted by the page.**
   `phase` is the phase the render names (`--phase`), else the armed gate's,
   else null (authoring and mid-run pages). `head` is the commit the page was
   rendered from, and only when it reads the spec's own worktree. `passId`
   is new on every press, and a retry of that press resends it. Supersede by
   render (`addPending`) stays as it is.
5. **Receipt is idempotent on `passId`.** A known id in the pending store
   returns its code. An id in the store's `spent` list (claimed, or replaced
   by a later press from its page) returns `spent`. Neither mints a code.
   Decisions also record their `passId`, for the audit trail.
6. **A stale pass is refused at claim time and left pending.** Refusing at
   receipt was rejected: the reader would lose a pass the operator might
   still want to read. The refusal names the phase and head the pass was
   for and what is current, and says to re-render. Rejected: claiming it
   as `discuss`, which is a quieter way of acting on stale input.
7. **A pass with no envelope fields is the cannot-tell case**, so it claims
   as it does today (`negative-checks.md` rule 4). Refusing it would break
   every page open before this ships.
8. **It joins `epic-hub` with no wait.** It shares `serve.js` with
   `feat-hub-verdicts` and `page.html` with `feat-spec-page-questions`. The
   epic's clash report is the right place for that. `feat-hub-verdicts`
   forwards the blob verbatim, so it inherits the envelope without a change.

## Solution overview

Phase 1: the `agent-beat` hook gains `machineIdentity(stateDir)` (read, or mint
`machine.json`) and writes `machine` into each beat.
`hub/agents.js` carries it into each agent in the model.
Phase 2: `page.html` adds `phase`, `head` and `passId` to every pass it
sends. `review.js` gains the receipt lookup by `passId` and a staleness
check in the claim path, which `--claim-since` and a claim by code both go
through. `serve.js` returns the existing code on a repeat, or `spent`.

```json
{ "version": 1, "spec": "feat-x", "generatedAt": "…", "phase": 2,
  "head": "abc1234", "passId": "…", "action": "commit-continue" }
```

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| File | add | `~/.skitterspec/hub/machine.json` `{ id, label }` |
| Schema | update | heartbeat `+machine { id, label }` |
| Schema | update | review pass `+phase`, `+head`, `+passId` (all optional) |
| Schema | update | decisions log entry `+passId`; pending store `+spent` (last 100 ids) |
| Business rule | add | a stale pass is refused at claim and stays pending |
| Business rule | update | receiving a known `passId` returns its code, mints none |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Machine id in every heartbeat | ✅ | [01-machine-id.md](01-machine-id.md) |
| 2 | Verdict envelope: phase, head, passId | ✅ | [02-verdict-envelope.md](02-verdict-envelope.md) |

## Open questions

None.

## Changelog

- 2026-12-08 — Spec created, after weighing an online hub (relay chosen over
  move).
- 2026-12-08 — Phase 1: the machine record lives in the hub state dir
  (`~/.skitterspec/hub/machine.json`, so `SKITTERSPEC_HUB_DIR` moves it with
  everything else) and is minted by the `agent-beat` hook rather than
  `env/agents.js`, which the copied hook cannot require. Minting links a temp
  file into place so two hooks racing on the first prompt agree on one id.
- 2026-12-08 — Phase 2: `spent` lives in the pending store, not the
  decisions log. A pass with no verdict writes no decision, and a press
  replaced by a later one from the same page must be refused too, or a late
  resend would bring back an answer the reader had changed. So the reply is
  `spent`, not `claimed`. A gate's phase is stored as typed (`"2"`), so both
  sides read it through `phaseNumber`. `head` is carried only when the page
  reads the spec's own worktree. A live spec's page reads the primary
  checkout, whose HEAD moves with every landing. Tests are in a new
  `env-review-envelope.test.js`.
- 2026-12-08 — Completed; all phases done, tests green. index and reference
  re-read against the change and stamped (no edits needed).
