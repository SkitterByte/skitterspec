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
- [ ] Render Steps to `design/PStep*.html` and `DStep*.html`: one step per
      screen on a phone with an index (`PStepIndex`), the list beside the
      step on a desktop; each script in full with its language label
- [ ] Add the result box under each script that wants one, and the Done
      control; POST both to the review server, admitted by the token
- [ ] Add the `<spec>.steps.json` store: keyed by phase, step and script,
      bounded size, validated like a pass; a corrupt store shows steps and
      takes nothing
- [ ] Add the problem kind: "Something went wrong" on every step that sends
      something back, the `{kind, reason, text}` post, a replacement script
      marked under the old one, and earlier attempts kept
      (`PStepWrong`, `PStepWrongFix`, `PStepFail`, `PStepWaitWrong`)
- [ ] Add the page script: Copy, Paste where the clipboard is available,
      drafts in `localStorage`, and the message blanks filling the preview
      (`PStepMessage`); the form still works with script off
- [ ] Keep a proof's Passed disabled until a result is in (`PStepProof`)
- [ ] Mark a step "at the desk" when it carries a shell script
- [ ] Add `spec-env steps <spec> --json`, and have `/spec-next` and
      `/spec-resume` apply what is waiting: tick, write the result, commit
- [ ] Add `spec-env steps wait <spec> --since` and `--claim-since`, sharing
      the ask wait; have `/spec-next` end a manual-steps stop waiting on it
- [ ] On a claimed result, have the skill judge it against the step's
      expected value and record pass, fail or problem with one line of why, shown
      under the result on the page
- [ ] Have the skills write a step found mid-run into `## Manual steps`
      before telling the reader about it
- [ ] Add the `text` block (a message to send, blanks named) and the
      `Waiting on:` line to the grammar, the format rule and the page
- [ ] Show open steps under Needs you on the hub, with a link to the Steps
      section
- [ ] Add `packages/common/test/spec-steps.test.js`, with the stays-silent
      cases: no manual steps, a step with no script, a query file that is
      missing (named, and the step still shown)
- [ ] Update `docs/review.html` and `docs/hub.html` and run
      `node scripts/docs-freshness.js verify review hub`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done

## Manual steps

- [ ] With a run stopped at its manual steps and its tab left alone, paste
      a result on the phone and check the page shows pass or fail and the
      next step, without touching the terminal
- [ ] On the phone, open a spec with a SQL step and a proof: copy the script
      from the page, paste a result back, press Done, then run `/spec-resume`
      and check the phase file holds the tick and the result
