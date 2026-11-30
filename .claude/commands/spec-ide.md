---
description: Open a spec's worktree in your IDE — bare takes the spec you are on, `<spec>` takes that one, `--set <ide>` remembers this project's IDE on this machine
argument-hint: "[<spec>] [--with <ide> | --set <ide> | --unset]"
allowed-tools: Bash(pnpm exec skitterspec spec-env ide:*)
---
!`pnpm exec skitterspec spec-env ide $ARGUMENTS`

Relay the engine output above verbatim. Add nothing and run nothing else.

**Claude may run this one too.** It is the one command here that is not
`disable-model-invocation`: opening an editor changes nothing in the repo and
lifts no guard, so there is nothing for a person to be the only one able to do.
Run it when you are asked ("open it in my editor"). Never offer it unasked,
after `/spec-start` or anywhere else.

The engine picks the IDE, most specific first: `--with`, then this project's
`--set`, then `SKITTERSPEC_IDE`, then `ide` in `env.config.json`, then the
terminal it runs in and the launchers on PATH. When it refuses, it names those
places itself. Do not pick an IDE for the reader or retry with one.
