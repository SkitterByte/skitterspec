---
description: See and change skitterspec's settings without leaving Claude Code — bare lists every setting with its value and a line of help, a name shows one, a name and value sets it. Never touches a secret
argument-hint: "[<name> [<value> | --unset]] | product <adopt|add|code|default> …"
allowed-tools: Bash(pnpm exec skitterspec settings:*)
disable-model-invocation: true
---
!`pnpm exec skitterspec settings $ARGUMENTS`

Relay the engine output above verbatim. Add nothing and run nothing else.

**Team settings** are edited in place in the `env.config.json` of the tree
you are standing in, so in a worktree the change rides that branch. Commit it
to keep it. **`my.*` settings** are yours, on this machine only, and nothing
committed changes.

**Secrets are never shown or set here.** A name that looks like a secret is
refused, and so is a value that looks like a credential, for every setting,
without echoing it. Set a credential in your own terminal, outside Claude,
with your provider's `spec-sync credentials set` or the env var its config
names. Do not use `!` for it: a `!` command's output lands in the chat.

**Only you can run it.** Several settings lift guards aimed at Claude (⚑ in
the listing), so Claude must not be able to change them. Claude may run the
read-only listing (`skitterspec settings`, or a name alone) to answer a
question, and the secret guard refuses anything that would change a setting.
