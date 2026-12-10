---
github_issue_id: "#523"
---

# Phase 3 — Host-owned waits, restart re-attach, queue ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a hosted session that ends on a review, question or steps page is
woken when the answer lands, even across a host restart, and starts beyond
`host.maxSessions` queue.

## Tasks

- [x] After each turn, read the gate, open questions and steps; wait in the
      host with no limit; wake the same session with the fixed claim prompt
- [x] Refuse a session's own `review wait` / `ask wait` / `steps wait` with
      the end-your-turn note
- [x] Persist each session's id, verb and wait window; on start, re-arm
      waits and resume with `claude --resume <id>`; mark mid-turn sessions interrupted
- [x] Re-render the page after a "changes" verdict is worked (the spike's
      gap), by the fixed wake prompt naming it
- [x] `host.maxSessions` (default 3): waiting sessions don't count, extra
      starts queue and can be cancelled
- [x] Tests: `host-waits.test.js` (waits, restart and queue in one file)
      with the CLI and engine stubbed; `pnpm test` green

## Manual steps

- [x] Restart the host while a session waits on a verdict, then press it
  - Where: `skitterspec host stop` and `start` on the machine; the verdict
    from your phone
  - Result: the same session id wakes and acts on the verdict
  - Done 2026-12-10 on toy `chore-host-toy`: the host was restarted while
    `ee49b569` waited on its review. It came back waiting on the same
    window, and the Commit pressed on the phone woke `ee49b569`, which
    committed `08824798` and ended
