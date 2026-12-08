---
github_issue_id: "#466"
---

# Phase 4 — Questions on the hub ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** the hub lists every open question, proven by `hub-page.test.js`.

## Tasks

- [x] Add open questions to `status --board --json` rows, so the terminal
      board and the hub agree
- [x] Show them under Needs you on the hub with the question text and a link
      to the spec page
- [x] Extend `hub-page.test.js`: one open question, none, an unreadable store
      named and not counted
- [x] Update `docs/hub.html` and run
      `node scripts/docs-freshness.js verify hub`
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

- **A new next action, `answer`.** An open question ranks after a pass
  someone already sent and before an armed gate: an agent is waiting on it.
  It maps to the hub's existing `question` type. An unreadable store is not
  counted and hides nothing behind it; the row carries `questionsUnreadable`
  and the hub's item says so.
- **The board and the hub read one list.** `readNextInputs` reads the open
  questions once; the row carries them into `status --board --json`, and the
  hub draws them from there.
- **Answering inside the hub works too.** The hub embeds the spec's page,
  which opens on Questions, so it now forwards a POST to `<spec>/answer`
  (its second write) and passes the form's redirect back rewritten to the
  hub's address. Found while building; not in the task list.
