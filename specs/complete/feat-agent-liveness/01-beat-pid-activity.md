---
github_issue_id: "#528"
---

# Phase 1 — Beat carries pid, activity, binding ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** every beat proves which process wrote it, what it is doing, and
which spec it holds. Proven by unit tests on the hook.

## Tasks

- [x] Measure, on macOS and in the Windows VM, which ancestor of the hook
      process is `claude`, and record the finding in Notes
- [x] Record `pid` and `pidStart` (the process start time) in the beat
- [x] Beat on `PreToolUse` with `tool` and a short target, at most one write
      a second; `Notification` keeps `waiting` with its event recorded
- [x] Add `skitterspec agent bind <spec>` / `unbind`, called by
      `/spec-start`, `/spec-next` and `/spec-resume`, writing `spec` to the
      session's roster entry; refuse a spec another live agent holds
- [x] Register the new hook events in the installed settings
- [x] Tests: beat fields, the throttle, a bind refused on a held spec, a bind
      with no session id is a no-op; `pnpm build && pnpm test` green

## Notes

- **Measured 2026-12-10, macOS:** a command Claude Code runs is a child of
  `claude`, directly or through one shell (`zsh` → `claude` → `-zsh` →
  Warp). So `claude` is the first ancestor of the hook that is not a shell.
  One `ps -A` under `LC_ALL=C` answers it in milliseconds.
- **Measured 2026-12-10, Windows VM:** the PowerShell walk parses correctly
  but takes 4.5s (a bare `Get-Process` takes 2s), which is too slow inline
  against the hook's 5s timeout. On Windows the lookup runs in a detached
  helper, which wrote its answer 2.9s later in the VM while the hook returned
  in 33ms. Under `vm` the chain is `prl_tools_service`, since no `claude`
  runs there, so a real Windows Claude Code session's ancestry is still
  unmeasured. Phase 2's manual step on Windows confirms it.
- **PreToolUse only, not PostToolUse.** PreToolUse names what the session is
  doing now, and PostToolUse would add a second node start to every tool call
  for nothing the hub shows.
- **`Notification` stays `waiting`.** A new state would drop the agent from
  today's hub until its next beat. The beat records `event: Notification`,
  and phase 2's roster reads that as `needs-you`.
- **Bash shows its description, never its command.** A command line can carry
  a token, and the hub shows this on a phone.
- A bind is refused only against a holder whose pid is running. A holder with
  no pid (a beat from before this phase) binds anyway and is named as
  contested (`.claude/rules/negative-checks.md` rule 4).
