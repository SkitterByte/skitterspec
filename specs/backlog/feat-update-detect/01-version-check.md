---
github_issue_id: "#372"
---

# Phase 1 — Record the version, and a pure version check ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started
> **Blocked on:** feat-global-install landing on main — it settles what
> `skitterspec` resolves to and edits the same manifest code

**Goal:** the manifest records the version that wrote it, and a pure function
says whether the installed CLI is newer, older, the same, or cannot-tell.

## Tasks

- [ ] `writeManifest` stamps `installedVersion` from the distribution's
      `package.json`, and `readManifest` returns it, with `null` for a manifest
      written before this.
- [ ] Add `env/updatecheck.js` with:
      - `installedVersion({ projectDir, distribution, env, fs })`, which
        reads `node_modules/<distribution>/package.json` first, then the
        `skitterspec` on PATH followed to its `package.json`, and returns
        `null` when neither is found;
      - `compareInstall({ recorded, installed })`, which returns `newer`,
        `older`, `same` or `unknown`, comparing as semver, prerelease included.
- [ ] Tests: each comparison outcome. Resolution prefers `node_modules`,
      follows a symlinked global bin and handles Windows `.cmd`. **Stays silent:**
      no recorded version, no CLI found and an unparseable version all give
      `unknown`.
- [ ] Run `pnpm test`, which must be green.
