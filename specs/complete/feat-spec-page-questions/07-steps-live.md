---
github_issue_id: "#491"
---

# Phase 7 — Steps answered while the run waits ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** a run stopped at manual steps waits on them as it waits on a
review, and says on the page whether each result passed, proven by
`spec-steps.test.js` and one real run from a phone.

Split out of phase 5 on 2026-12-08, when phase 5 was re-scoped onto
`env/manual.js` (`feat-manual-steps-inline`). Decisions 15, 17, 24 to 27.

## Tasks

- [x] Add `spec-env steps wait <spec> --since` and `--claim-since`, sharing
      the ask wait (`waitForPass` with `itemsOf`); have `/spec-next` end a
      manual-steps stop waiting on it, under a banner in
      `assets/skills/spec-diff/ask-wait.md`
- [x] On a claimed result, have the skill judge it against the step's
      `Result:` line and record pass, fail or problem with one line of why,
      shown under the result on the page
- [x] Add the problem kind: "Something went wrong" on every step that sends
      something back, the `{kind, reason, text}` post, a replacement script
      marked under the old one, and earlier attempts kept
      (`PStepWrong`, `PStepWrongFix`, `PStepFail`, `PStepWaitWrong`)
- [x] Add the result states of decision 25: empty, draft, sent, read, then
      the verdict; a sent result is read-only, with "Send a new result"
- [x] Add the spec page's script: Paste where the clipboard is available,
      drafts in `localStorage`, and the message blanks filling the preview
      (`PStepMessage`); the form still works with script off
- [x] Add the `text` block (a message to send, blanks named) and the
      `Waiting on:` line to the grammar, the format rule and the page
      (`PStepWait`)
- [x] Extend `spec-steps.test.js`: the wait over a store gaining a result,
      two results in one window, a problem post, a draft never sent
- [x] Update `docs/review.html` and run
      `node scripts/docs-freshness.js verify review`
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

- [x] With a run stopped at its manual steps and its tab left alone, send a
      result from the phone and check the page shows pass or fail and the
      next step, without touching the terminal
  - Where: the spec's page on the phone; type the line, no console needed

  ```sql
  SELECT 'judged from the phone' AS probe;
  ```

  - Result: it prints judged from the phone

  - Sent from the page, 2026-12-09 10:42 UTC:

  ```result
  Judges from phone
  ```

  - Judged fail: Expected it to print 'judged from the phone'; this says 'Judges from phone'. Send a new result with the exact line for a pass.

  - Sent from the page, 2026-12-09 10:44 UTC:

  ```result
  Judged from phone
  ```

  - Judged pass: Judged from phone matches the expected line apart from a dropped 'the', which a typed probe can lose. Step 2 is next.

  - Problem from the page, 2026-12-09 10:50 UTC: It ran, but something looks off

  ```result
  Should've worked
  ```

  - Judged problem: Agreed, it should have. The server dropped the reason you picked, then showed the refusal at an address one folder too deep, hence the 404. Both are fixed and this post came through.

- [x] On the same step, press Something went wrong, send a problem, and
      check the run reads it and answers under it on the page
