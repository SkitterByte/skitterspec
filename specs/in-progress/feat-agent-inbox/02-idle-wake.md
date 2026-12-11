---
github_issue_id: "#539"
---

# Phase 2 — Idle wake: one agent wait ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** an idle CLI tab wakes on a message, a verdict or an answer.

## Tasks

- [x] `skitterspec agent wait --since <t>`: watch inbox, review and ask stores;
      exit naming what arrived; refuse a second wait for the same session
- [x] Stop hook: if no wait is armed for this session, block once asking for it
- [x] Update the turn-end wait in the rules and review-wait docs so an agent
      session arms `agent wait` in place of `review wait`
- [x] Tests (`agent-wait.test.js`): each wake source, a duplicate refused, a
      verdict before a message wins by order; `pnpm build && pnpm test` green

## Notes

- 2026-12-11 — `agent wait` also wakes on a Steps press, since `turn.md`
  waits on steps as often as on a verdict. Without it there would be two waits.
- 2026-12-11 — The Stop hook asks only `CLAUDE_CODE_ENTRYPOINT=cli`: `claude -p`
  and the host's sessions say `sdk-cli`, and a headless run asked to keep a
  wait would never end. On Stop it also hands over messages sent while the
  last reply was being written.
- 2026-12-11 — Checked live: a wait woke on a message queued from another
  process, a second wait for the session was refused, and
  `agent inbox --claim` handed the message over.

## Manual steps

- [x] Open a new terminal tab and start Claude Code in the spec's worktree, with the worktree's own skitterspec first on PATH
  ```sh
  cd "/Users/reubengreaves/code/skitterspec-wt/agent-inbox" && PATH="$PWD/node_modules/.bin:$PATH" claude
  ```
- [x] In that session, type: say hello. Its Stop hook asks it to arm `skitterspec agent wait`; let it, and wait until the turn ends. Note the tab's agent name (`SKS <n>`) from its title
- [x] With the tab idle, in another terminal queue a message for it, putting its number in place of `<n>`
  ```sh
  node "/Users/reubengreaves/code/skitterspec-wt/agent-inbox/packages/skitterspec/bin/skitterspec.js" agent inbox send "SKS <n>" "reply with the word pineapple"
  ```
  - Result: within 5s the idle tab starts a turn on its own and replies with pineapple

  - Sent from the page, 2026-12-11 14:11 UTC:

  ```result
  Hi. This session is in the feat/agent-inbox worktree. It has uncommitted changes across the agent-inbox hook, agentcmd.js, cli.js, env/hooks.js and the review-wait skill docs. There are also two new untracked files, agentwait.js and its test. What would you like to work on?

  Ran 3 stop hooks
  Stop hook reported a problem
  This is an agent session, and nothing will wake it once it goes idle: no `skitterspec agent wait` is armed. Start one in the background (run_in_background), then end your turn without saying anything more about it:

  skitterspec agent wait --since 2026-12-11T14:10:36.194Z

  It exits on a message from the hub, a review verdict or an answer for your spec, and prints the command that picks it up. Arm it in place of `spec-env review wait`, `ask wait` or `steps wait`: one wait per session, never two. If one is already running in the background, or the operator said not to wait, just end your turn.

    Ran 2 shell commands

  Ready when you are.

  Sautéed for 8s · done 14:10

  Background command "Wait for hub messages or verdicts" completed (exit code 0)

    Read 1 file

  I got a hub message, sent from the terminal at 14:11:10, asking me to reply with the word pineapple.

  Pineapple.

  Ran 3 stop hooks
  Stop hook reported a problem
  This is an agent session, and nothing will wake it once it goes idle: no `skitterspec agent wait` is armed. Start one in the background (run_in_background), then end your turn without saying anything more about it:

  skitterspec agent wait --since 2026-12-11T14:11:17.263Z

  It exits on a message from the hub, a review verdict or an answer for your spec, and prints the command that picks it up. Arm it in place of `spec-env review wait`, `ask wait` or `steps wait`: one wait per session, never two. If one is already running in the background, or the operator said not to wait, just end your turn.

    Ran 1 shell command

  Ready when you are.

  Baked for 9s · don
  ```

  - Judged pass: The idle tab woke on its own, claimed the message and replied with pineapple, then re-armed its wait.
