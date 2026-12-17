---
github_issue_id: "#635"
---

# Phase 3 — One verdict per pass, and the eval re-scored ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** an open review's thread offers no verdict buttons and links to the
review, and a scripted run scores 0 off-hub links.

## Tasks

- [ ] Render a review item on the thread as its link plus a free-text reply,
      with no verdict chips (`env/specpage.js`, `env/serve.js` reply box)
- [ ] Refuse a chip POSTed for a review item with "the verdict is on the
      review page"; a typed reply still goes through as `discuss`
- [ ] Add `packages/common/test/thread-one-verdict.test.js`, and a case in
      `eval-surfaces.test.js` that scores a freshly rendered store as 0
      double-verdict
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done

## Manual steps

- [ ] Score a scripted run on real claude
  - Where: any terminal
  - Why a person: a real scripted run costs tokens, so it runs only when asked (`feat-run-evals` decision 7)

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/hub-is-the-door && node packages/common/bin/skitterspec.js eval run two-green-phases
  ```

  - Result: PASS, with `surfaces: 0 off-hub` and 1 or more hub links
