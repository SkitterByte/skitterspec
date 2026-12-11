---
github_issue_id: "#559"
---

# Phase 3 — Agent page: feedback, cards, verdict bar ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a press on the agent page is seen at once, each need reads as one
card, and the verdict is as hard to miss as on the review page.

Raised on the phone check of phase 2 (2026-12-11): nothing showed after a
press until a slow reload; the needs ran together; a Done-only step showed a
Result box and Send result beside Done; Commit & Continue was a plain second
button that scrolled away.

## Tasks

- [x] Every press shows `Sending…` at once and disables its form's buttons;
      the need fades until the page comes back, which says Sent or why not
- [x] Measure a press end to end and the reload after it; bring both under
      a second where the hub is the cost (cache what it re-reads)
- [x] Each need is a card: its kind chip, title and `since` in one header
      line, then its body; nothing floats between cards
- [x] A step with no script shows its good result as text and offers only
      Done and Didn't work: no Result box, no Send result
- [x] The review need uses the review page's verdict bar, pinned to the
      bottom of the screen while a review is open
- [x] Tests (`agent-page.test.js`): the Sending script is wired on every
      form, one card per need, no Result box on a script-less step, the
      verdict bar is drawn for a review need; `pnpm build && pnpm test` green

- [x] The review server reads a spec from its own worktree's copy once it
      has one, not the base branch's left by a mid-spec land
- [x] A pressed verdict bar keeps its background; only its buttons fade

## Manual steps

- [x] Restart the hub on this branch's code
  - Where: any terminal on the Mac

  ```sh
  cd /Users/reubengreaves/code/skitterspec
  node /Users/reubengreaves/code/skitterspec-wt/agent-feed/packages/common/bin/skitterspec.js hub stop
  node /Users/reubengreaves/code/skitterspec-wt/agent-feed/packages/common/bin/skitterspec.js hub start --host 0.0.0.0
  ```

  - Result: it prints `skitterspec hub: started` and the same three addresses

- [x] Restart this project's review server on this branch's code
  - Where: any terminal on the Mac

  ```sh
  cd /Users/reubengreaves/code/skitterspec
  node /Users/reubengreaves/code/skitterspec-wt/agent-feed/packages/common/bin/skitterspec.js spec-env review serve --stop
  node /Users/reubengreaves/code/skitterspec-wt/agent-feed/packages/common/bin/skitterspec.js spec-env review serve --host 0.0.0.0
  ```

  - Result: it prints three new review addresses; the agent page keeps working through the hub

- [x] Open SKS 1's agent page on your phone, from the link SKS 1 gives in its chat
  - Where: your phone
  - Result: each need is its own card, and the verdict bar sits at the bottom of the screen

- [x] Press Done on this step, on the agent page
  - Where: your phone, the agent page
  - Result: `Sending…` shows at once, then the page says Sent and this step folds to its title
  - 2026-12-11 — Not yet: refused by the review server, which reads the base
    branch's copy until the resolver fix lands and it restarts.

- [x] Press Commit on the verdict bar
  - Where: your phone, the agent page
  - Result: `Sending…` shows at once, then Sent, and SKS 1 commits phase 3
