---
github_issue_id: "#605"
---

# Phase 2 — Manual steps justified, and deferred to the run's end ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** an auto run asks for a person's steps once, at its end, and a step
an agent could do is flagged where it is written.

## Tasks

- [ ] Read `- Why a person:` and `- Blocks: phase N` in `env/manual.js` and
      `env/steps.js`
- [ ] Add `spec-env manual <spec> --lint`: lists steps with no reason, exits 0
- [ ] Let `run phase <spec> <n> --commit <sha> --steps-open` record a phase
      committed with steps open; `run status` lists every deferred step
- [ ] Rewrite the manual-steps stop in `autonomous.md`: commit and carry on;
      stop before phase N only for a step with `Blocks: phase N`
- [ ] Make the run's ending list every deferred step once, under
      `spec-reports.md`'s rows, and update that rule
- [ ] Update `/spec` and `/spec-next`: before writing a manual step, ask
      whether the run could do it; if it could, write a self-check instead
- [ ] Show `steps open` on the board and the hub row for a phase committed
      this way, so it never reads as finished
- [ ] Add `run-deferred.test.js` and `manual-lint.test.js`, with stays-silent
      tests for a justified step and a spec with no manual section. Run
      `pnpm build && pnpm test`, green

## Self-checks

- [ ] The lint runs on this spec and exits clean

  ```sh
  node packages/common/bin/skitterspec.js spec-env manual feat-run-self-checks --lint
  ```

  - Expect: prints manual --lint:
