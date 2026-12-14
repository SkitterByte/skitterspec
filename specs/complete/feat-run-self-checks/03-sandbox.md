---
github_issue_id: "#606"
---

# Phase 3 — A sandbox host for live drills ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a self-check can start, kill and restart a host and its sessions
without touching the operator's own.

## Tasks

- [x] Add `env/sandbox.js`: `up` starts `host/server.js` from the worktree
      with a state dir and hub dir under `.spec-env/sandbox/<spec>/` and a free
      port, and records every pid it starts
- [x] Add `sandbox status <spec> --json` (host pid, port, sessions, needs)
      and `sandbox run <spec> <target> <verb>`
- [x] Add `sandbox kill <spec> <session|host>`: signals only a recorded pid that is
      still the process it recorded (pid and start time both match)
- [x] Add `sandbox down`, and call it from teardown
- [x] Add a line to `spec-format.md`: a script never uses `pkill` or
      `killall`; `manual --lint` and `selfcheck` flag one
- [x] Update `docs/reference.html`, then stamp it
- [x] Add `sandbox.test.js`: never signals a pid it did not record, never
      signals a recorded pid whose start time changed, and `down` with nothing
      up says so and exits 0. Run `pnpm build && pnpm test`, green

## Self-checks

- [x] A sandbox host comes up and goes down

  ```sh
  node packages/common/bin/skitterspec.js spec-env sandbox up feat-run-self-checks && node packages/common/bin/skitterspec.js spec-env sandbox status feat-run-self-checks --json && node packages/common/bin/skitterspec.js spec-env sandbox down feat-run-self-checks
  ```

  - Expect: prints sandbox: down

- [x] The operator's own host is still running afterwards

  ```sh
  node packages/common/bin/skitterspec.js host status
  ```

  - Expect: prints skitterspec host: running

## Notes

A pid that cannot be confirmed as the sandbox's own is left alone and
reported (`.claude/rules/negative-checks.md`, rule 4).
