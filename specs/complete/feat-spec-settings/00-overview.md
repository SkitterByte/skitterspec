---
github_identifier: "#395"
github_url: "https://github.com/SkitterByte/skitterspec/issues/395"
---

# /spec-settings — change skitterspec's settings from inside Claude Code

> **Type:** Feature
> **Name:** feat-spec-settings
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/395
> **Author:** Reuben Greaves
> **Raised:** 2026-12-01
> **Area:** packages/common/src/settings/ (new), packages/common/src/cli.js, packages/common/src/env/projectedit.js, packages/common/src/products.js, packages/common/assets/commands/spec-settings.md (new), packages/common/assets/commands/spec-commands.md (new), packages/common/assets/hooks/secret-guard.cjs (new), packages/common/src/init.js, packages/provider-kit/src/, packages/github/src/, packages/azure-boards/src/, packages/linear/src/, packages/jira/src/, docs/
> **Docs:** reference, index, github, azure-boards, linear, jira

## Summary

`/spec-settings` lists every skitterspec setting with its value, where the
value came from and a one-line help, and changes one with
`/spec-settings <name> <value>`. Nothing needs a trip to the console any more.
Secrets are never read, shown or set through it, and new code and a new hook
keep Claude away from them. `/spec-commands` is a read-only reference of every
slash command and CLI verb.

## Problem

Settings live in env.config.json, products.json, gating and provider configs,
and per-machine state. Changing most of them means opening a file or a
console, and you have to know the key exists in the first place. Some keys are
scattered behind one-off commands (`/spec-auto --always`, `/spec-ide --set`,
`spec-env code`). Provider configs sit next to credentials, so any settings
surface reachable by Claude must be built so a secret can never pass through
it, in either direction.

## Acceptance criteria

- Bare `/spec-settings` (or `help`) prints every setting, grouped, with its
  value, source, scope (team/you), class and one-line help. A footer warns that
  secrets are never set in Claude.
- `/spec-settings <name>` shows full help and allowed values, and
  `<name> <value>` sets it. `--unset` removes it, and an invalid value writes
  nothing.
- A team setting is edited in place in the tree you stand in, keeping comments
  and layout, and the output says to commit it.
- A secret's row shows only `set` / `not set` and where to set it. No command
  prints, accepts or stores a secret value.
- A token-shaped value is refused for any key and is not echoed. A key that
  looks like a secret but is not in the registry is refused too.
- Claude cannot read the credentials store or the configured env files through
  Read, Grep, Glob, Bash or Edit, and cannot switch that guard off.
- `products adopt` / `product add` / `product code` / `product default` work
  from `/spec-settings`.
- Provider and gating settings are listed and settable, with local validation
  only.
- `/spec-commands [filter]` lists every slash command and CLI verb with a
  description and how to run it. Credentials verbs are marked
  "run outside Claude".

## Decisions

1. **A curated registry, not generic get/set.** Each entry has a name, file,
   JSON path, scope (`team` committed / `you` per machine), class
   (`plain` / `guard` / `secret`), validator and help. A raw-path set was
   rejected because it lets a typo'd key be written and offers no help.
2. **`/spec-settings` is person-only** (`disable-model-invocation`), because it
   can lift guards aimed at Claude. The read-only listing
   (`skitterspec settings`, no value) is open, so Claude can answer "what's
   set?".
3. **Team writes go to the tree you stand in, and you commit them,** exactly as
   `spec-env code ABC` does today. The text is edited in place via
   `projectedit.js`. Committing onto base or via `/no-spec` was rejected as too
   heavy for a one-key change.
4. **Existing commands stay.** `/spec-auto`, `/spec-ide --set` and
   `spec-env code` share the registry's engine functions, and the hub lists
   them as settings. Nothing is retired.
5. **v1 covers:** Session & you (session.code, session.title, your run
   default, your IDE), Run & landing (auto.default, auto.then, mode,
   land.strategy, land.specDocs, baseBranch), Guards (baseIsLandingZone,
   projectBoundary, refuseTeardownIfDirty/Unpushed), Products, Gating and
   provider configs. Other env.config keys are listed read-only with a pointer
   to `specs/.core/env.config.md`.
6. **Help is the table.** Bare and `help` print the grouped table, and
   `<name>` prints the detail.
7. **Secrets: four layers of code, because one is not enough.**
   - **The secret class has no read or write path.** The settings module may
     not import `credentials.js`, and a test asserts that. A secret row asks
     the provider for `credentialPresent()`, which returns a boolean and never
     a value. It checks only that the env var is non-empty or a store entry
     exists.
   - **The unknown-key denylist.** Any key matching
     `token|key|secret|password|pat|credential|auth` that is not a registry
     entry of class `plain`/`guard` is refused. The registry names `auth.tokenEnv`
     (an env var **name**) explicitly as `plain`. Cannot-tell is refused.
   - **The token-shaped value sniff.** A value that looks like a credential is
     refused for every key, and the refusal never echoes the value. That covers
     known prefixes (`ghp_`, `gho_`, `github_pat_`, `lin_api_`, `xox`, `sk-`,
     Atlassian/Azure PAT shapes) and long high-entropy strings. It catches a
     token pasted into the `tokenEnv` field.
   - **The `secret-guard` hook.** A PreToolUse hook refuses Claude's Read,
     Grep, Glob, Edit, Write and Bash on the credentials store, on every
     `seedFiles` / `docker.envFile` path, and on `.env*`.
