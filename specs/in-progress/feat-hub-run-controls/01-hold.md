---
github_issue_id: "#593"
---

# Phase 1 — The hold: stop and release, enforced by the hook and the host ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a held session runs no tool and is not woken, on a CLI tab and under the host, and only a person can release it. Proven by in-process tests.

## Tasks

- [ ] Add `env/hold.js`: set, read and clear `holds/<session>.json` (`by`, `at`, `note`), written by rename; an unreadable file reads as held (the harmless branch is not running)
- [ ] `skitterspec agent hold <session|spec> [--note]` and `agent release`; list both in `commandsref.js`, `release` as person only
- [ ] `agent-inbox.cjs` on `PreToolUse`: one `stat`; while held, refuse with the fixed stop text and the note; refuse a Bash command that runs `agent release` in any session (decision 5). Register the hook for `PreToolUse` in the installed settings
- [ ] `agent-inbox.cjs` on `Stop`: a held session stops, and is not asked for a wait
- [ ] Host: `/stop` sets the hold; a held target is not launched by a wake or the watchdog; `resume` clears it and carries the session id from `stopped`
- [ ] Mark a held spec so `feat-run-stall-watchdog` raises nothing for it (decision 7)
- [ ] Add `agent-hold.test.js` and `host-stop-resume.test.js`, with stays-silent cases: no hold file, agent mode off, another session's hold
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done.
