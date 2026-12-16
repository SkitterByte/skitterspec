---
github_issue_id: "#545"
---

# Phase 1 — Home renderer and old-route redirects ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** the hub opens on Needs you, then projects → agents and specs.

## Tasks

- [x] Home renderer: the Needs-you strip, then project sections (agents, then
      specs by group, with Today/Parked filters, then Ideas with Spec it)
- [x] Each agent links to its feed page, and each spec to its spec page
- [x] Projects come from the registry (`~/.skitterspec/projects.json`)
- [x] Unreachable host → named in the section, no guesses
- [x] Redirect the old place URLs; remove their renderers
- [x] Tests (`hub-home.test.js`, `hub-routes.test.js`), including a stays-silent
      test for a project with no agents and an empty backlog; `pnpm test` green
