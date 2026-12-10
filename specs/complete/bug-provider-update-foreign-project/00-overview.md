# Bug: a provider's update installs over another provider's project

> **Type:** Bug
> **Name:** bug-provider-update-foreign-project
> **Author:** Reuben Greaves
> **Raised:** 2026-12-10
> **Area:** `packages/common/src/provider.js`, `packages/*/bin/skitterspec-<provider>.js`
> **Docs:** github, azure-boards, jira, linear

## Symptom

`skitterspec-azure-boards update`, run by mistake in this repo (configured for
GitHub), succeeded silently and installed the Azure Boards set over the GitHub
one. It rewrote `.claude/skills/spec-sync/SKILL.md` and
`.claude/rules/commit-trailers.md`, replaced their symlinks with copies, edited
`specs/.core/` docs and added `spec-azure-setup` and the `azure-boards.config.*`
files. The stray copies then failed `scripts/claude-links.test.js` on `main`.

Repro: in any project with `specs/.core/github.config.json`, run
`skitterspec-azure-boards update` (or `init`). Expected: refused, nothing
written. Actual: exit 0, the other provider's files installed.

## Root cause

The guard is one-way. `forwardInstallCommand`
(`packages/common/src/provider.js:125`) stops the **base** bin installing its
set over a provider project by handing the verb to that provider's bin. Each
provider bin (`packages/<provider>/bin/skitterspec-<provider>.js`, `main`)
went straight to `run(argv)` for an install verb and never asked which provider
the target project is configured for.

## Failing test (red)

`packages/common/test/provider-bin-foreign-project.test.js`: for every pair of
active providers, `skitterspec-<other> update` and `init` in a project set up by
`<owner>` must exit non-zero, name `skitterspec-<owner> <verb>`, and leave the
tree byte-identical. Stays-silent cases cover the project's own provider,
a project with no provider configured, and `--help`. Run with `pnpm build`, then
`node --test packages/common/test/provider-bin-foreign-project.test.js`. Red:
`AssertionError: azure-boards update must refuse a github project` (4 of 8
failed).

## Fix

- [x] Add `refuseForeignInstall` to `provider.js`: an install verb whose target
      project configures another provider is refused, naming the owner's bin
      and `skitterspec <verb>`; unconfigured, own, `--help` and `update --all`
      pass through
- [x] Call it first in all four provider bins (linear and jira too, though parked)
- [x] Failing test now passes (GREEN); `pnpm build` then `pnpm test`: 5825
      passed, 0 failed
- [x] Note the refusal on each provider docs page; pages re-stamped

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | update | `skitterspec-<provider> init/update/enable/uninstall` refuse in another provider's project |

## Changelog

- 2026-12-10 — Bug reproduced; failing test added (red).
- 2026-12-10 — Fixed: provider bins refuse install verbs in a foreign provider's project; test green.
- 2026-12-10 — Completed; fix done, tests green.
