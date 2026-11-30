---
github_identifier: "#380"
github_url: "https://github.com/SkitterByte/skitterspec/issues/380"
---

# Session titles that show which sessions are idle

> **Type:** Feature
> **Name:** feat-session-title-idle (the spec folder name — the handle you paste into `/spec-start`)
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/380
> **Author:** Reuben Greaves
> **Raised:** 2026-11-30
> **Area:** packages/common/src/env/title.js, packages/common/src/cli.js, packages/common/assets/hooks/session-title.cjs, packages/common/src/env/hooks.js, .claude/hooks, .claude/settings.json, scripts/spikes, docs/reference.html
> **Docs:** reference

## Summary

Session titles lead with a colour for the project and an icon for where the
session is up to (`🟦🔄 2/4 feat-x`, `🟦✅ feat-x`), so the Claude app's
session list shows at a glance which project each session is in and which
sessions are working or finished, even though the phone cuts titles at about
27 characters.

## Problem

The phone list cuts titles at about 27 characters, and `skitterspec · ` uses 14
of them, so a spec name is cut short and anything after it (`· done`) never
shows. A session that finishes a spec also stops looking finished: this
session read `skitterspec · feat-session-title-clear · done` after
`/spec-complete`, then `skitterspec · tab rename work we did - is it possible…`
on its next prompt, its first prompt of the day, which looks like live work.
`/spec-cancel` never shows done at all. Finding the idle sessions means opening
each one.

## Acceptance criteria

- A session in a spec reads `<colour>🔄 <n>/<total> <spec>`, e.g.
  `🟦🔄 2/4 feat-x`, and the phone list shows the colour, the count and most
  of the spec name.
- Every project gets a coloured square with nothing set up, the same one in
  every session of that project on this machine. `skitterspec spec-env
  colour 🟩` changes it for this project on this machine only.
- A spec with every phase ✅ but not yet completed reads `🟦🔄 4/4 feat-x`.
- After `/spec-complete` the session reads `🟦✅ feat-x`; after
  `/spec-cancel`, `🟦➖ feat-x`. Phase 1 decides whether this shows when the
  turn ends or from the prompt that ran it.
- A `/spec-complete` on a spec with a phase still open does not show ✅.
- A `/no-spec` gets no automatic mark; `/rename .` is how it shows done.
- A later prompt for new work outside a spec reads `🟦 <that prompt's label>`,
  not the session's first prompt.
- `/rename .` shows `.` straight away. The next prompt retitles from that
  prompt's label, as the hook's own.
- A hand `/rename` to anything else is still left alone, exactly as today.
- Sessions already titled in the old `project · spec · n/total` shape move to
  the new shape on their next prompt.
- `session.title: false` stops all of it; no engine reachable stays silent.

## Decisions

1. **`<colour><state> <spec>`, and no project name.** The phone shows about
   27 characters, so the project is a coloured square (decision 11) and the
   state follows it. `<state>` is `🔄 n/total` while building, `✅` once
   complete and `➖` once cancelled (decision 9). Reverses
   `feat-session-titles` decision 2 (project name first), which cost exactly
   what the phone needs. Rejected: keeping the name at the end, where the
   phone cuts it anyway; and dropping the `feat-` prefix, which loses the kind.
2. **Outside a spec: `<colour> <label>`.**
3. **`🔄 4/4` until complete, `✅` after.** A built spec still owing
   `/spec-complete` must look different from a finished one.
4. **The finished state comes from the completion prompt, with a guard.** A
   `/spec-complete` prompt shows `✅` only when every phase of the spec is
   done, so a completion that is about to refuse never shows it; `/spec-cancel`
   shows `➖`. A `/no-spec` gets no automatic mark: it lands from a page
   verdict, not a prompt, so `/rename .` covers it. Rejected: reading the
   spec's final bucket on a later prompt, because decision 5 gives every later
   prompt a fresh label, so that check could never show anything.
5. **A finish resets the label.** The record notes that it answered `✅` or
   `➖`. The first prompt outside a spec after that becomes the new label, as
   after a `/clear`. Rejected: staying `✅`
   until a new spec, which would make a busy session look idle.