8. **The secret guard is never lifted.** It has no `/allow-…` command and no
   offer. `guards.secretFiles: false` in env.config.json turns it off, the
   registry does not offer that key, and the hook refuses an Edit/Write by
   Claude that changes it. The protected default set (the credentials store
   and `.env*`) applies even when the config cannot be read. Refusing a read is
   the harmless branch (`.claude/rules/negative-checks.md` rule 4).
9. **Warnings, three places.** They go under the help table, on every refusal
   by the denylist or sniff (naming the provider's
   `spec-sync credentials set`, to run in a separate terminal, **never with
   `!`**, because `!` output lands in the chat), and in `/spec-commands`.
10. **First product: `products adopt <key> <CODE>`.** It creates products.json
    with `specs/` as the first and default product and moves nothing. Removing
    and renaming a product are refused because they would orphan specs.
11. **Provider settings: local schema validation only.** After a change, it
    suggests the provider's `doctor`. Host checks on set were rejected as slow
    and token-bound.
12. **Providers contribute their own entries** through a provider-kit
    interface (`settingsEntries()`, `credentialPresent()`), so common never
    learns a provider's keys.
13. **`/spec-commands` is model-invocable and read-only,** like `/spec-ide`.
    It is generated from the skill and command frontmatter and the CLI's verb
    table, so it cannot drift from what is installed.

## Solution overview

- `skitterspec settings [help | <name> [<value> | --unset]] [--json]`. The
  `/spec-settings` command pre-runs it, like `/spec-auto`.
- Registry: `packages/common/src/settings/registry.js` (entries),
  `resolve.js` (value + source: default / env.config / products.json /
  per-machine / provider), `write.js` (validate → sniff → in-place edit),
  `secrets.js` (denylist + sniff, pure, no I/O).
- `secret-guard.cjs` is installed by `init`/`update` beside main-guard. It
  reads protected paths from env.config and adds the fixed defaults.
- `skitterspec commands [filter] [--json]` backs `/spec-commands`. It reads the
  installed skills, the commands, and the CLI verb tables of common and every
  installed provider.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| CLI command | add | `skitterspec settings`, `skitterspec commands`, `skitterspec products adopt/add/code/default` |
| Slash command | add | `/spec-settings` (person-only), `/spec-commands` (open) |
| Hook | add | `secret-guard.cjs` (PreToolUse; Read/Grep/Glob/Edit/Write/Bash) |
| Config key | add | `guards.secretFiles` (env.config.json; hand-edit only) |
| Provider interface | add | `settingsEntries()`, `credentialPresent()` in provider-kit |
| Skill/rule | update | spec-planning.md (command list), READMEs, docs pages |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Settings engine and secret checks | ✅ | [01-settings-engine.md](01-settings-engine.md) |
| 2 | Secret guard hook | ✅ | [02-secret-guard.md](02-secret-guard.md) |
| 3 | `/spec-settings` command and docs | ✅ | [03-command-and-docs.md](03-command-and-docs.md) |
| 4 | Products and gating settings | ✅ | [04-products-gating.md](04-products-gating.md) |
| 5 | Provider settings | ✅ | [05-provider-settings.md](05-provider-settings.md) |
| 6 | `/spec-commands` reference | ✅ | [06-spec-commands.md](06-spec-commands.md) |

## Open questions

- None

## Changelog

- 2026-12-01 — Spec created.
- 2026-12-01 — Phase 1: added `project.name` and `project.category` to the
  registry (the project's own name, which `skitterspec project` already
  sets). The `docs/reference.html` row for `skitterspec settings` landed now
  rather than in phase 3, because the docs-claims test requires every
  top-level command to be named on the site.
- 2026-12-01 — Phase 2 gains a task: the engine verb is reachable through
  Claude's Bash tool, so the person-only slash command alone does not stop
  Claude from setting a value. The hook refuses Claude's Bash writes through
  `skitterspec settings`; reads stay open.
- 2026-12-01 — Phase 2: the hook also refuses Claude's Bash when it prints
  secrets from the environment (`printenv`, bare `env`, `export -p`, a
  `$VAR` whose name carries a secret word) and any provider
  `spec-sync credentials` verb. The decision lives in the hook asset itself
  (it exports `judge()` for the tests), so an engine that cannot be found
  never opens the way to a secret. `guards.secretFiles` is a known config
  key now (default true). This repo's own `.claude/` installs the hook.
- 2026-12-01 — Phase 3: spec-planning.md also names the secret guard among
  the guards, with the rule that a secret is never set, read, printed or
  asked for. The env.config.md template documents `guards.secretFiles`.
- 2026-12-01 — Phase 4: product changes live under `skitterspec settings
  product <adopt|add|code|default>` (in `settings/products.js`), not as new
  `skitterspec products` verbs, so there is one way in. The folder flag is
  `--specs-dir`, because `--dir` already names the project. Setting either
  gating key creates `gating.config.json`, which turns gating on.
- 2026-12-01 — Phase 5: `credentialPresent` wraps each provider's own
  resolver with a stubbed `keyCommand` runner, so a password manager is
  never run and the resolved value never leaves the function. Azure Boards
  settings are named `azure.*`, not `azure-boards.azure.*`. Re-vendoring is
  `pnpm build`'s, as for every kit module. Each provider page gained a
  paragraph on changing its config from `/spec-settings`.
- 2026-12-01 — Phase 6: the provider's verbs come from its installed bin's
  `spec-sync --help`, run as a child process, since not every provider
  exports its usage text. `/spec-commands` joins `/spec-ide` as a command
  Claude may run (spec-planning.md and the invocability test both say so).
- 2026-12-01 — Completed; all phases done, tests green.
