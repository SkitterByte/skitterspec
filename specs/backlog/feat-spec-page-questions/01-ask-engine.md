---
github_issue_id: "#463"
---

# Phase 1 — The question store and its wait ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a question can be posted, answered and claimed once from the
command line, proven by `ask.test.js`.

## Tasks

- [ ] Read `review wait` and `--claim-since` in `env/review.js` and record in
      `Notes` what is specific to a pass and what generalises
- [ ] Extract the shared store and claim helpers without changing the review
      path's behaviour (its tests pass unchanged)
- [ ] Add `env/ask.js`: a question has an id, text, options, whether free
      text is allowed, when it was asked, and its answer
- [ ] Add `spec-env ask`, `ask wait --since`, `ask answer` and
      `ask --claim-since --json` to `cli.js`
- [ ] Validate an incoming answer: a known question, a listed option or
      permitted free text, bounded length
- [ ] Refuse to choose between two answers, and refuse an answer to a closed
      question; a corrupt store claims nothing
- [ ] Add `packages/common/test/ask.test.js`, with the stays-silent cases: no
      questions, a question already answered, an empty store file
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done
