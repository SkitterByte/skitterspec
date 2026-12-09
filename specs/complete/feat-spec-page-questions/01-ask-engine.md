---
github_issue_id: "#463"
---

# Phase 1 — The question store and its wait ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a question can be posted, answered and claimed once from the
command line, proven by `ask.test.js`.

## Tasks

- [x] Read `review wait` and `--claim-since` in `env/review.js` and record in
      `Notes` what is specific to a pass and what generalises
- [x] Extract the shared store and claim helpers without changing the review
      path's behaviour (its tests pass unchanged)
- [x] Add `env/ask.js`: a question has an id, text, options, whether free
      text is allowed, when it was asked, and its answer
- [x] Add `spec-env ask`, `ask wait --since`, `ask answer` and
      `ask --claim-since --json` to `cli.js`
- [x] Validate an incoming answer: a known question, a listed option or
      permitted free text, bounded length
- [x] Refuse to choose between two answers, and refuse an answer to a closed
      question; a corrupt store claims nothing
- [x] Add `packages/common/test/ask.test.js`, with the stays-silent cases: no
      questions, a question already answered, an empty store file
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

- **What generalised from the review path.** The wait window
  (`passesSince`) and the wait loop (`waitForPass`) only need items with a
  `code` and an `at`; both now take an `itemsOf` that names the held list, and
  the review path passes nothing and behaves as before. The sidecar reader's
  three states (missing is empty, unparseable is `corrupt`, never empty) moved
  to `env/sidecar.js`, which `readPending` and the question store share. The
  code mint is reused as it is.
- **What stays specific to a pass.** Supersede-within-a-render, the notes
  merge, `judgeVerdict`, the gate and the decision log. A question has none of
  these: its first answer wins and a second is refused.
- An answer typed in the tab is stored as already claimed, so it never wakes
  a wait. The page route that receives a page answer is phase 2's; until then
  the test writes the page's half through the engine.
- Re-show and the re-arm count are not carried over to `ask wait`; phase 3,
  where the skills wait on questions, decides whether they need them.
