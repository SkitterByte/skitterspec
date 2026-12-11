---
github_issue_id: "#538"
---

# Phase 1 — Inbox store and mid-turn delivery ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a queued message reaches a busy session on its next tool call.

## Tasks

- [x] Confirm `PostToolUse` `additionalContext` reaches the model mid-turn
      in the installed CLI on macOS and Windows; record in Notes, and stop and
      re-plan if it does not
- [x] Inbox store: atomic write, list, mark delivered
- [x] Host route `POST /message` (paired), refusing a gone agent
- [x] `agent-inbox.cjs` hook: fast readdir, labelled context, mark delivered;
      silent and exit 0 on any failure
- [x] Tests (`agent-inbox.test.js`): queued → delivered, unpaired → 403,
      gone → refused, empty inbox → hook prints nothing; `pnpm build && pnpm test` green

## Notes

- 2026-12-11 — `PostToolUse` `hookSpecificOutput.additionalContext` reaches
  the model mid-turn. macOS (CLI 2.1.332) and Windows 11 in the VM (CLI
  2.1.326): a `claude -p` run whose hook injected "mention the word pineapple"
  after a Bash call answered with it on both. On Windows the hook command must
  be `node "${CLAUDE_PROJECT_DIR}/…"` with forward slashes, which is the form
  `env/hooks.js` already writes.
- 2026-12-11 — End to end on macOS: a headless session in this worktree ran
  `sleep 25`; `agent inbox send "SKS 3" …` queued a message during it; the
  hook handed it over after that tool call, marked it delivered, and the reply
  mentioned it.
- The message route is the hub's (`agent/<project>/<name>/message`), which
  writes the inbox on this machine directly — see the overview Changelog.

## Manual steps

- [x] Open a new terminal tab and start a Claude Code session in the spec's worktree
  ```sh
  cd "/Users/reubengreaves/code/skitterspec-wt/agent-inbox" && claude
  ```
- [x] In that session, type: Run the shell command 'sleep 60 && echo one' with the Bash tool, then run 'echo two', then reply in one sentence. Note the tab's agent name (`SKS <n>`) from its title
- [x] While it sleeps, in another terminal queue a message for it, putting its number in place of `<n>`
  ```sh
  node "/Users/reubengreaves/code/skitterspec-wt/agent-inbox/packages/skitterspec/bin/skitterspec.js" agent inbox send "SKS <n>" "mention the word pineapple in your next reply"
  ```
  - Result: the session's reply mentions pineapple

  - Sent from the page, 2026-12-11 14:01 UTC:

  ```result
  Run the shell command 'sleep 60 && echo one' with the Bash tool, then run 'echo two', then reply in one sentence.

    Ran 1 shell command

  The 60-second wait is running in the background, because this environment blocks a sleep in the foreground. I'll run echo two once it finishes.

  Baked for 4s · done 13:59

  Background command "Wait 60 seconds then print one" completed (exit code 0)

    Read 1 file

  Both commands ran: after the 60-second wait the first printed one, then echo two printed two. I also got your hub message and read it, so here is the word: pineapple.

  Cogitated for 4s · done 14:00
  ```

  - Judged pass: The tab's reply mentions pineapple after its next tool call, so the message was handed over mid-turn.
