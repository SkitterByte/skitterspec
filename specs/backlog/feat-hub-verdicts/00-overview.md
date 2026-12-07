---
github_identifier: "#467"
github_url: "https://github.com/SkitterByte/skitterspec/issues/467"
---

# Verdicts and answers given on the hub

> **Type:** Feature
> **Name:** feat-hub-verdicts (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-07
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/467
> **Area:** packages/common/src/hub/{server,page,forward}.js, packages/common/src/env/serve.js, docs/
> **Epic:** epic-hub
> **Waits on:** feat-spec-page-questions
> **Docs:** hub, review

## Summary

A verdict that needs no reading, and a question with listed options, can be
answered on the hub itself without opening the spec's page. The answer takes
the same path into the project as one given on that page.

## Problem

Once the hub lists what needs you, each item is still a click away on
another server. For a `Commit & Continue` on a phase already read, or a
yes/no question, that trip adds nothing.

## Acceptance criteria

- A verdict pressed on the hub is claimed by the waiting agent exactly as one
  pressed on the spec page (proven by
  `node --test packages/common/test/hub-forward.test.js`).
- With the project's review server down, the hub shows the command to start
  it and sends nothing (proven by `hub-forward.test.js`).
- A verdict that carries notes is not offered inline; the row links to the
  page (proven by `hub-page.test.js`).
- The hub still refuses every write but the forward route (proven by
  `hub-server.test.js`).

## Decisions

1. **The hub forwards; it never writes a project's files.** It POSTs to the
   project's own review server, so there is one write path and one
   validation. Rejected: writing the pending store directly, a second writer
   of a file whose claim logic assumes one.
2. **Server down means no write.** The hub starts nothing (epic decision 1).
3. **Inline only where no reading is owed**: committing verdicts and listed
   options. `changes` and free-text answers go to the page, where the notes
   are.
4. **The stable token now admits a write.** It is accepted on the same terms
   as the review server's token, and `hub rotate` is the answer to a leaked
   link. The forward route is the hub's only write.
5. **A press is confirmed in place**: the row shows what was sent and to
   whom, and the hub never reports a verdict as taken until the project's
   server said so.

## Solution overview

`hub/forward.js` resolves a row to its project's server address and token
and relays the POST. `hub/page.js` adds the buttons the design allows for.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Route | add | POST `/<token>/_forward/<project>/<spec>` on the hub |
| Route/UI | update | hub rows carry verdict and option buttons |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Verdicts on the hub | ⬜ | [01-inline-verdicts.md](01-inline-verdicts.md) |
| 2 | Answers on the hub | ⬜ | [02-inline-answers.md](02-inline-answers.md) |

## Open questions

None.

## Changelog

- 2026-12-07 — Spec created.
