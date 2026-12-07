---
github_issue_id: "#469"
---

# Phase 2 — Answers on the hub ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a question with listed options can be answered on the hub, proven
by `hub-forward.test.js`.

## Tasks

- [ ] Forward an option answer to the project server's answer route
- [ ] Show option buttons on a question row; a free-text question links to
      its page
- [ ] Show an offered bypass with the engine's label verbatim and Cancel only
- [ ] Extend `hub-forward.test.js`: answered, already answered elsewhere,
      free text not offered
- [ ] Update `docs/hub.html` and run
      `node scripts/docs-freshness.js verify hub`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

- [ ] Answer one real question and press one real verdict from the phone's
      hub page, and check both tabs carried on
