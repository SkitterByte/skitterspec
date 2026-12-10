---
github_issue_id: "#528"
---

# Phase 1 — Beat carries pid, activity, binding ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** every beat proves which process wrote it, what it is doing, and
which spec it holds. Proven by unit tests on the hook.

## Tasks

- [ ] Measure, on macOS and in the Windows VM, which ancestor of the hook
      process is `claude`, and record the finding in Notes
- [ ] Record `pid` and `pidStart` (the process start time) in the beat
- [ ] Beat on `PreToolUse`/`PostToolUse` with `tool` and a short target,
      at most one write a second; `Notification` → `needs-you`
- [ ] Add `skitterspec agent bind <spec>` / `unbind`, called by
      `/spec-start`, `/spec-next` and `/spec-resume`, writing `spec` to the
      session's roster entry; refuse a spec another live agent holds
- [ ] Register the new hook events in the installed settings
- [ ] Tests: beat fields, the throttle, a bind refused on a held spec, a bind
      with no session id is a no-op; `pnpm build && pnpm test` green
