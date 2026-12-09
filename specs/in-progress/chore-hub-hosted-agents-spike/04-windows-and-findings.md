---
github_issue_id: "#515"
---

# Phase 4 — Windows, findings, follow-up spec ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** the spike runs on Windows or its gap is named, the Findings table is
complete with a verdict, and the follow-up feature is specced.

## Tasks

- [ ] Run phases 1–3's flow in the Windows VM (`vm`) and record what differs:
      paths, process spawning, hook execution
- [ ] Fill every Findings row, with evidence, and write the verdict: option 4,
      option 1, or neither
- [ ] Write the network security outline for the feature in the Findings:
      token, the fixed set of commands, known projects and specs only, and
      what a stolen hub link could do
- [ ] `/spec` the follow-up `feat-` spec from the Findings, or record why there
      is none
- [ ] Cancel the toy spec with `/spec-cancel` and remove its worktree
- [ ] `pnpm test` green
