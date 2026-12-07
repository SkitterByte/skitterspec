---
github_issue_id: "#470"
---

# Phase 5 — Manual steps as a guide ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a reader can work a spec's manual steps from its page alone, copying
each script and pasting each result back, proven by `spec-steps.test.js` and
one real run from a phone.

## Tasks

- [ ] Add `env/steps.js`: read every open step from `## Manual steps` and
      `## Proof` across the phase files, with its fenced scripts, and read a
      proof's `Query:` file into the step
- [ ] Add the `Result:` line to the phase grammar in `env/phases.js`, and to
      `assets/rules/spec-format.md` and the `/spec` template, with the
      where, what and expected wording for a step
- [ ] Render Steps to the design: numbered, one step open at a time, each
      script in full with a copy control and its language label
- [ ] Add the result box under each script that wants one, and the Done
      control; POST both to the review server, admitted by the token
- [ ] Add the `<spec>.steps.json` store: keyed by phase, step and script,
      bounded size, validated like a pass; a corrupt store shows steps and
      takes nothing
- [ ] Add `spec-env steps <spec> --json`, and have `/spec-next` and
      `/spec-resume` apply what is waiting: tick, write the result, commit
- [ ] Show open steps under Needs you on the hub, with a link to the Steps
      section
- [ ] Add `packages/common/test/spec-steps.test.js`, with the stays-silent
      cases: no manual steps, a step with no script, a query file that is
      missing (named, and the step still shown)
- [ ] Update `docs/review.html` and `docs/hub.html` and run
      `node scripts/docs-freshness.js verify review hub`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

- [ ] On the phone, open a spec with a SQL step and a proof: copy the script
      from the page, paste a result back, press Done, then run `/spec-resume`
      and check the phase file holds the tick and the result
