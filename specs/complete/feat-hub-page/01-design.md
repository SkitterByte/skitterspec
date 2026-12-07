---
github_issue_id: "#455"
---

# Phase 1 — Design the hub and the per-spec page ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** a static mock-up of both pages, approved on this phase's review
page, that later phases and members build to.

## Tasks

- [x] List what each page must show, from the board's four groups, the to-do
      digest, the due waits, the report rows and the review page
- [x] Mock up the hub as static HTML in `design/hub.html` in this spec's
      folder: by project and by status, phone width first
- [x] Mock up the per-spec page in `design/spec.html`: Summary, Review,
      Steps, Questions and History, as tabs or as one page, with the choice argued
- [x] Mock up manual steps on the per-spec page as a guide: numbered, one
      step open at a time, each SQL or KQL script shown in full with a copy
      control, and a box under it to paste the result back
- [x] Show the states that are easy to forget: nothing in flight, a project
      that cannot be read, a wait that is due, an agent not seen for a while
- [x] Record the layout choices in `Notes` below
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

The mock-ups use the review page's palette, copied into `design/mock.css`, so
the pages read as one product and open from disk with nothing beside them.
The same four key screens are on a design canvas at phone size:
https://claude.ai/artifact/F3vMndKgAindbwJfq5s8z8

**What each page shows**

- Hub: the board's four groups (Needs you, Running, Waiting, Done today);
  the same rows by project; the to-do digest as Start here, the last working
  day and the standup; agents by state.
- Spec page: open manual steps and proofs; open and answered questions; the
  last report block and the phase index; the diff page; a timeline.

**Layout choices**

1. **Phone width first, one column.** Wider screens get the same column,
   capped at 860px. No second layout to keep in step.
2. **The hub is tabs over one list**, not a kanban: By status (default), By
   project, Yesterday & today, Agents. Four columns do not fit a phone, and
   the two groupings are the same rows sorted differently.
3. **Needs you is always first**, and each row says what it needs in a chip
   (review, question, manual steps, complete) with one line of detail and
   the agent and its age beneath.
4. **The spec page is tabs, not one long page.** Review is the long diff
   page that exists today; under it, steps and questions would be buried.
   The tab that needs the reader opens first, and tabs with something open
   carry a count.
5. **Steps are a numbered accordion, one open at a time.** Each has Where and
   Expect, then every script whole in its own box with Copy, then the result
   box directly under the script it belongs to, then the agent's pass or
   fail under that.
6. **Three step shapes**: a script with a result; a message to send, with
   its blanks highlighted; a wait on a person, with one button for "this has
   happened". A proof is a step whose `Passed` is disabled until a result
   is in.
7. **Cannot-tell is drawn as its own grey row**, never as an empty group: an
   unreadable project, a review server that is down (with the command), an
   agent not seen for a while.
8. **Buttons are 44px tall**; mono type is kept for names, scripts and
   results only.
