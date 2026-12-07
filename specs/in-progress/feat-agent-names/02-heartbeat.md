---
github_issue_id: "#460"
---

# Phase 2 — The heartbeat ✅

> **Status:** Done
> Spec: [00-overview.md](00-overview.md)

**Goal:** each session leaves a small state file the hub can read, proven by
the hook's tests.

## Tasks

- [x] Add `agent-beat.cjs` to `packages/common/assets/hooks`: write
      `agents/<session>.json` with name, project, cwd, state and time
- [x] Map events to states: prompt submitted is `working`, `Stop` and
      `Notification` are `waiting`, `SessionEnd` is `ended`
- [x] Wire the hook in `env/hooks.js` for the five events, only where
      `session.title` is `agent`
- [x] Write `remote: on` when `CLAUDE_CODE_BRIDGE_SESSION_ID` is set in the
      hook's environment, else `remote: unknown`; share the check with
      `detectReader` so the two cannot drift
- [x] Measure whether a hook's environment changes when Remote Control is
      switched on or off mid-session, and record the answer in `Notes`
- [x] Keep it fast and silent: no engine spawn, one file write, every failure
      swallowed
- [x] Return a name to the pool on `ended`, or when its file is a day old
- [x] Add `packages/common/test/agent-beat.test.js`: each event's state, a
      read-only state dir stays silent
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

- [x] Register the spike by hand: add this to the primary checkout's
      `.claude/settings.local.json` under `hooks` (merge with what is there)

  ```json
  "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "node /Users/reubengreaves/code/skitterspec-wt/agent-names/scripts/spikes/session-bridge-hook.cjs" }] }],
  "Stop": [{ "hooks": [{ "type": "command", "command": "node /Users/reubengreaves/code/skitterspec-wt/agent-names/scripts/spikes/session-bridge-hook.cjs" }] }]
  ```

- [x] Clear any old log, then start a new Claude Code session in the primary
      checkout with Remote Control **off**, and send one prompt (`say hi`)

  ```
  node /Users/reubengreaves/code/skitterspec-wt/agent-names/scripts/spikes/session-bridge-hook.cjs clean
  ```

- [x] In that same session, turn Remote Control **on** (`/remote-control`)
      and send one prompt from the phone (`say hi again`)
- [x] Turn Remote Control **off** again and send one more prompt from the
      terminal (`one more`)
- [x] Read the answer: `changed mid-session: YES` or `no`

  ```
  node /Users/reubengreaves/code/skitterspec-wt/agent-names/scripts/spikes/session-bridge-hook.cjs summary
  ```

- [x] Take the two spike entries back out of `.claude/settings.local.json`

## Notes

The spike is `scripts/spikes/session-bridge-hook.cjs`. It logs only whether
`CLAUDE_CODE_BRIDGE_SESSION_ID` is set on each event, never its value, to
the OS temp dir. The answer decides what decision 10 says on the hub page:
a YES means the marker follows the switch on the next beat; a no means it
reflects how the session started.

The heartbeat registers only in agent mode (`hooksFor(config)`, a `when` on
each entry), so turning the mode on takes a `skitterspec update`. The hook
re-reads the config itself, so turning it off needs nothing. The number pool
reads the beats: an `ended` beat frees a number at once, and a fresh beat
keeps a session that rarely prompts alive.

**Measured (2026-12-07), one session (`202ce84c`):** `changed mid-session:
YES`. The beats read `UserPromptSubmit:on → Stop:on → UserPromptSubmit:on →
Stop:on → UserPromptSubmit:off → Stop:off`. The session started with Remote
Control already on, so on → off was seen directly and off → on was not; the
hook reads the variable fresh on every event, so it follows the switch in
either direction on the next beat. Decision 10's first branch holds: the
marker follows the switch, a beat late. The spike was taken back out of
`.claude/settings.local.json` (`hooks left: none`).
