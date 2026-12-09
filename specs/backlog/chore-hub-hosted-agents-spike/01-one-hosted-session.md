---
github_issue_id: "#512"
---

# Phase 1 — One hosted session: login, hooks, skills, session id ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** one Agent SDK session builds a toy spec's phase in its own worktree,
and the Findings record login, cost, hook and skill loading, and session id.
If this phase fails, the spike's answer is option 1.

## Tasks

- [ ] Add the Agent SDK as a root devDependency (`pnpm add -D -w`), read its
      docs for login, settings loading, hooks and session ids, and note the
      version in Findings
- [ ] Write a toy spec (`chore-spike-toy`, one phase: add a file and a test)
      to run against, and provision its worktree with `spec-env up`
- [ ] Write `scripts/spikes/hub-host/run.js <spec> <verb>`: cwd in the spec's
      worktree, project settings loaded, prompt fixed by the verb, streaming
      the transcript to `scripts/spikes/hub-host/logs/<spec>.log`
- [ ] Run `next` with no `ANTHROPIC_API_KEY` set; record whether it uses the
      subscription login, and if not, run it with a key and record the cost
      from the SDK's usage output
- [ ] Check the hooks fired: the hub's agents list shows the session's own id,
      and an Edit aimed at the primary checkout on `main` is refused by the
      main guard; quote both in Findings
- [ ] Check `/spec-next` ran as the skill (its report block in the log), not
      as a paraphrase of it
- [ ] Unit-test `run.js`'s argument handling (unknown verb or spec refused) in
      `scripts/spikes/hub-host/run.test.js`; `pnpm test` green

## Notes

The toy spec is cancelled with `/spec-cancel` at the end of phase 4, so it
never reaches `main` as real work.
