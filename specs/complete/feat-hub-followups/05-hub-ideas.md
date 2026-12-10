---
github_issue_id: "#552"
---

# Phase 5 — Ideas on the hub, with Spec it ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

> **Note:** `feat-hub-agents-home` carries this Ideas list into each project's section on the new home.

**Goal:** a project's hub page lists its ideas, and Spec it on a paired device starts a hosted `/spec` whose grill comes to the new spec's page.

## Tasks

- [x] Read each project's `idea list --json` into the hub model and render an Ideas list on the project view
- [x] Add a Spec it button (paired only) that posts `verb=spec target=idea:<id>` to `_drive/<project>`
- [x] Have the host's `spec` verb derive the spec name from the idea's title, run `spec-env up <name> --docs` in the primary checkout, start the session in that worktree with `/spec idea:<id>` and the name, and bridge its questions to that spec's page
- [x] Have the hub link the new spec's item once it exists
- [x] Add `hub-ideas.test.js` (list rendered, button only when paired, verb provisions before prompting); `pnpm build` and `pnpm test` green
- [x] Update `docs/hub.html`, then `verify`

## Notes

- The host keeps an idea's session under the spec it becomes, so its waits, questions and hub row are that spec's own. The hub's redirect after Spec it opens that spec's item.
- A tracker-kept idea is `#<n>`, a file-kept one `idea:<id>`; `spec` takes both.
- The spec name is `feat-` and the title's first five words. The grill may decide it is a chore; the spec's Type header records the kind.
- The provisioning plan is read for its one `git worktree add <path> -b <branch> <base>` line. A path with a space is refused, not guessed.

- Found on the phone check and fixed here: the device cookie is SameSite=Lax (a Strict one is not sent on a link opened from another app); Spec it opens a Starting item for a spec not yet on the board; a spec being written with an open question is in Needs you.

## Manual steps

- [x] Pair the phone with this branch's test hub: open the `remote:` pairing link `host pair` printed, within 10 minutes of it being minted
  - Where: phone
  - Result: the hub says "This device is paired"
- [x] Open the skitterspec project on the test hub, find an idea you are happy to spec, and press Spec it
  - Where: phone, http://100.126.111.34:7799/ef2f43ab4658c0e9505f5dbb3b96bab4/?project=skitterspec
  - Result: the hub opens the new spec's item, with a hosted session working on it
- [x] Answer the first grill question on the new spec's page
  - Where: phone, the new spec's page (from its item)
  - Result: the question arrived on that spec's page and the answer was taken
