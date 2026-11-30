---
github_issue_id: "#385"
---

# Phase 5 — No two projects share a square ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** each skitterspec project on this machine gets a square no other
holds, pinned on first use, proven by engine tests over a fake set of
projects.

## Tasks

- [ ] `env/colour.js`: list the squares the other skitterspec projects on this
      machine hold (their pinned square, else their automatic one), from the
      folders `knownDirs` finds that carry a skitterspec manifest, each
      linked worktree folded into its primary checkout (as `updateall.js`
      does)
- [ ] Pin on first use: a project with no square set takes its name's square,
      or the next free one after it, and writes it to `.spec-env/local.json`;
      once all eight are taken it keeps its name's square (decision 13)
- [ ] Bare `/spec-colour` lists the other projects and their squares, and
      flags any it shares
- [ ] Keep the per-prompt cost flat: the machine-wide lookup runs only when a
      project has no pinned square
- [ ] Tests: two projects whose names hash alike get different squares; a
      pinned square never moves when another project appears; a full house
      repeats rather than fails; an unreadable transcript root or another
      project's broken `local.json` falls back to the automatic square
      without writing over anything; the bare listing names the clash
- [ ] Update `docs/reference.html`, run `pnpm build`, `pnpm relink` and
      `pnpm test` — green before the phase is done

## Manual steps

- [ ] In a session in another skitterspec project (ereqs or tendering), send a
      prompt, then here send `/spec-colour` and check it lists that project
      with a different square from skitterspec's
