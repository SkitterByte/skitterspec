---
github_issue_id: "#535"
---

# Phase 1 — Agent page: header, working, needs inline ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** one page answers "what is this agent doing, and does it need me?".

## Tasks

- [ ] Host: needs for one spec (open asks, an armed review, open manual steps)
- [ ] Route `/agent/<project>/<name>`: header from the roster, including
      context % from the usage tee
- [ ] Body: working + activity line, or the needs oldest first, using the spec
      page's question, verdict and step renderers
- [ ] Steps need: every open step expanded (title, where, script with copy,
      result box); a done step collapses to its title
- [ ] Review need: counts, verdict buttons, and an "Open the diff" link
- [ ] Gone agent: say so, with the resume command
- [ ] Tests (`agent-page.test.js`): each need kind renders and posts to its
      store, several needs stay independent, a gone agent never reads as current;
      `pnpm test` green
