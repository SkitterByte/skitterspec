---
github_issue_id: "#426"
---

# Phase 4 — Install a local build globally, Mac and VM ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** `pnpm install:local [--vm]` puts the current build on the Mac's global install and, with `--vm`, the VM's, proven by `install-local.test.js` and one real run.

## Tasks

- [x] Add `scripts/install-local.js` and the `install:local` script: build, `npm pack` each distribution already installed globally into a gitignored folder, `npm i -g` the tarballs
- [x] `--vm`: refuse when `vm` is not on PATH; map the tarball paths under `$HOME` to `\\Mac\Home\…` and run `vm npm i -g` with them; refuse a path outside `$HOME`
- [x] Print each install's `--version` and the `skitterspec update` to run per project
- [x] Tests with stubbed `npm` and `vm`: installed set detected, `--vm` without `vm` refuses, path mapping, nothing installed globally refuses
- [x] Document it in `RELEASING.md` as the way to try a change without a release
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done
- [x] Run it for real from the primary checkout (`pnpm install:local --vm`) and confirm `skitterspec --version` and `vm skitterspec --version` print the same sha
