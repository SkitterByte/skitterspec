---
github_identifier: "#547"
github_url: "https://github.com/SkitterByte/skitterspec/issues/547"
---

# Hub follow-ups: phone fit, live updates, paired writes, discovery, ideas

> **Type:** Feature
> **Name:** feat-hub-followups (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/547
> **Author:** Reuben Greaves
> **Raised:** 2026-12-10
> **Area:** packages/common/src/hub/ (page.js, server.js, data.js), packages/common/assets/hub/, packages/common/src/env/ (serve.js, specpage.js), packages/common/src/host/ (pairing.js, verbs.js, drive.js), packages/common/src/tada/transcripts.js, packages/common/src/cli.js
> **Epic:** epic-hub-agents
> **Waits on:** none
> **Docs:** hub, review, reference

## Summary

Four follow-ups from the hosted-agents VM run, so the hub works end to end from a phone. The spec page inside a hub item grows to fit, so Send and Commit can be reached. Answers and verdicts sent from another device need a paired device. The hub lists every skitterspec project, including ones Claude Code never ran in. Ideas can be specced from the hub.

## Problem

On the VM run (2026-12-10), the framed spec page in a hub item stopped short of its bottom. The questions' Send and the verdict buttons could not be reached on the phone, and the workaround was opening the review page's own link. A hub item changed only on reload, so a started session looked like nothing had happened. Anyone holding the token link can answer and send verdicts, while starting a session already needs a paired device. A project Claude Code has never run in (`~/.claude/projects` has no entry) is invisible to the hub. Ideas waiting in `specs/ideas.md` cannot be seen or specced from the hub at all.

## Acceptance criteria

- On a phone-width viewport, a hub item's framed spec page shows its whole height, Send and verdict buttons included, and it keeps fitting as question cards arrive (proven by a hub page test asserting the fit script observes content growth, plus the phone check in phase 1)
- From a non-loopback address, posting an answer or verdict without a paired device is refused with 403; from a paired device or from loopback it succeeds. Reads stay token-only (proven by `paired-writes.test.js` against both the hub proxy and the review server)
- After `skitterspec init`, `update` or any `spec-env`/`host` command in a project, the hub lists it even with no `~/.claude/projects` entry. A recorded path that no longer exists is skipped, not deleted (proven by `project-registry.test.js`)
- A project's hub page lists its ideas. "Spec it" on a paired device starts a hosted `/spec` session whose grill questions arrive on that new spec's page (proven by `hub-ideas.test.js`, plus the phone check in phase 5)

## Decisions

1. **One spec, phone-first, and a member of `epic-hub-agents` that runs first.** The phases are ordered fit → pairing → discovery → ideas. The inbox and assign members build on its pairing helper, and the home member builds on its registry and Ideas. Separate specs were rejected because they mean more ceremony for small, related changes.
2. **Pairing gates writes made from off the machine.** Answers, verdicts, step results and drive all need a paired device on any non-loopback request, on both the hub and the direct review page. The review server reads the same pairing store (`~/.skitterspec/hub/pairs.json`), and the cookie is set so the review server sees it too. Reads stay token-only. Loopback stays exempt, because this machine is already trusted. Gating hub writes only was rejected because the direct link would still be a way round it.
3. **Projects register themselves.** `init`, `update`, `spec-env` and `host` record the repo in `~/.skitterspec/projects.json`. The hub reads that list together with Claude's `knownDirs`. A missing path is skipped and kept (`.claude/rules/negative-checks.md` rule 4). An explicit `hub add` was rejected because it is one more thing to remember.
4. **"Spec it" provisions before the grill.** The host's `spec` verb names the spec from the idea's title and runs `spec-env up --docs` first, so its questions reach a real spec page through the existing `spec-env ask` bridge. A hub-level question queue was rejected as new surface.
5. **Live updates are not this spec's.** `feat-hub-live-updates` owns them with server-sent events, and falls back to polling when the stream drops. Phase 2 is cancelled.
6. **Frame fit is a stopgap.** `feat-agent-feed` puts needs on the agent page itself, and `feat-hub-agents-home` removes the framed item. Phase 1 makes Send and verdicts reachable on a phone until then.

## Solution overview

- **Fit:** find out why `FIT_JS` stops short on the phone. Candidates: the spec page's own fixed/`100vh` layout, a `ResizeObserver` watching `body` while content grows elsewhere, or a load race with `QUESTIONS_SCRIPT`. Fix it with a failing test first.
- **Paired writes:** move `device()`/`verify` into a shared helper. `serve.js` POST routes call it when the request is not loopback. The refusal text names `skitterspec host pair`.
- **Registry:** `host/registry.js` (or `env/`) gets `record(dir)` and `list()`, with atomic writes. The hub data layer reads its union with `knownDirs`.
- **Ideas:** the hub project view lists `idea list --json` per project. Spec it posts to `_drive/<project>` with `verb=spec target=idea:<id>`. The `spec` verb's prompt carries the derived spec name.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route/UI | update | hub item frame fit script; project view gains an Ideas list |
| Endpoint | update | review server POST answer/verdict/step: paired device required off loopback |
| Endpoint | update | hub proxied POSTs: same rule |
| Config/state | add | `~/.skitterspec/projects.json` (project registry) |
| CLI command | update | `init`, `update`, `spec-env`, `host` record the project |
| Host verb | update | `spec idea:<id>` provisions a `--docs` worktree before the grill |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | The framed spec page fits on a phone | ✅ | [01-frame-fit.md](01-frame-fit.md) |
| 2 | Hub items update themselves | ➖ | [02-live-item.md](02-live-item.md) |
| 3 | Writes from off the machine need pairing | ✅ | [03-paired-writes.md](03-paired-writes.md) |
| 4 | The hub finds every skitterspec project | ✅ | [04-project-registry.md](04-project-registry.md) |
| 5 | Ideas on the hub, with Spec it | ✅ | [05-hub-ideas.md](05-hub-ideas.md) |

## Open questions

- None

## Changelog

- 2026-12-10 — Spec created from the follow-ups of feat-hub-hosted-agents.
- 2026-12-10 — Phase 1: the cause was CSS, not the fit script. `flex:1` (zero basis) ignored the fitted height; fixed with `flex:1 0 auto`. The bottom-bar padding task was not needed (the bar is sticky and in flow).
- 2026-12-10 — Joined `epic-hub-agents` and runs first. Phase 2 was cancelled because `feat-hub-live-updates` owns live updates with SSE (decision 5). Phase 1 was kept as a stopgap until the agent feed lands (decision 6). Phase 5's Ideas list is carried into the new home by `feat-hub-agents-home`.
- 2026-12-10 — Phase 3: the device cookie went host-wide (`Path=/`) so review pages see it; old path-scoped cookies are re-issued on the next hub visit. Drive keeps needing pairing even on loopback.
- 2026-12-10 — Phase 4: recorded projects join `--all-projects` only, not category scope. The registry is off under the test runner unless a file is named.
- 2026-12-10 — Phase 5 phone check: a paired phone saw no Spec it on a hub link opened from another app, because a SameSite=Strict cookie is not sent on a cross-site navigation. The device cookie is now SameSite=Lax (still never sent on a cross-site POST); a Strict one is re-issued as Lax on the next in-hub visit.
- 2026-12-10 — Phase 5 phone check: Spec it landed on Now (the new spec is not on the board until its next read), and the new spec's open question left it under Running (a spec with no folder yet read as specless). Spec it now opens a Starting item for it, and a spec being written with an open question goes to Needs you.
- 2026-12-10 — Phase 5 phone check passed: Spec it on #487 started feat-hosted-hub-relay-reach-the, and its grill questions were answered on its page. A visible sign that a hosted agent is working was left to feat-agent-liveness and feat-agent-feed.
- 2026-12-10 — Completed; phases 1, 3, 4 and 5 done, phase 2 cancelled for feat-hub-live-updates, tests green. A visible sign that a hosted agent is working is left to feat-agent-liveness and feat-agent-feed.
