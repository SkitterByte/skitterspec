---
github_issue_id: "#521"
---

# Phase 1 — Questions tab: live, one Send, no reset ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the spec page's Questions tab handles a stream of questions: new
ones appear without a reload, one Send answers every question chosen, and
choosing on one never clears another.

## Tasks

- [ ] Poll the questions store from the open page and add new questions
      without re-rendering the ones being answered (`specpage.js`)
- [ ] Replace per-card Send with one Send for every question that has a
      choice or note; leave the unanswered ones open
- [ ] Keep each card's unsent choice and note across polls and sends
- [ ] Accept a batch POST of answers on the review server, first answer wins
      per question, as `ask answer` does (`env/ask.js`, `forward.js`)
- [ ] Apply the same to the hub's Questions view (`hub/page.js`)
- [ ] Tests: `packages/common/test/specpage-questions.test.js` (batch answer,
      first-wins, no reset), and the asset tests after `pnpm build`;
      `pnpm test` green

## Manual steps

- [ ] Answer three questions in one Send from your phone
  - Where: a spec page with three questions posted by
    `spec-env ask` while the page is open
  - Result: all three appear without a reload, one Send answers them all,
    and no choice was cleared on the way
