---
github_issue_id: "#634"
---

# Phase 2 — Every other page link through the hub ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** the authoring, ask, steps, manual, epic and run pages and the
re-shown banner print hub addresses from the same resolver, and the skills
relay them.

## Tasks

- [x] Route `reshowStack` (`cli.js`), the authoring render (`--docs`), `ask`,
      `steps`, `manual`, `epicpage` and `runpage` links through `hub/link.js`
- [x] Update `assets/skills/spec-diff/review-wait.md` and `ask-wait.md`: the
      banner example and the tier table describe the hub's stack and the
      `hub:` fallback line
- [x] Update every skill that quotes a 7760 stack to the hub's
      (`grep -rn ':7760' packages/common/assets` comes back empty)
- [x] Add `packages/common/test/hub-link-pages.test.js`: one case per page,
      each printing a hub address, and each falling back with a reason
- [x] Update `docs/hub.html` (the hub is where every link lands) and stamp it
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done

## Self-checks

- [x] No shipped skill quotes a review-server link

  ```sh
  grep -rln ':7760/' packages/common/assets || echo "none"
  ```

  - Expect: prints `none`