6. **`/rename .` means "hand back".** `.` is shown as typed, which is itself a
   visible idle mark. The engine treats it as the default, not a hand rename,
   and the next prompt retitles from a fresh label.
7. **The prompt that runs `/spec-complete` or `/spec-cancel` sets `✅`/`➖`.**
   Phase 1 showed a `Stop` hook's `sessionTitle` is not applied, so nothing
   can retitle a session when a turn ends. The title is set at the start of
   the run instead, which is slightly early, and a failed completion corrects
   itself on the next prompt. Rejected: a `Stop` hook, which Claude Code
   ignores. Bare `/rename` stays out of scope: its generated name
   cannot be told from a typed one (`feat-session-titles` Changelog).
8. **No migration.** An old-shape title is in the session's record as the
   hook's own, so the next prompt replaces it.
9. **Icons from the phase index: 🔄 building, ✅ complete, ➖ cancelled.** A
   title is plain text, so colour comes from emoji, and these are the ones the
   spec files already use. A built spec owing `/spec-complete` keeps 🔄, and
   `4/4` says it is built. Rejected: the report verdicts (⏸ ❌), where ❌ reads
   as a failure and a cancel is not one; and traffic lights, a new vocabulary.
10. **The repo's own install is relinked in the same change.** `pnpm relink`
    commits `.claude/hooks` and `.claude/settings.json` with the hook change,
    because the relink guard fails main otherwise (`feat-session-title-clear`).
11. **A colour per project, picked automatically, overridable per machine.**
    The colour comes from a hash of the project name, from eight squares:
    🟥 🟧 🟨 🟩 🟦 🟪 🟫 ⬛. Squares, because circles read like a status
    light, and ⬜ already means "not started". Colours only need to differ
    between the projects on one machine, so an override lives in the
    gitignored `.spec-env/local.json` beside `ide`, and is set with
    `skitterspec spec-env colour <square>` (`--unset` goes back to the
    automatic one). Rejected: a colour committed in `env.config.json`, which
    one teammate's set of projects could clash with; and no colour until set,
    which would leave most projects nameless on the phone.
12. **`session.colour: false` puts the name back.** Off, a title ends
    `· <project>` as before, for anyone who would rather read names.
13. **No two projects on a machine share a square, until all eight are
    taken.** The first time a project is titled with no square set, it takes
    its name's square, or the next free one after it, skipping the squares the
    other skitterspec projects on this machine already hold, and pins it in
    `.spec-env/local.json` so it never moves. The projects are the ones
    `update --all` and `/spec-tada` already find (`knownDirs`). A bare
    `/spec-colour` lists the other projects' squares. Rejected: only warning
    of a clash, which leaves the fix to the reader; and sharing the squares
    afresh on every prompt, which moves a project's square when a new
    project appears.

## Solution overview

`titleFor` takes a `colour` and a `finished` state (`complete`,
`cancelled`) and builds the state-first shape. The colour is the user's
override for this project, or the automatic one. A `/spec-complete` prompt
(every phase done) or `/spec-cancel` prompt answers `✅`/`➖` and marks the
record `finished`. The first prompt after that resets the label. A current title of `.` counts as the default. How the
title appears at the end of a turn is phase 1's answer: either the hook is also
registered on `Stop`, or the prompt text `/spec-complete`/`/spec-cancel` tells
the engine early. Phase 1 settled it: the prompt text.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Business rule | update | title shape: colour, state, spec; no project name |
| CLI command | add | `spec-env colour [<square>\|--unset]` |
| Config key | add | `session.colour` (default `true`) |
| Local state | update | `.spec-env/local.json` gains `colour` |
| State file | update | `.spec-env/titles.json` entry gains `finished` |
| CLI command | update | `spec-env title`: finished state, `.` hand-back |
| Hook | update | `session-title.cjs` reads a `/spec-complete`/`/spec-cancel` prompt |
| Settings | update | repo `.claude/` relinked with the change |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Spike: does a `Stop` hook's title apply? | ✅ | [01-spike.md](01-spike.md) |
| 2 | State-first shape, `.` hand-back | ✅ | [02-title-shape.md](02-title-shape.md) |
| 3 | A colour per project | ✅ | [03-project-colour.md](03-project-colour.md) |
| 4 | Show the finished state from the completion prompt | ✅ | [04-finish-timing.md](04-finish-timing.md) |
| 5 | No two projects share a square | ✅ | [05-distinct-colours.md](05-distinct-colours.md) |

