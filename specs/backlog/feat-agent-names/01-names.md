---
github_issue_id: "#459"
---

# Phase 1 — Fixed names as titles ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** with `session.title: "agent"`, a session keeps one title for its
whole life, proven by `agent-names.test.js`.

## Tasks

- [ ] Measure what the hooks receive across `/clear`, `/compact` and a
      resumed session (does the session id change?) and record it in `Notes`
- [ ] Add `session.title` to the config schema and to `skitterspec settings`
- [ ] Add a pure allocator: the lowest number free for the project code,
      never one a live session holds
- [ ] Record names in `~/.skitterspec/hub/agents.json`, honouring
      `--state-dir`; an unreadable record allocates nothing
- [ ] Give `title.js` an agent mode that answers `<code> <number>` or `null`,
      leaving a hand-chosen title alone
- [ ] Add `packages/common/test/agent-names.test.js`: stable across `/clear`
      and a spec switch, no shared names, unset setting unchanged, corrupt
      record silent
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

If the session id changes on `/clear`, key the record on what does survive
(the transcript's parent, or the terminal's own id) and say which here.
