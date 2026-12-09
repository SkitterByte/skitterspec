---
github_issue_id: "#517"
---

# Phase 1 — The statusline tee writes a usage snapshot ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** in agent mode every turn leaves a usage snapshot, and the user's
statusline prints exactly as before.

## Tasks

- [ ] Add `packages/common/assets/hooks/usage-tee.cjs`: read stdin, write
      `<hub state dir>/usage/<session_id>.json` atomically, run
      `session.statusLine.chain` with the same stdin and pass its stdout
      through; always exit 0; never chain to itself
- [ ] Share `stateDirFor` with `agent-beat.cjs` and `hubStateDir`, kept equal
      by a test, as the heartbeat does
- [ ] Register it in `env/hooks.js` as the project `statusLine` under the
      agent-mode `when`; on install record the previous command (project,
      else user settings) as `session.statusLine.chain`; report a replaced
      statusLine in `update`'s output
- [ ] Add `session.statusLine.chain` and `hub.usageWarnAt` to `env/config.js`
      and the settings listing
- [ ] Add `usage-tee.test.js`: snapshot written; chain output unchanged;
      missing/failing chain prints nothing, exits 0; self-chain refused;
      unwritable state dir still prints the chain; non-agent project writes
      nothing
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done

## Manual steps

- [ ] Run `skitterspec update` in this repo, open a new session, and check
      the claude-hud statusline looks as before and a snapshot appears
  - Where: any terminal on this Mac

  ```sh
  ls -la ~/.skitterspec/hub/usage/ && cat ~/.skitterspec/hub/usage/*.json | head -40
  ```

  - Result: one file per open session with `context.pct` and `limits`
