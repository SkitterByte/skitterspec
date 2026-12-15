---
github_issue_id: "#583"
---

# Phase 2 — The stalled need, on every page, with Resume ✅

> Spec: [00-overview.md](00-overview.md)
> **Status:** Done · steps open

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
- [x] Bring main in (`spec-env integrate`): 41 commits behind, and the only conflicts are the `verified:` stamps in `docs/hub.html` and `docs/reference.html`; keep either, then re-read both and `node scripts/docs-freshness.js verify hub reference`. Main also brings `spec-env sandbox`, the session `pid`/`pidStart` its kill checks, and `## Self-checks`
- [x] Write the `## Self-checks` below, one `sh` script and `Expect:` each; a script never uses `pkill`. No spec worktree can host a real `claude` safely, so `sandbox up` gains `--claude <path>` and the drill runs a stub CLI
- [x] `spec-env needs --host-state <dir>`: the host's `/needs` reads its own sessions, so a sandbox host sees its own stall
- [x] Run `skitterspec spec-env selfcheck feat-run-stall-watchdog --phase 2`, then `pnpm build` and `pnpm test` — green before the phase is done.

## Self-checks

Run in order, in a sandbox host started from this worktree whose sessions
run `scripts/stub-claude.cjs`, not `claude`: it spends
nothing and writes nothing. The drill target is this spec, whose run record is
active with this phase left.

- [x] The sandbox comes up running the stub

  ```sh
  pnpm exec skitterspec spec-env sandbox down feat-run-stall-watchdog >/dev/null 2>&1; pnpm exec skitterspec spec-env sandbox up feat-run-stall-watchdog --claude scripts/stub-claude.cjs --json 2>/dev/null
  ```

  - Expect: json up = true

- [x] A hosted run is working

  ```sh
  pnpm exec skitterspec spec-env sandbox run feat-run-stall-watchdog feat-run-stall-watchdog next >/dev/null 2>&1 && sleep 4 && pnpm exec skitterspec spec-env sandbox status feat-run-stall-watchdog --json 2>/dev/null
  ```

  - Expect: json sessions.0.state = working

- [x] A first kill is resumed by the host

  ```sh
  pnpm exec skitterspec spec-env sandbox kill feat-run-stall-watchdog feat-run-stall-watchdog >/dev/null 2>&1; sleep 8; pnpm exec skitterspec spec-env sandbox status feat-run-stall-watchdog --json 2>/dev/null
  ```

  - Expect: json sessions.0.state = working

- [x] A second kill is held as stalled

  ```sh
  pnpm exec skitterspec spec-env sandbox kill feat-run-stall-watchdog feat-run-stall-watchdog >/dev/null 2>&1; sleep 8; pnpm exec skitterspec spec-env sandbox status feat-run-stall-watchdog --json 2>/dev/null
  ```

  - Expect: json sessions.0.state = stalled

- [x] The stall is a need of kind stalled

  ```sh
  pnpm exec skitterspec spec-env sandbox status feat-run-stall-watchdog --json 2>/dev/null
  ```

  - Expect: json needs.stalled = 1

- [x] Resume continues the same session

  ```sh
  pnpm exec skitterspec spec-env sandbox run feat-run-stall-watchdog feat-run-stall-watchdog resume >/dev/null 2>&1 && sleep 4 && pnpm exec skitterspec spec-env sandbox status feat-run-stall-watchdog --json 2>/dev/null
  ```

  - Expect: json sessions.0.state = working

- [x] The sandbox is removed

  ```sh
  pnpm exec skitterspec spec-env sandbox down feat-run-stall-watchdog 2>/dev/null
  ```

  - Expect: prints down for feat-run-stall-watchdog

## Manual steps

- [ ] 1. When a real run next stops early, read its "Stopped early" card on your phone and press Resume
  - Where: the hub, on your phone
  - Why a person: only a person can judge how the card reads on a real screen, and Resume needs a paired device
  - Result: the card shows the reason and how long ago; after Resume it goes, the session reads `working`, and the run carries on
