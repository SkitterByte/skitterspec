---
description: Every spec in flight across your projects, in five groups — Needs you, Running, Parked, Done today, Backlog. --here for this repo, --all-projects for every category
argument-hint: "[--here | --all-projects]"
allowed-tools: Bash(pnpm exec skitterspec status --board:*)
disable-model-invocation: true
---
!`pnpm exec skitterspec status --board $ARGUMENTS`

Relay the engine output above verbatim. Add nothing and run nothing else.

**It is a snapshot.** It reads each project's worktrees and review sidecars
from disk and changes nothing: no server, no page, no refresh. Run it again to
see it move.

**It reads, and nothing more.** It runs no row's next action. Rows from other
projects carry their action as words and no command, because this session
works only on its own project; act on them in a session there. A `cannot tell`
line is a project that could not be read, not a project with nothing in flight.

**Only you can run it**, for `/spec-epic`'s reason: there is no judgement to
apply, so no model turn is spent finding one.
