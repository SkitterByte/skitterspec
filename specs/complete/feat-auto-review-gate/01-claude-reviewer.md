---
github_issue_id: "#589"
---

# Phase 1 — The `claude` reviewer adapter ✅

> **Status:** Done
> Spec: [00-overview.md](00-overview.md)

**Goal:** a configured `claude` reviewer returns findings on a diff from a fresh, read-only session. Proven with a stub `claude`.

## Tasks

- [x] Add `env/reviewers/claude.js` and register it in `BUNDLED_ADAPTERS`
- [x] Build the prompt (decision 3): fixed instructions, the diff by file path, the phase file, the overview's `## Acceptance criteria`; the answer format is the generic JSON-lines finding shape
- [x] Run `claude -p` in the spec's worktree with read and search tools only and no permission prompts possible (decision 2); honour `host.claude`, an optional `model`, and `timeoutMs` (default 5 minutes)
- [x] Parse the answer: findings to checks through `levelFor`; an answer with no parsable line and no explicit "no findings" marker is `failed`, never zero findings
- [x] Document the entry in `core/env.config.md`
- [x] Add `reviewer-claude.test.js`: the argument list holds no write or shell tool, findings mapped, an empty explicit pass, garbage is `failed`, a timeout is `failed`, `claude` missing is `missing`
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done.
