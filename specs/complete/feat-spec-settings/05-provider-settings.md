---
github_issue_id: "#400"
---

# Phase 5 — Provider settings ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** Each installed provider contributes its config keys, which are
settable with local validation, plus a `set` / `not set` credential row that
never touches a value. Proven by per-provider tests.

## Tasks

- [x] provider-kit: `settingsEntries(config)` and `credentialPresent(config,
      env)` → `{ present: boolean, via: 'env' | 'store' | 'command' | null }`.
      The value is never returned. A `command` source (password manager) is
      reported as `configured`, without running it.
- [x] github, azure-boards, linear, jira: entries for their config keys
      (repo/org/project/board, ownership, intake labels, description mode,
      `auth.tokenEnv` as `plain`), validators from their own config loaders,
      and the secret row naming `<bin> spec-sync credentials set`.
- [x] Re-vendor provider-kit into the provider packages, as the build does.
- [x] Common discovers the installed provider through `provider.js` and merges
      its entries. A provider that fails to load is listed as `cannot tell`.
- [x] After a provider change, suggest `<bin> spec-sync doctor`.
- [x] Tests: each provider's entries validate; `credentialPresent` with env
      set, store entry, neither, and a command source (not executed); output
      never contains a fixture token; the sniff refuses a token pasted into
      `auth.tokenEnv`. Run `pnpm test`, green.
