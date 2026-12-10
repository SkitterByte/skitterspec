---
github_issue_id: "#522"
---

# Phase 2 — Host daemon: sessions, policy, login ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** `skitterspec host` runs your own `claude` CLI headless, one
session per spec in its worktree, under the permission policy.

## Tasks

- [x] Probe the CLI's stream-json protocol: the init message, results,
      `--resume`, and how a permission prompt and AskUserQuestion reach the
      host (`--permission-prompts host` / `--permission-prompt-tool`)
- [x] `skitterspec host start|stop|status`: one daemon per project, registry
      under `~/.skitterspec/host/<project>/`, loopback control socket
- [x] Session runner: spawn the installed `claude` (`host.claude`, else on
      PATH) with `-p --input-format stream-json --output-format stream-json
      --verbose`, never `--bare`; cwd from `spec-env resolve`; transcript to
      `.spec-env/host/<spec>.jsonl`, session id recorded, one session per spec
- [x] Fixed prompts per verb (`start`, `next`, `resume`, `spec idea:<id>`,
      `complete`, `pr`); refuse anything else
- [x] Permission policy from `host.permissions` with the spike's defaults;
      questions and asks through `spec-env ask`, claiming only their own
      answer (spike `ask.js`)
- [x] Spawn the engine through `node` and the package's JS entry
- [x] Report the login in use from the init message (`apiKeySource`),
      never a credential; the host reads no credential itself
- [x] Tests: `packages/common/test/host.test.js` (verbs, policy, one
      session per spec, spawn command per platform), CLI stubbed; `pnpm test`
      green

## Notes

Terms checked 2026-12-10 (decision 12): the Agent SDK is ruled out for
claude.ai login, and the host drives the user's own CLI instead.

Probed 2026-12-10 with `claude` 2.1.332: `-p` in stream-json mode on the
subscription login (`apiKeySource: none`). `--permission-prompt-tool` receives
both a Write and an AskUserQuestion, and the answers it returns are used.
`--resume <id>` keeps the session id and its context. The host's own tests stub
the CLI; a real hosted run is phase 3's manual step.
