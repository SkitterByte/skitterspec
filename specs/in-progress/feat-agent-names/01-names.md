---
github_issue_id: "#459"
---

# Phase 1 — Fixed names as titles ✅

> **Status:** Done
> Spec: [00-overview.md](00-overview.md)

**Goal:** with `session.title: "agent"`, a session keeps one title for its
whole life, proven by `agent-names.test.js`.

## Tasks

- [x] Measure what the hooks receive across `/clear`, `/compact` and a
      resumed session (does the session id change?) and record it in `Notes`
- [x] Add `session.title` to the config schema and to `skitterspec settings`
- [x] Add a pure allocator: the lowest number free for the project code,
      never one a live session holds
- [x] Record names in `~/.skitterspec/hub/agents.json`, honouring
      `--state-dir`; an unreadable record allocates nothing
- [x] Give `title.js` an agent mode that answers `<code> <number>` or `null`,
      leaving a hand-chosen title alone
- [x] Add `packages/common/test/agent-names.test.js`: stable across `/clear`
      and a spec switch, no shared names, unset setting unchanged, corrupt
      record silent
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

If the session id changes on `/clear`, key the record on what does survive
(the transcript's parent, or the terminal's own id) and say which here.

**Measured (2026-12-07).** `/compact` keeps the session id: across this
machine's 99 transcripts, every `compact_boundary` sits in a file with one
`sessionId`. `/clear` changes it and carries the title over, and the first
prompt after it hands that title to the hook (measured in
`feat-session-title-clear` phase 1). So the record keys on the session id,
and what survives a `/clear` is the **title**: a session with no entry whose
current title is `<code> <n>`, for a number the record holds, takes that
entry over (`allocate`, `env/agents.js`). A resume that comes back under a
new id is healed the same way; one that keeps its id needs nothing.

Allocation runs on the first prompt, not at `SessionStart` (decision 4): the
start hook is registered with matcher `clear` only, and the title is applied
on the first prompt either way, so allocating there changes nothing the
reader can see and adds no hook. A lock (`agents.json.lock`, stale after 5s)
stops two sessions starting together both taking `1`; a lock not had within
500ms allocates nothing that prompt.
