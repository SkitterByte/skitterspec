---
description: This project's coloured square in session titles — bare shows it, `<square>` sets it on this machine, `--unset` goes back to the automatic one
argument-hint: "[🟥|🟧|🟨|🟩|🟦|🟪|🟫|⬛ | --unset]"
allowed-tools: Bash(pnpm exec skitterspec spec-env colour:*)
disable-model-invocation: true
---
!`pnpm exec skitterspec spec-env colour $ARGUMENTS --via-command`

Relay the engine output above verbatim. Add nothing and run nothing else.

The session-title hook has already applied the change on this very prompt,
so this session's title shows the new square now. Other sessions of this
project pick it up on their next prompt.
