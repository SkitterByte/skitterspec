---
github_issue_id: "#517"
---

# Phase 1 — The statusline tee writes a usage snapshot ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** in agent mode every turn leaves a usage snapshot, and the user's
statusline prints exactly as before.

## Tasks

- [x] Add `packages/common/assets/hooks/usage-tee.cjs`: read stdin, write
      `<hub state dir>/usage/<session_id>.json` atomically, run the user's own
      statusline with the same stdin and pass its stdout through; always exit
      0; never chain to itself
- [x] Share `stateDirFor` with `agent-beat.cjs` and `hubStateDir`, kept equal
      by a test, as the heartbeat does
- [x] Register it in `env/hooks.js` (`ensureStatusLine`) as the project
      `statusLine` in agent mode only; keep a statusLine the project already
      set and warn in `update`'s output; `removeHooks` takes ours back off
- [x] Add `hub.usageWarnAt` to `env/config.js` and the settings listing
- [x] Add `usage-tee.test.js`: snapshot written; chain output unchanged;
      missing/failing chain prints nothing, exits 0; self-chain refused;
      unwritable state dir still prints the chain; non-agent project writes
      nothing
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done

## Manual steps

- [x] Turn agent mode on in this worktree only, and register the tee in its
      uncommitted local settings
  - Where: a terminal on this Mac

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/hub-context-usage && node -e "const f='specs/.core/env.config.json',fs=require('fs'),c=JSON.parse(fs.readFileSync(f,'utf8'));c.session={...c.session,title:'agent'};fs.writeFileSync(f,JSON.stringify(c,null,2)+'\n')" && node -e "console.log(require('./packages/common/src/env/hooks.js').ensureStatusLine('.',{local:true,config:{session:{title:'agent'}}}))"
  ```

  - Result: `{ changed: true, reason: 'created' }` or `'added'`
- [x] Start a new Claude Code session in the worktree and send one prompt;
      the claude-hud statusline should look exactly as it does elsewhere
  - Where: a new terminal tab

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/hub-context-usage && claude
  ```

  - Result: same claude-hud lines as usual (say if it is blank or changed)
- [x] Check the snapshot the session left
  - Where: any terminal

  ```sh
  ls -la ~/.skitterspec/hub/usage/ && cat ~/.skitterspec/hub/usage/*.json | head -40
  ```

  - Result: a file for that session with `context.pct` and `limits`
- [x] Undo the trial setup, so nothing of it is committed
  - Where: any terminal

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/hub-context-usage && git checkout -- specs/.core/env.config.json && node -e "const f='.claude/settings.local.json',fs=require('fs'),c=JSON.parse(fs.readFileSync(f,'utf8'));delete c.statusLine;fs.writeFileSync(f,JSON.stringify(c,null,2)+'\n')"
  ```
