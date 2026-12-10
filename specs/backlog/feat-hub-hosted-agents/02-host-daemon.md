---
github_issue_id: "#522"
---

# Phase 2 — Host daemon: sessions, policy, login ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `skitterspec host` runs one SDK session per spec in its worktree,
under the permission policy, on a login whose terms are confirmed.

## Tasks

- [ ] Add `@anthropic-ai/claude-agent-sdk` as an optional dependency, loaded
      only by the host
- [ ] `skitterspec host start|stop|status`: one daemon per project, registry
      under `~/.skitterspec/host/<project>/`, loopback control socket
- [ ] Session runner from the spike's `run.js`: cwd from `spec-env resolve`,
      project settings loaded, streaming input queue, transcript to
      `.spec-env/host/<spec>.jsonl`, session id recorded, one session per spec
- [ ] Fixed prompts per verb (`start`, `next`, `resume`, `spec idea:<id>`,
      `complete`, `pr`); refuse anything else
- [ ] Permission policy from `host.permissions` with the spike's defaults;
      questions and asks through `spec-env ask`, claiming only their own
      answer (spike `ask.js`)
- [ ] Spawn the engine through `node` and the package's JS entry
- [ ] `host.auth`: subscription by default, `apiKey` read from the person's
      own environment; the host reports which is in use, never the value
- [ ] Tests: `packages/common/test/host.test.js` (verbs, policy, one
      session per spec, spawn command per platform), SDK stubbed; `pnpm test`
      green

## Manual steps

- [ ] Confirm the subscription terms allow SDK-hosted sessions
  - Where: Anthropic's current consumer and Agent SDK terms
  - Result: allowed, or not; if not, `host.auth` defaults to `apiKey` and
    the Changelog says why
