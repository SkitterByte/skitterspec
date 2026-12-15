---
github_issue_id: "#570"
---

# Phase 4 — Step cards that can fail, with pasted output ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a manual step is a card in the thread, answered Done / It didn't work / Skip for now (or its named outcomes), and pasted output reaches the agent (screens 5 and 7).

## Tasks

- [x] Render the step card: caption `Step · at the desk` with a where-to-run chip, title (step label cut to 50 chars), where text, script block with Copy, `white-space: pre-wrap` (decision 7)
- [x] Parse an optional `- Outcomes: A | B | C` bullet in `manual.js`; default chips Done / It didn't work / Skip for now; document it in `spec-format.md`
- [x] "It didn't work" opens a paste area in the reply box (Paste output button too); placeholders per chip ("What happened? Paste the output…", "Why skip? SKS 1 may reorder the steps")
- [x] Store pasted output under `<spec>.attachments/`, bounded (`steps.js` MAX_RESULT), shown on your message as `Terminal output · N lines`, and delivered with the reply as a problem with its text
- [x] Map outcomes onto `steps.js` kinds: Done → done, It didn't work → problem with output, Skip → a message the agent reads (no tick)
- [x] Show only the current step and one Next line; drop step tabs, the "Your turn 1 of 2" counter, numbered later steps and every "may change" label; remove the Steps tab
- [x] The header (project, spec name, tabs) stays pinned at the top; only the conversation scrolls (operator, 2026-12-15)
- [x] Add `thread-steps.test.js`: outcomes parsed, pre-wrap present, pasted output stored, bounded and escaped, problem reaches `steps --apply`
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done.
