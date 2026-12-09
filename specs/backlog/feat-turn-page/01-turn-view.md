---
github_issue_id: "#497"
---

# Phase 1 — The turn view and About, on a desktop ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a spec with a posted turn opens on it, one item at a time, with the
old tabs behind About; proven by `spec-page.test.js`.

## Tasks

- [ ] Merge `design/turn.css` into `assets/hub/hub.css`
- [ ] Draw the turn from `turn show`'s data (`design/pages/TTurn.html`,
      `TTurn2.html`, `TTurn3.html`): AgentMessage, TurnBar (done, current,
      New), the current item open, DoneItem and LaterItems lines
- [ ] Render the current item with the existing parts: QuestionCard,
      ScriptBox and the step screens, MessageStep, WaitStep, ProofStep,
      ReviewBar; done and later items carry no form
- [ ] Add the About view (`TAbout.html`): Summary, Spec, History and Reviews,
      with BackToTurn; open on the turn when one is posted, as today when not
- [ ] Tests: opens on the turn, only the current item is a form, About holds
      the four sections, no turn renders today's page unchanged;
      `pnpm build && pnpm test` green
- [ ] Docs: the turn view in `review`; run
      `node scripts/docs-freshness.js verify review`
