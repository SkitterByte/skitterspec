---
github_issue_id: "#472"
---

# Phase 6 — The spec as a page ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** a spec's markdown files read as formatted pages on its Spec tab,
proven by `spec-markdown.test.js`.

## Tasks

- [x] Read the markdown renderer `tada/page.js` already has for recaps, and
      move it to `env/markdown.js` as the one renderer both pages use
- [x] Extend it to what a spec uses and it lacks: headings, paragraphs,
      lists, task lists, tables, fenced code, block quotes, links, emphasis
      and inline code; every other character escaped; the ta-da tests pass
      unchanged
- [x] Show the header block (`> **Type:** …`) as a definition table, and the
      frontmatter not at all
- [x] Add the Spec tab to `design/PSpec.html` and `DSpec.html`: the overview first, then a list of the phase files
      with their status, each opening in place
- [x] Add the `doc` route to `serve.js`: only a file inside the spec's own
      folder, by name, never a path
- [x] Rewrite links between the spec's files to the `doc` route; show any
      other relative link as text
- [x] Give fenced code the script box and Copy control the Steps tab uses
- [x] Add `packages/common/test/spec-markdown.test.js`: each construct, raw
      HTML and a `javascript:` link shown as text, a path with `..` refused,
      and the unusual-but-healthy cases (an empty file, a phase with no
      tasks, a table with one column)
- [x] Update `docs/review.html` and run
      `node scripts/docs-freshness.js verify review`
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done
