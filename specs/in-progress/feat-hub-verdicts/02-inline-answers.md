---
github_issue_id: "#469"
---

# Phase 2 — Answers on the hub 🔄

> **Status:** In progress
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

- [ ] Answer one real question and press one real verdict from the phone's
      hub page, and check both tabs carried on
