---
name: spec-park
description: Park a spec in flight on something outside the repo — a deploy, another project's release, a soak period — by recording a `Blocked on:` line on the spec or one of its phases, committed on its branch. The worktree stays. `/spec-resume` is how you come back. Use when the user says "/spec-park", "park this until…", "we're waiting on the deploy", "this is blocked on <thing>", or a phase cannot go on until something happens elsewhere.
---

# /spec-park — record why a spec is waiting

> Stay silent while this runs — speak only to ask something you cannot answer
> yourself, or to report a failure at the moment it happens. Read
> `.claude/rules/spec-reports.md` before reporting; it defines the block this
> skill ends with.

A spec that stops for a reason outside the repo looks, from the outside, just
like one somebody abandoned. This skill writes the reason down where every
other skill reads it: `/spec-resume` shows it first, `/spec-next` stops before
building past it, and `/spec-todo` and the ticket both say *parked* rather than
*stalled*.

The argument is `["<reason>"] [--kind release|deploy|manual] [--until YYYY-MM-DD]
[--after Nd] [--check Nd|YYYY-MM-DD] [--proof "<text>"] [--phase N] [<spec>]`.

## 1. Find the spec

Ask the engine, with the spec named or, bare, the one you are standing in:

```
skitterspec spec-env resume [<spec>] --json
```

**Only an in-progress spec is parked.** On `ok: false`, relay `refused` and stop
with `⏸`. A backlog spec has not started, so there is nothing to wait in the
middle of. A spec with no worktree here is still parked, on its branch, after
`/spec-resume` has put it back on this machine. Say that in `Next` rather
than writing into a tree that is not there.

**A line is never written without a reason.** "Blocked" with no reason is the
silence this exists to replace. The reason is what the person coming back acts
on. A reason given is used as written.

**Bare, infer the reason before asking for it.** A park usually follows the
wait being named, so the reason is already known. Look in two places, in this
order:

1. **This session.** What the reader was just told, or said, the work waits on:
   "phase 3 needs this released to Test first", "the platform team has to
   enable it". Keep their words.
2. **The spec.** The next unfinished phase's open `## Manual steps`, or a wait
   its tasks or Notes name.

An inferred reason names the thing waited on: a deploy, a release, a team. Where
the wait plainly holds one phase, park that phase as `--phase N` would.
Otherwise park the spec. A run that inferred says in `Notes` that the reason was
inferred and from where, so a wrong one is caught at a glance and re-parking
replaces it.

**Ask only when neither names one.** Ask once, and write nothing until it is
answered. **Never invent one.** "Waiting" or "blocked on external work" is the
missing reason again, in more words.

## 2. Write the line

```
> **Blocked on:** <kind>: <reason> (until <YYYY-MM-DD>)
> **Proven by:** <what shows the wait is over>
```

Every part but the reason is optional. `.claude/rules/spec-format.md` has the
whole grammar; what each flag writes:

- **`--kind release|deploy|manual`** — the prefix. It says what sort of thing
  is awaited, and the board groups by it.
  **Bare, infer the kind only when the reason names a release or a deploy in so many words**
  ("LSC 4.2 is
  released", "the Prod deploy of phase 2"). Anything else gets no kind:
  `manual:` is never guessed, and a wrong kind is worse than none.
- **`--until YYYY-MM-DD`** — the wait is over on that date. Written as given.
  Never infer one from "a week".
- **`--after Nd`** — the wait is over N days after the event the reason names,
  which has not happened yet: "five days of logs after the Prod deploy". It is
  written as `(after Nd)`, and `/spec-resume` starts the clock when the event
  is reported. Never with `--until`: one wait has one end.
- **`--check Nd|YYYY-MM-DD`** — when to ask again whether it has happened
  ("remind me in 3 days"). **The engine writes the date, never you**: write
  the line without it, then run

  ```
  skitterspec spec-env wait check <spec> [--phase N] --in <N>d
  skitterspec spec-env wait check <spec> [--phase N] --on <YYYY-MM-DD>
  ```

  It does the arithmetic and prints the line as it now reads. A skill adding
  days by hand gets a month end wrong.
- **`--proof "<text>"`** — the `Proven by:` line, directly under
  `Blocked on:`: the evidence that closes the wait. `/spec-resume` shows it
  before clearing. Infer it the way the reason is inferred (§1) where the
  session or the spec names one; otherwise leave it out rather than ask.

Where the date parts go: `(until …)` and `(after …)` are written with the
line; `(check …)` only ever through `spec-env wait check`. Past an `until`
date `/spec-todo` says the wait is due; past a `check` date, or on an
`(after Nd)` wait with no check date ahead, it says to ask.

- **No `--phase`:** the line goes in `00-overview.md`'s header block, after
  the last `> **…:**` line. It holds every phase.
- **`--phase N`:** it goes in `0N-<slug>.md`'s header, under the
  `> Spec: …` line. It holds that phase only. Earlier phases still build.

**The header block only.** The engine reads these lines above the first `## `
heading and outside any fence; a line written lower down is not a wait.

**A line already there is replaced, not doubled**, and so is its `Proven by:`.
Say in `Notes` what it said before. That is history worth keeping, so it also
gets a dated Changelog line: `- <date> — Parked: <reason>` (or
`Re-parked: …, was <old>`).

## 3. Commit it on the spec's branch

Inside the spec's worktree. Use `skitterspec spec-env stage <spec>` for the
`owned` paths, and commit pathspec-bounded on both halves as
`docs(spec): park <spec> — <reason, short>`, with the `Refs:` trailer
(`spec-sync ref`) when there is a ticket.

**Only the spec's own documents.** Uncommitted work belonging to the phase in
progress is left exactly as it is, and reported in `Untouched`. Parking is not
a reason to commit half a phase.

**The worktree stays.** A wait is usually days, and `/spec-resume` rebuilds a
worktree only when one is actually missing.

**The ticket hears about it on the next push.** Where a provider is installed,
run `/spec-push` now: the summary block carries the blocker. It is never
fatal, and the board's Status is never set from here, because the tracker owns
status.

## Report

End with the block defined in `.claude/rules/spec-reports.md`.

**Verdicts**

- `✅`: the line is written and committed.
- `⏸`: refused (not in progress, no worktree here, or no reason given, found
  or answered). Nothing changed.

**Fields:** `Tracker` · `Spec` · `Built` · `Notes` · `Untouched` ·
`Follow-ups` · `Next`

`Built` quotes the lines as written (the `Blocked on:` line as the engine
printed it after any `wait check`, and the `Proven by:` line) and where they
went (spec, or phase N). `Notes` says when the kind or the proof was inferred,
and from where. `Next`
is `/spec-resume <spec> <what happened>` for whoever comes back, written the way
they would type it.