## Open questions

- None.

## Changelog

- 2026-11-30 — Spec created, from a phone screenshot: titles cut at about 27
  characters hide `· done`, and finished sessions fall back to their first
  prompt.
- 2026-11-30 — Decision 9 added at review: status icons from the phase
  index (🔄 ✅ ➖) replace the plain ✓/✗, so the phone list shows colour.
- 2026-11-30 — Decisions 11 and 12 added at review: a coloured square per
  project replaces the project name, picked automatically and overridable
  per machine. Phase 3 builds it; the end-of-turn phase moves to 4.
- 2026-11-30 — Spike, measured (one session, two turns): a `Stop` hook's
  `sessionTitle` is not applied. The hook answered `spike stop 1` and `2`,
  and the next prompt still carried the prompt hook's own title. Decision 7
  amended: the completion prompt sets `✅`/`➖`, and phase 4 builds that.
- 2026-11-30 — Spike: the `Stop` payload carries `cwd`,
  `last_assistant_message`, `background_tasks` and `session_crons`, but no
  `session_title`. Unused here.
- 2026-11-30 — Decision 4 replaced before phase 2: the check on where the
  last spec ended up could never show, since decision 5 gives every later
  prompt a fresh label. The completion prompt sets the mark, guarded by every
  phase being done. A `/no-spec` relies on `/rename .`.
- 2026-11-30 — Phase 2: `n` in `🔄 n/total` now counts phases done, where
  `feat-session-titles` showed the phase being built. Otherwise a spec
  building its last phase and one with every phase built both read
  `total/total`, and only the second owes `/spec-complete` (decision 3).
- 2026-11-30 — Phase 2, checked on the phone in a fresh session
  (`3ce2e6e7`): the title read `🔄 1/4 feat-session-title-idle · skitterspec`,
  and `/rename .` left the session hook-owned (`handsOff: false`). Inside a
  spec the hand-back retitles to the same spec title, so the record cannot
  show the fresh label; the engine tests cover that.
- 2026-11-30 — Phase 3: the override lives in `.spec-env/local.json` beside
  `ide` (`env/ide.js`), not in `~/.config`, and the verb is
  `spec-env colour`, following `spec-env ide --set`. Same per-machine,
  per-project scope with no path keying. Eight squares collide often (two of
  four test names shared 🟧), which is what the override is for.
- 2026-11-30 — Phase 3, at the manual check: `spec-env colour` from a `!`
  command shows only from the next real prompt, because a `!` command is not
  a prompt. Added `/spec-colour`, a person-only command: a slash command is a
  prompt, so the title hook applies the square on that same prompt and the
  title changes at once.
- 2026-11-30 — Phase 3 checked on the phone: `/spec-colour 🟩` and
  `--unset` each changed the title on the same prompt.
- 2026-11-30 — Phase 4: the phone check of `✅` moves to this spec's own
  `/spec-complete`, because a completion with a phase open shows no ✅.
- 2026-11-30 — Decision 13 and phase 5 added: projects on one machine get
  distinct squares, pinned on first use.
- 2026-11-30 — Phase 5 checked: `/spec-colour` listed the four other
  projects. ereqs and tendering both showed 🟧, neither kept yet, since they
  run the released engine; the listing now marks a square not kept yet and
  names a share, which settles when each first titles on this version.
- 2026-11-30 — Follow-up surfaced: in a repo with several products
  (`products.json`), every product shares the repo's square; products may
  want their own. Not in scope here.
- 2026-11-30 — `/spec-complete` prompt titled this session `🟨✅ feat-session-title-idle` (title record), the check moved here from phase 4.
- 2026-11-30 — Completed; all phases done, tests green.
