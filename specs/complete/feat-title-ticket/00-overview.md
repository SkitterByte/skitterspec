---
github_identifier: "#410"
github_url: "https://github.com/SkitterByte/skitterspec/issues/410"
---

# Ticket number in session titles

> **Type:** Feature
> **Name:** feat-title-ticket (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/410
> **Author:** Reuben Greaves
> **Raised:** 2026-12-02
> **Area:** packages/common/src/env/title.js, packages/common/src/cli.js (specEnvTitle, sayTab), packages/common/test/env-title.test.js, packages/common/assets/commands/spec-tab.md, packages/common/assets/core/env.config.md, docs/reference.html
> **Docs:** reference

## Summary

A session working on a spec that is linked to a ticket shows the ticket's
number in its tab title, joined to the project code: `SKS-132 🔄 1/4
feat-x`. A tab named by hand inside that spec carries it too.

## Problem

Session titles name the project, the state and the spec's folder, and never
the ticket. The ticket is how the work is addressed everywhere outside the
repo — the board, a commit's `Refs:`, `/spec-resume #132` — so with several
specs in flight a tab cannot be matched to the board without opening it. The
id is already in the spec's frontmatter, and the review page already reads it
(`readTicket`); the title engine never asked.

## Acceptance criteria

- A session in a linked spec's worktree reads `SKS-132 🔄 1/4 <spec>`;
  finished, `SKS-132 ✅ <spec>` or `SKS-132 ➖ <spec>`; with no phases,
  `SKS-132 · <spec>`.
- A session in an unlinked spec, or in no spec, reads exactly as it does today.
- Where the ticket's id starts with the session code (`SKS-29` under code
  `SKS`), the id stands in for the code: `SKS-29 🔄 1/4 <spec>`. Any other
  lettered id shows beside the code: `SKS ENG-29 🔄 1/4 <spec>`.
- With `session.code: false`, the ticket leads and the project still ends the
  title: `#132 🔄 1/4 <spec> · skitterspec`.
- `/spec-tab release prep` inside a linked spec reads `SKS-132 · release
  prep`; a hand rename is given the same prefix a prompt late; `--no-prefix`
  still gives the name alone.
- A session already titled in the old shape moves to the new one on its next
  prompt; a session named by hand before this shipped keeps its name untouched.
- A spec linked part-way through a session (its first push) gains the ticket
  on the next prompt.

## Decisions

1. **The ticket sits with the code**, before the state: `SKS-132 🔄 1/4
   feat-x`. Code and ticket read as one handle for the work. Rejected:
   after the state (the handle is split by an icon), after the name (first
   thing cut at the phone's 27 characters), and replacing the name (an
   unlinked spec and a linked one would be different shapes).
2. **An id that starts with the code replaces it.** `SKS SKS-29` says the same
   thing twice in a title with 27 visible characters. The match is exact and
   case-sensitive: the id is `<code>-…`. Anything else shows both, so a
   tracker prefix that differs from the code (`ENG-29`) loses nothing.
   Rejected: any lettered id replacing the code, which hides the project
   whenever the tracker's key is not the project's.
3. **Named tabs carry the ticket.** A name given inside a linked spec takes
   the prefix `SKS-132`, as it takes `SKS` today: `SKS-132 · release prep`.
   A name is still static: it takes the prefix it was given when named (or
   when a hand rename is first prefixed), and is never rewritten afterwards —
   a spec linked later does not reach back into a name. A move to another
   spec already lifts the name, so a stale ticket cannot outlive its spec.
4. **`--no-prefix` drops the whole prefix**, ticket included. It means "the
   name alone", and a second flag for half a prefix is not worth its row in
   the docs.
5. **No ticket is no change.** An unlinked spec, an unreadable overview, a
   frontmatter with no `<prefix>_identifier`: all read as today. A missing
   ticket is a cannot-tell and never an error
   (`.claude/rules/negative-checks.md` rule 4).
6. **The id is read with `readTicket`**, passing `branch.identifierField`
   when set, from the overview of the spec the session resolved to. No new
   reader, no provider-specific key, and the url is not used.
7. **The id is shown as stamped, bounded.** It comes out of a file someone
   edits and lands in a one-line title, so whitespace is collapsed and an id
   longer than 16 characters is treated as no ticket rather than cut: half an
   id is worse than none.
8. **No setting.** `session.title: false` already turns titles off; a knob
   for the ticket alone has no asker yet.
9. **`hasPrefix` learns the ticket.** `SKS-29 · mine` and `#132 · mine ·
   skitterspec` must read as prefixed, or a hand rename is prefixed twice. It
   keeps its bias: when it cannot tell, the title is left as typed.

10. **A bare number joins the code** (added 2026-12-02, replacing the `SKS
    #132` shape of decisions 1 and 3). A prefixed tracker already reads
    `SKS-29`, so an id with no prefix of its own (`#132`, `132`) is shown as
    `SKS-132`: one pattern whatever the tracker. The title is a label, not a
    reference: commits and `/spec-resume` still take `#132`. With no code
    there is nothing to join, so the id is shown as stamped.

## Solution overview

`specEnvTitle` reads the resolved spec's ticket id and passes `ticket` to
`sessionTitle`, which hands it to `titleFor` and `namedTitle`. One pure helper
builds the prefix from `{ code, ticket }`, and both use it:

| code | ticket | prefix |
|------|--------|--------|
| `SKS` | — | `SKS` |
| `SKS` | `#132` | `SKS-132` |
| `SKS` | `SKS-29` | `SKS-29` |
| `SKS` | `ENG-29` | `SKS ENG-29` |
| off | `#132` | `#132` (project stays last) |

The title is then `<prefix> <state> <spec>`, or `<prefix> · <spec or name>`
where there is no state. The ownership record needs no new field: an old-shape
title is in the session's `titles`, so the new one replaces it as a phase
change does.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Session title | update | `<code> <ticket> <state> <spec>` in a linked spec |
| CLI command | update | `spec-env title` reads the spec's ticket; `--tab` output names the prefix |
| Command | update | `/spec-tab` text: a name's prefix includes the ticket |
| Config doc | update | `env.config.md` session-title shapes |
| Docs | update | `reference.html`: `/spec-tab`, `spec-env title`, `spec-env code` rows |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Ticket in a spec's own title | ✅ | [01-spec-titles.md](01-spec-titles.md) |
| 2 | Ticket on named tabs and hand renames | ✅ | [02-named-tabs.md](02-named-tabs.md) |
| 3 | A bare number joins the code: `SKS-410` | ✅ | [03-code-dash-number.md](03-code-dash-number.md) |

## Open questions

None.

## Changelog

- 2026-12-02 — Spec created.
- 2026-12-02 — Phase 2: `spec-env title --tab` names the ticket the prefix
  will carry (`after the project's prefix, with ticket #132`), not the whole
  prefix. Spelling the code out would mean deriving it, which can write the
  machine's kept code, and that verb sets nothing.
- 2026-12-02 — Phase 2: the installed `.claude/commands/spec-tab.md` copy is
  re-rendered with the asset (`pnpm relink`), as `claude-links.test.js` asks.
- 2026-12-02 — After phase 2: a bare-number id is shown as `<code>-N`
  (`SKS-410`), not `SKS #410` (decision 10, phase 3). The summary, acceptance criteria, solution table
  and decisions 1 to 3 were updated to show it.
- 2026-12-02 — Completed; all phases done, tests green.
