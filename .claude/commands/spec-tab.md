---
description: Name this session's tab — `<name>` sets it after the project's prefix, `--no-prefix` drops the prefix, bare hands it back to the default title (`No spec` outside a spec)
argument-hint: "[<name>] [--no-prefix]"
allowed-tools: Bash(pnpm exec skitterspec spec-env title:*)
disable-model-invocation: true
---
!`pnpm exec skitterspec spec-env title --tab "$ARGUMENTS"`

Relay the engine output above verbatim. Add nothing and run nothing else.

**The title was already set by the time you read this.** The `session-title`
hook reads the prompt that ran this command and names the session, or hands it
back, on that prompt. The line above only says what was asked, or that session
titles are off for this project.

**A name keeps the project's prefix**, so the session still reads as this
project's in a list: `SKS · release prep`. In a spec linked to a ticket the
prefix carries the ticket too: `SKS #132 · release prep`. `--no-prefix` gives
the name alone, for that one naming.

**A name given another way gets the prefix too**, a prompt late: the app's
rename button, for one. Use `--no-prefix` here for a name with none.

**A name is yours.** It holds across phases, and is given up when the session
moves to another spec, is cleared, or is handed back. Bare `/spec-tab` (or
`/spec-tab .`) hands it back: the spec's title inside a spec, `No spec` outside
one.

**Only you can run it.** A title is set by a prompt a person submits, so there
is nothing here for Claude to run.
