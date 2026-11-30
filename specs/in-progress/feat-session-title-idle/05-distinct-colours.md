---
github_issue_id: "#385"
---

# Phase 5 — No two projects share a square 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** each skitterspec project on this machine gets a square no other
holds, pinned on first use, proven by engine tests over a fake set of
projects.

## Tasks

- [x] `env/colour.js`: list the squares the other skitterspec projects on this
      machine hold (their pinned square, else their automatic one), from the
      folders `knownDirs` finds that carry a skitterspec manifest, each
      linked worktree folded into its primary checkout (as `updateall.js`
      does)
- [x] Pin on first use: a project with no square set takes its name's square,
      or the next free one after it, and writes it to `.spec-env/local.json`;
      once all eight are taken it keeps its name's square (decision 13)
- [x] Bare `/spec-colour` lists the other projects and their squares, and
      flags any it shares
- [x] Keep the per-prompt cost flat: the machine-wide lookup runs only when a
      project has no pinned square
- [x] Tests: two projects whose names hash alike get different squares; a
      pinned square never moves when another project appears; a full house
      repeats rather than fails; an unreadable transcript root or another
      project's broken `local.json` falls back to the automatic square
      without writing over anything; the bare listing names the clash
- [x] Update `docs/reference.html`, run `pnpm build`, `pnpm relink` and
      `pnpm test` — green before the phase is done

## Manual steps

- [ ] In a session in this worktree, send `/spec-colour` and check it shows
      skitterspec's square (🟨, pinned on first use), lists the other
      projects on this machine (ereqs, skitterload, skittership, tendering)
      with their squares, and names the free ones
