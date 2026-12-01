---
description: Every slash command, skill and CLI verb in this project, with what it does and how to run it — a filter word narrows it. Read-only
argument-hint: "[<filter>]"
allowed-tools: Bash(pnpm exec skitterspec commands:*)
---
!`pnpm exec skitterspec commands $ARGUMENTS`

Relay the engine output above verbatim. Add nothing and run nothing else.

**Claude may run this one too.** It reads the installed commands, skills and
CLI help and changes nothing, so run it when asked ("what commands are
there?", "how do I …?"). Never offer it unasked.

"you only" marks a command only a person can run. A credentials verb is
listed with no runnable form: secrets are set in your own terminal, outside
Claude, and never with `!`, whose output lands in the chat.
