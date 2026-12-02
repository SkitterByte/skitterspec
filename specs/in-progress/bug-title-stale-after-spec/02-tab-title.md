---
github_issue_id: "#418"
---

# Phase 2 — Set the tab title on a tool call ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a session that enters a spec mid-turn shows that spec on its tab
before the turn ends. Shaped by phase 1; the tasks below assume the OSC title
shows and stays.

## Tasks

- [ ] Register `session-title` on `PostToolUse` in `HOOKS`
      (`packages/common/src/env/hooks.js`), matcher `Bash`: a session changes
      spec only by a `cd` or a lifecycle command, and both are Bash
- [ ] `session-title.cjs`: `eventOf` answers `tool` for `PostToolUse`, and
      the output for it is `{ terminalSequence: "\u001b]0;<title>\u0007" }`
- [ ] Keep an unchanged tool call cheap: the hook skips the engine unless the
      session's directory or branch differs from the one it last asked about
- [ ] `spec-env title --tool`: answer the title the session's spec calls for
      without recording a label or lifting a hands-off name, and answer null
      where the session is hands-off
- [ ] Take `todo` off the red test; it passes
- [ ] Stays-silent tests: a tool call in the primary checkout, in a session
      named by hand, with `session.title: false`, and with no engine
- [ ] Update the `spec-env title` row of `docs/reference.html` and run
      `node scripts/docs-freshness.js verify reference`
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done

## Notes

The next prompt still sets the session's name through `UserPromptSubmit`, so
the tab and the name agree from then on.
