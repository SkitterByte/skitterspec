---
github_issue_id: "#523"
---

# Phase 3 — Host-owned waits, restart re-attach, queue ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a hosted session that ends on a review, question or steps page is
woken when the answer lands, even across a host restart, and starts beyond
`host.maxSessions` queue.

## Tasks

- [ ] After each turn, read the gate, open questions and steps; wait in the
      host with no limit; wake the same session with the fixed claim prompt
- [ ] Refuse a session's own `review wait` / `ask wait` / `steps wait` with
      the end-your-turn note
- [ ] Persist each session's id, verb and wait window; on start, re-arm
      waits and resume with `claude --resume <id>`; mark mid-turn sessions interrupted
- [ ] Re-render the page after a "changes" verdict is worked (the spike's
      gap), by the fixed wake prompt naming it
- [ ] `host.maxSessions` (default 3): waiting sessions don't count, extra
      starts queue and can be cancelled
- [ ] Tests: `host-waits.test.js`, `host-restart.test.js`, `host-queue.test.js`
      with the CLI and engine stubbed; `pnpm test` green

## Manual steps

- [ ] Restart the host while a session waits on a verdict, then press it
  - Where: `skitterspec host stop` and `start` on the machine; the verdict
    from your phone
  - Result: the same session id wakes and acts on the verdict
