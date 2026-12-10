---
github_identifier: "#516"
github_url: "https://github.com/SkitterByte/skitterspec/issues/516"
---

# Context and plan usage on the hub and spec pages

> **Type:** Feature
> **Name:** feat-hub-context-usage (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-09
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/516
> **Area:** packages/common/assets/hooks/usage-tee.cjs (new), packages/common/src/env/hooks.js, packages/common/src/env/config.js, packages/common/src/hub/{usage,agents,data,page,server}.js, packages/common/src/env/specpage.js, docs/
> **Docs:** hub, reference, review

## Summary

Each agent working on a spec shows how full its context window is, as a small
donut, on the spec's page and on the hub. The hub's main page also shows the
account's 5-hour and 7-day plan usage all the time. A spec page shows those
only when one of them is getting close to its limit.

## Problem

Nothing in skitterspec shows how full a session's context is, or how much of
the plan's 5-hour and 7-day allowance is left. The reader finds out by
opening each tab's statusline, or when a session compacts or hits its limit
mid-phase. Runs now go unattended across several tabs, and the hub is where
the reader looks. It should answer "is this agent about to run out of room?"
and "am I about to hit my limit?" without visiting each tab.

## Acceptance criteria

- In an agent-mode project, after `skitterspec update`, every session's
  statusline still prints exactly what it printed before (proven by
  `usage-tee.test.js`: the chained command's stdout passes through unchanged,
  and a failing or missing chain prints nothing and exits 0)
- Each turn leaves `<hub state dir>/usage/<session>.json` holding that
  session's context % and the account's limits (proven by
  `usage-tee.test.js`: stdin with `context_window` and `rate_limits` writes
  the snapshot)
- The hub's main page always shows two donuts, 5h and 7d, with % used and when
  each resets, or "cannot tell" when no fresh snapshot exists (proven by
  `hub-page.test.js`: fresh, stale and missing snapshots)
- Every agent row on the hub, and the agent on each spec row, shows a context
  donut with its % (proven by `hub-page.test.js`)
- A spec page shows each of its agents' context donuts, and shows the 5h or 7d
  donut only when that window is at or above `hub.usageWarnAt` (default 80)
  (proven by `specpage.test.js`: 79% shows none, 80% shows that window only)
- Without agent mode, or with no snapshot, nothing is drawn as 0%: no donut,
  or "cannot tell" on the hub strip (proven by the stays-silent tests in both
  files)

## Decisions

1. **The source is the statusline, through a tee.** Claude Code gives the
   exact `context_window.used_percentage` and the `rate_limits` windows only
   to the statusline command. A small wrapper (`.claude/hooks/usage-tee.cjs`)
   saves that stdin to a snapshot and then runs the statusline the user
   already had, with the same stdin, passing its output through. Rejected:
   reading the transcript from the heartbeat hook, because it has token
   counts but not the window size (200k vs 1M), updates only on prompt/stop,
   and cannot see the limits at all. Also rejected: relying on claude-hud's
   `externalUsageWritePath`, because only claude-hud users would get it.
2. **Only in agent mode**, like the heartbeat: the snapshot is joined to an
   agent by session id, and only agent mode has agents. It is registered by
   `skitterspec update` with the same `when` as `agent-beat`.
3. **The chained statusline is the user's own, read at run time.** The tee
   runs the statusline in the user's settings
   (`$CLAUDE_CONFIG_DIR/settings.json`, else `~/.claude/settings.json`),
   never one naming itself, and prints nothing when there is none. A
   statusLine the project already set is kept, never replaced: `update` warns
   that the hub gets no usage from it. Rejected: recording the chain in the
   committed config, since the command is per machine.
4. **The tee is fast and silent.** It is a copied asset that requires nothing
   from the engine, like `agent-beat.cjs`. It writes the snapshot atomically
   (temp + rename), runs the chain, and always exits 0. A snapshot it cannot
   write is skipped; the statusline still prints.
5. **Limits are account-wide; context is per session.** The hub strip uses the
   freshest snapshot across all sessions. A window whose `resets_at` has
   passed, or a snapshot older than the hub's working limit (2h), is "cannot
   tell", never 0% (`.claude/rules/negative-checks.md` rule 4).
6. **Spec pages show limits only when close**: either window at or above
   `hub.usageWarnAt` (default 80). The hub's main page shows both always.
7. **The icon is a plain SVG donut**: the ring fills to the %, with the number
   beside it. Neutral below 60, amber at 60, red at the warn level. No chart
   library.
8. **Interactive TUI sessions only.** Where no statusline runs (some remote or
   headless sessions), there is no snapshot and nothing is drawn. That is
   stated on the hub, not hidden.

## Solution overview

- `usage-tee.cjs` reads stdin, writes `<hub>/usage/<session_id>.json`
  `{ session, context: { used, size, pct }, limits: { fiveHour, sevenDay }
  (each { pct, resetsAt }), model, at }`, then spawns the chain with the same
  stdin and pipes its stdout.
- `hub/usage.js` reads the folder (three states: ok, unreadable, none), joins
  context to agents by session id, and picks the freshest limits.
- `hub/page.js` draws the strip at the top of the main page and a donut on
  agent and spec rows. `env/specpage.js` draws the agents' donuts in the
  header and the warning donuts past the threshold.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Hook asset | add | `.claude/hooks/usage-tee.cjs` (statusLine command) |
| Settings | update | project `statusLine` set to the tee in agent mode |
| Config key | add | `hub.usageWarnAt` |
| State file | add | `~/.skitterspec/hub/usage/<session>.json` |
| Route/UI | update | hub main page: 5h/7d strip; agent and spec rows: context donut |
| Route/UI | update | spec page header: agents' context; limits past threshold |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | The statusline tee writes a usage snapshot | ✅ | [01-usage-tee.md](01-usage-tee.md) |
| 2 | The hub shows limits and agents' context | ✅ | [02-hub-usage.md](02-hub-usage.md) |
| 3 | Spec pages show context, and limits when close | ✅ | [03-spec-page-usage.md](03-spec-page-usage.md) |

## Open questions

- None

## Changelog

- 2026-12-09 — Spec created.
- 2026-12-09 — Phase 1: dropped `session.statusLine.chain`. The chained
  statusline is a per-machine path (claude-hud's here), so it cannot live in
  the committed config; the tee reads the user's settings at run time instead.
- 2026-12-10 — Phase 2: the hub reds at the default 80, not a project's
  `hub.usageWarnAt`. The hub belongs to no project, so the setting governs
  spec pages (phase 3) only. Context is joined to agents in `hub/usage.js`
  (`joinUsage`), called beside `joinAgents`, rather than inside `agents.js`.
- 2026-12-10 — Phase 3: the strip sits under the tab strip on every tab, not
  only the review header. A cannot-tell limit draws nothing on a spec page;
  the hub is where it is said, so a stale reading never nags from every page.
- 2026-12-10 — Completed; all phases done, tests green.
