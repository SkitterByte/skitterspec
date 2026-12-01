---
github_issue_id: "#393"
---

# Phase 2 — `/spec-auto` command and the loop re-reading the mode ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a person can type `/spec-auto`, and an autonomous run checks the
mode before each phase and again before each auto-commit. Proven by asset
tests against the built distributions.

## Tasks

- [x] Add `packages/common/assets/commands/spec-auto.md`, modelled on
      `spec-skip.md`, with `disable-model-invocation: true`, `allowed-tools`
      limited to `spec-env run mode:*`, the argument hint
      `[on|off] [<spec>] [--then pause|push|pr] [--always]`, and a body that
      relays the output verbatim and says why only a person can run it.
- [x] `spec-next/autonomous.md`: before each phase, and again just before the
      §5 auto-commit, run `run status --json`. If `mode: "supervised"`, stop
      the loop and finish this phase as `SKILL.md` §5 and §6 describe: a
      normal page, the gate armed, a wait. Fix the "`--supervised` ends
      autonomy" line so it names `/spec-auto off`.
- [x] `spec-next/SKILL.md` "Or let it run": name `/spec-auto` as the way to
      switch mid-spec, and add `user` to the precedence it quotes.
- [x] Mention `/spec-auto` in the `spec-planning.md` "Skills vs commands" list
      of person-only commands and in its Autonomous runs paragraph.
- [x] `docs/reference.html`: add the command row and the `run mode` engine
      row, then run `node scripts/docs-freshness.js verify reference`.
- [x] `pnpm build`. Extend `assets-autonomous-run.test.js`: the command ships
      in all three distributions with `disable-model-invocation: true`, and
      `autonomous.md` carries both re-reads. Run `pnpm test`; green before
      done.
