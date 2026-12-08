---
github_issue_id: "#465"
---

# Phase 3 — Skills ask through the page 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** the lifecycle skills post their decision points and wait, proven
by the asset tests and one real question answered from a phone.

## Tasks

- [x] Write `packages/common/assets/skills/spec-diff/ask-wait.md`: post, the
      banner, the wait, the claim, recording a tab reply, re-arming
- [x] Route the offered unblock through it in
      `assets/rules/offered-unblocks.md`, keeping once-per-obligation
- [x] Route the follow-up offer in `assets/rules/spec-reports.md`
- [x] Route an autonomous run's stop in `assets/skills/spec-next/autonomous.md`
- [x] Route the grill's batched questions in `assets/skills/spec/SKILL.md`
- [x] Say in each place that a `file://` page starts no wait, as the review
      wait does
- [x] Extend the asset tests for the new file and the changed wording; run
      `pnpm build` first
- [x] Update `docs/reference.html` and run
      `node scripts/docs-freshness.js verify reference`
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done
- [x] A claim prints the answer first (`q1 answered: Left`, then its note and
      when), not the question and its options again; found in the phone test
- [x] Add `pnpm build` to the restart step: the server runs the built
      `packages/skitterspec`, so a restart without a build reloads old code

## Manual steps

- [x] Put this branch live, so the primary checkout runs its engine: type
      `/spec-live feat-spec-page-questions`
- [x] Restart the review server with the primary checkout's own engine (the
      `skitterspec` on PATH is an installed release, without the answer
      route). This mints a new token, so every review link open now stops
      working; take the new links from what it prints

  ```sh
  cd /Users/reubengreaves/code/skitterspec
  pnpm build
  node packages/common/bin/skitterspec.js spec-env review serve --stop
  node packages/common/bin/skitterspec.js spec-env review serve --host 0.0.0.0
  ```

- [x] Post a test question, open the spec's page on the phone (it opens on
      Questions), pick an option and press Send, then claim it in the
      terminal; the claim prints the option you picked

  ```sh
  cd /Users/reubengreaves/code/skitterspec
  printf '%s' '{"text":"Phone test: which way?","options":[{"value":"left","label":"Left","hint":"Recommended"},"right"],"free":true}' > /tmp/q.json
  node packages/common/bin/skitterspec.js spec-env ask feat-spec-page-questions --file /tmp/q.json
  # answer on the phone, then:
  node packages/common/bin/skitterspec.js spec-env ask feat-spec-page-questions --claim-since "$(date -u -v-1H +%Y-%m-%dT%H:%M:%SZ)"
  ```

- [ ] Start an autonomous run that will stop on a question, answer it from
      the phone, and check the run carries on with that answer

## Notes

- **Batches claim with `--all`.** The window refuses two answers, as a pass's
  does; for questions posted together that refusal guards nothing, because the
  first answer to each question wins. `ask --claim-since --all` claims every
  answer in the window, one per question, and lists those still open.
- **A new spec's first grill has no page.** `/spec` grills before the spec's
  folder exists, and the page needs the folder. The grill goes through the
  page once Phase B has written it, or when a spec is re-grilled.
- The running review daemon predates the answer route, so the manual step
  needs it restarted first.
