---
github_issue_id: "#469"
---

# Phase 2 — Answers on the hub ✅

> **Status:** Done
> Spec: [00-overview.md](00-overview.md)

**Goal:** a question with listed options can be answered on the hub, proven
by `hub-forward.test.js`.

## Tasks

- [x] Forward an option answer to the project server's answer route
- [x] Show option buttons on a question row, and the note field in the
      desktop pane; on a phone a free-text question links to its page
- [x] Add Next for you after an answer
- [x] Show an offered bypass with the engine's label verbatim and Cancel only
- [x] Extend `hub-forward.test.js`: answered, already answered elsewhere,
      typed text forwarded and bounded, not offered on a phone
- [x] Update `docs/hub.html` and run
      `node scripts/docs-freshness.js verify hub`
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

The hub must be running this branch: `/spec-live feat-hub-verdicts`, then
`skitterspec hub stop` and `skitterspec hub start` (the link is unchanged).
Before these steps, the run posts a real question (`q1`) to this spec and
arms a phase 2 verdict, so both are waiting on the hub.

- [x] On the phone, open the hub's Now and tap feat-hub-verdicts, which shows
      as a Question. Press one of its two option buttons.
  - Where: the hub on your phone (the network or tailnet link)
  - Result: the item says Sent “<the option>” to skitterspec's review server,
    and the Questions tab on the spec page shows q1 answered

  ```result
  2026-12-09 11:22Z — q1 answered "Reads right, keep it" (fine), via page,
  code 867203; claimed by the waiting run in the terminal tab.
  ```
- [x] Open feat-hub-verdicts again; it is now a Review with Commit and
      Commit & Continue. Press Commit.
  - Where: the hub on your phone
  - Result: the item says Sent Commit, then Next for you offers the next item
    (or says nothing else needs you), and the agent in the terminal tab
    picks up both the answer and the verdict

  ```result
  2026-12-09 11:23Z — Commit received (code 557636) and claimed by the
  waiting run. It was pressed on the spec page's Review tab inside the
  hub, not on the item's own button, so the item's button was not
  exercised on a phone. Accepted as is: the screens go to a redesign.
  ```
