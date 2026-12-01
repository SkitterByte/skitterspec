---
description: Switch the spec's run between autonomous (on) and supervised (off), mid-run included — bare shows the mode and where it came from; --always also makes it your default here
argument-hint: "[on|off] [<spec>] [--then pause|push|pr] [--always]"
allowed-tools: Bash(pnpm exec skitterspec spec-env run mode:*)
disable-model-invocation: true
---
!`pnpm exec skitterspec spec-env run mode $ARGUMENTS`

Relay the engine output above verbatim. Add nothing and run nothing else.

**When it takes effect.** `off` stops an autonomous run before the phase being
built commits: that phase ends on its own page, with the gate armed, and waits.
`on` starts autonomy from the next phase; a page already waiting still owes its
verdict. Neither one builds or commits anything by itself.

**`--always`** also makes the choice your own default for every spec in this
project that has no `> **Run:**` header. It is kept in the gitignored state
directory, so nothing committed changes and nobody else is affected.

**Only you can run it.** Turning autonomy on lifts the per-phase review stop,
which is a guard aimed at Claude, so Claude must not be able to lift it. Mid-run,
a command typed into the busy session may wait for the turn to end. Type it in
another terminal, or use the toggle on the run index page, to stop a run that
is building.
