---
github_issue_id: "#455"
---

# Phase 1 — Design the hub and the per-spec page ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a static mock-up of both pages, approved on this phase's review
page, that later phases and members build to.

## Tasks

- [ ] List what each page must show, from the board's four groups, the to-do
      digest, the due waits, the report rows and the review page
- [ ] Mock up the hub as static HTML in `design/hub.html` in this spec's
      folder: by project and by status, phone width first
- [ ] Mock up the per-spec page in `design/spec.html`: Summary, Review,
      Steps, Questions and History, as tabs or as one page, with the choice argued
- [ ] Mock up manual steps on the per-spec page as a guide: numbered, one
      step open at a time, each SQL or KQL script shown in full with a copy
      control, and a box under it to paste the result back
- [ ] Show the states that are easy to forget: nothing in flight, a project
      that cannot be read, a wait that is due, an agent not seen for a while
- [ ] Record the layout choices in `Notes` below
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

The mock-ups use the review page's existing styles
(`packages/common/assets/review`) so the pages read as one product.
