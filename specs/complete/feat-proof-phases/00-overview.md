---
github_identifier: "#433"
github_url: "https://github.com/SkitterByte/skitterspec/issues/433"
---

# Proof phases: verify after the deploy, with a query and a sign-off

> **Type:** Feature
> **Name:** feat-proof-phases (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-03
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/433
> **Area:** packages/common/src/env/{phases,resolve,nextaction}.js, packages/sync-core/src/manual-steps.js, packages/common/assets/skills/{spec,spec-next}, packages/common/assets/rules/spec-format.md
> **Epic:** epic-wait-states
> **Waits on:** none
> **Docs:** reference, review

## Summary

A phase can now be a proof: a hypothesis, a saved query in the repo, and the
result you expect. Claude runs the query and writes down what came back, with
the evidence. A person reads it and marks it passed.

## Problem

Checking that a change worked in production is written today as a manual
step, often with a KQL query pasted under it. The query is not a file anyone
can re-run, the expected result is not written down, and the actual result
lives in a chat message. The person has to run the query themselves, although
the agent could, and nothing separates "I ran it" from "it passed".

## Acceptance criteria

- A phase file with a `## Proof` section parses to hypothesis, command, expected, actual and a passed flag (proven by `node --test packages/common/test/env-phases.test.js`)
- A phase whose `## Proof` is not marked passed is not done, whatever its task boxes say (proven by `node --test packages/common/test/env-nextaction.test.js`)
- A phase file with no `## Proof` section behaves exactly as today (proven by the stays-silent case in `env-phases.test.js`)
- `/spec-next` on a proof phase runs the command, fills `Actual`, saves the output beside the spec, and stops without ticking `Passed` (proven by `node --test packages/common/test/assets-proof.test.js` after `pnpm build`)
- An autonomous run stops at a proof phase for a person (proven by the stop-conditions case in `assets-proof.test.js`)

## Decisions

1. **A section, not a phase type.** `## Proof` sits in an ordinary phase file,
   as `## Manual steps` does. A new type would need its own lifecycle in
   every skill and provider.
2. **skitterspec does not know App Insights.** The section holds a shell
   command and the path of a query file kept in the repo. The project chooses
   the tool: `az monitor app-insights query`, `psql`, `curl`. Rejected: a
   built-in App Insights runner, which every other stack would have to route
   round.
3. **The agent gathers; a person decides.** `/spec-next` runs the command and
   writes `Actual` and the evidence path. Only a person ticks `Passed`. The
   agent may say whether actual matches expected, and never ticks on it.
4. **A command that cannot run is cannot-tell, not a failure.** Not logged
   in, tool missing, non-zero exit: `Actual` records that, the phase stops,
   and nothing is marked failed (`negative-checks.md` rule 4).
5. **Evidence is a file beside the spec**, `evidence/<phase>-<date>.txt`, so
   the review page and the tracker can link it. Output is truncated at a
   stated size with the truncation said.
6. **The command is shown and confirmed on first run per phase.** It reaches a
   production system, so the operator sees the exact line before it runs.
   The secret guard applies to it like any other command.
7. **A proof phase usually carries a `Blocked on:`** naming the deploy it
   waits for. The grill asks for both together; this spec needs nothing from
   `feat-wait-reminders` to work with today's line.

## Solution overview

````
## Proof

**Hypothesis:** inbox count p95 drops below 300 ms after phase 2.
**Query:** `queries/inbox-count-p95.kql`
**Expected:** p95 under 300 ms over 5 working days; before was 1,900 ms.
**Actual:** —
**Evidence:** —

```sh
az monitor app-insights query --app <app-id> --analytics-query "$(cat queries/inbox-count-p95.kql)"
```

- [ ] Passed
````

`phases.js` parses the section and `phaseIsDone` requires `Passed` where the
section exists. `/spec-next` treats it as it treats manual steps: build
anything before it, run the command, write the result, render with
`--buttons manual`, stop `⚠️`.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Spec format | add | `## Proof` section in a phase file |
| Spec format | add | `evidence/` folder in a spec |
| Business rule | update | a phase with an unpassed proof is not done |
| Skill/rule | update | `/spec`, `/spec-next`, `autonomous.md`, `spec-format.md` |
| Tracker summary | update | an open proof shows as an open manual step |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Parse the section and hold the phase open | ✅ | [01-format.md](01-format.md) |
| 2 | `/spec-next` runs it; the grill writes it | ✅ | [02-skills.md](02-skills.md) |

## Open questions

None.

## Changelog

- 2026-12-03 — Spec created.
- 2026-12-04 — Phase 1: `phaseIsDone` lives in `resolve.js`, not `phases.js`;
  `readProof` sits in `phases.js` and `phaseProgress` honours it too, so the
  handoff count agrees with `/spec-next`. sync-core shares no code with
  common, so it carries a twin parser (`parseProofStep`); an open proof never
  hoists the `## Manual steps` section.
- 2026-12-04 — Phase 2: evidence is cut at 200 KB, the size Decision 5 left
  unstated. A later `/spec-next` that finds `Actual` filled re-lists the proof
  rather than re-running the command. The phase template's `## Proof` command
  placeholder is allowlisted in `assets-fences.test.js`, as a template for the
  author rather than a fenced message to the reader.
- 2026-12-04 — Completed; all phases done, tests green.
