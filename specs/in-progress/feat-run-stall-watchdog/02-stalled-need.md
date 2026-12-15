---
github_issue_id: "#583"
---

# Phase 2 — The stalled need, on every page, with Resume 🔄

> Spec: [00-overview.md](00-overview.md)

**Goal:** a stalled run is a need you can see and resume from the hub, on a hosted session and on a CLI tab.

## Tasks

- [x] Add the `stalled` kind to `env/needs.js`, from the host's session record (hosted) or from an idle bound agent with an active run and nothing owed for 2 minutes (CLI tab, decision 4)
- [x] Count it in the roster's `needs-you`, the hub's Needs-you rows and `status --board`
- [x] Render it on the agent page ("Stopped early", the reason, how long ago, and Resume), on the hub's hosted row (the reason and Resume), and as a notice on the spec page saying where Resume is; escape the reason
- [x] Resume, paired only: a hosted session through the host's `/run` resume carrying its session id; a CLI tab through an inbox message `/spec-next`
- [x] Show a `failed` session under the same kind with its error (decision 6)
- [x] Update `docs/hub.html` and `docs/reference.html`, then `node scripts/docs-freshness.js verify hub reference`
- [x] Add `needs-stalled.test.js`: both sources, the 2 minute threshold with a fake clock, unpaired Resume refused, escaping, and stays-silent cases (a working agent, an idle agent with no run, a `cannot-tell` agent)
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done.
- [ ] Bring main in (`spec-env integrate`): 41 commits behind, and the only conflicts are the `verified:` stamps in `docs/hub.html` and `docs/reference.html`; keep either, then re-read both and `node scripts/docs-freshness.js verify hub reference`. Main also brings `spec-env sandbox`, the session `pid`/`pidStart` its kill checks, and `## Self-checks`
- [ ] Turn the drill plan below into a `## Self-checks` section, one `sh` script and `Expect:` each, against a drill target a sandbox session cannot harm (not this spec's own worktree); a script never uses `pkill`
- [ ] Run `skitterspec spec-env selfcheck feat-run-stall-watchdog --phase 2`, then `pnpm build` and `pnpm test` — green before the phase is done.

## Drill plan

The run does these itself, in a sandbox host started from this worktree's code,
so the operator's own host is never touched. Not checkboxes yet: the task above
writes each as a self-check.

- The sandbox comes up on this branch's code — `spec-env sandbox up feat-run-stall-watchdog`; Expect: `json up = true`
- A hosted run on the drill target is working — `sandbox run … <target> next`, then `sandbox status --json`; Expect: `json sessions.0.state = working`
- A first kill is resumed — `sandbox kill … <target>`, wait, `sandbox status --json`; Expect: `json sessions.0.stall.resumed = true` and the state back to `working`
- A second kill is held — kill again, wait; Expect: `json sessions.0.state = stalled`
- It is a need of kind `stalled` — `sandbox status --json`; Expect: `json needs.stalled = 1`
- Resume continues the same session — `sandbox run … <target> resume`; Expect: `json sessions.0.state = working`, same `sessionId` as before
- The sandbox is removed — `sandbox down feat-run-stall-watchdog`; Expect: `prints state removed` (or the verb's own line)

## Manual steps

- [ ] 1. When a real run next stops early, read its "Stopped early" card on your phone and press Resume
  - Where: the hub, on your phone
  - Why a person: only a person can judge how the card reads on a real screen, and Resume needs a paired device
  - Result: the card shows the reason and how long ago; after Resume it goes, the session reads `working`, and the run carries on
