---
github_identifier: "#360"
github_url: "https://github.com/SkitterByte/skitterspec/issues/360"
---

# A specs folder per product

> **Type:** Feature
> **Name:** feat-product-specs-dirs
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/360
> **Author:** Reuben Greaves
> **Raised:** 2026-11-30
> **Area:** packages/common/src/{products.js (new),env/{resolve,classify,epic,epicread,specbranches,specstate,nextaction,review,resume,serve,project,projectguard,config}.js,cli.js,gating.js,tada/*,idea.js,ideacmd.js,init.js}, packages/provider-kit/src/{specs,list-rows}.js, packages/sync-core/src/{normalize,retarget,summary}.js, packages/{azure-boards,github,jira,linear}/src/{config,cli-sync,api}.js, packages/{github,jira,linear}/assets/core/*, packages/common/assets/{skills/*,rules/spec-format.md,rules/spec-planning.md,core/*}, docs/{reference,azure-boards}.html, MIGRATION.md, scripts/build-dist.js output
> **Docs:** reference, azure-boards, github, linear, jira

## Summary

A repo that holds several products can give each product its own specs
folder (backlog, in progress, complete, cancelled), and every lifecycle
skill and command works across all of them. A repo that declares no
products behaves exactly as before.

## Problem

`ereqs` is becoming a monorepo of products (eReqs at the root, Tendering in
`services/tendering`, more to follow), each with its own releases, tags and
Boards area. skitterspec knows one specs root per repo, `specs/<bucket>/<name>`,
assumed in about 120 places in the engine and 94 skill and asset files. The only
product concept is the Azure provider's `azure.products`, which changes where a
work item is filed but not where the spec lives. So every product shares one
backlog, names carry their product (`chore-tendering-…`) to stay unambiguous,
and a product can't later leave for its own repo with its specs. Handoff:
`ereqs` `specs/backlog/epic-tendering-service/handoff-skitterspec-product-specs.md`.

## Acceptance criteria

- A repo with no `specs/.core/products.json` behaves exactly as today.
  Nothing needs migrating.
- With products declared, `/spec` asks which product. It writes
  `<specsDir>/backlog/<name>/` and stamps `> **Product:** <key>`.
- With products declared, `/spec-start`, `/spec-next`, `/spec-complete`,
  `/spec-cancel` and `/spec-resume` find, move and finish a spec under its
  product's folder, and so do `spec-env up|review|stage|integrate`,
  `gating check`, `spec-sync plan|apply|linked` and `epic status`.
- A bare spec name resolves from any product. A name that two products both
  hold fails and names both.
- `/spec` and `spec move` refuse a name that another product already uses.
- `epic status` reports an epic whose members sit in two product folders.
- `skitterspec status`, `/spec-tada`, `/spec-todo` and `idea list` group by
  product, using its three-letter code, when there is more than one product.
- `spec-sync` files an Azure work item in the product's `areaPath`, as today.
  The product now comes from the spec's folder.
- With `<provider>.products` set, a GitHub issue gets its product's label (and
  board field), a Linear issue its product's project, and a Jira issue its
  product's component. Each tracker re-files the ticket on the next push after
  the spec moves product.
- `skitterspec spec move <name> --product <key>` moves a spec and rewrites its
  `Product:` header.
- `branch.pattern` accepts `{product}`, which expands to the lower-cased code.
- A product whose `specsDir` doesn't exist yet reads as empty and is created
  on first write. It never raises an error.
- `skitterspec update` and each provider's `update` resync the changed skills.

## Decisions

1. **Products live in a new `specs/.core/products.json`**, not
   `env.config.json`, whose presence switches isolation on. Products must not
   force isolation.
2. **The shape is `{ "products": { "<key>": { "specsDir", "code" } }, "defaultProduct" }`.**
   `specsDir` is repo-relative and must stay inside the repo. `code` is required,
   three letters, unique and case-insensitive, and serves for display and
   branches. `defaultProduct` is required once there are two or more products.
   A malformed file refuses with its reason and is never half-applied.
3. **`.core/` stays at the repo root**, along with one tracker connection, one
   env, one gating config and one base-snapshot store. Only the buckets and
   `ideas.md` are per product.
4. **A spec's product comes from its folder.** The `Product:` header is a
   cross-check: a mismatch is reported (by `status` and `spec-sync plan`) and
   never silently fixed. A spec with no header takes the folder's product, so
   the 589 existing eReqs specs need no edit.
5. **Spec names are unique across the whole repo.** Branches, worktree paths,
   registry entries, base snapshots and `Waits on:` stay keyed by bare name.
   Resolution still fails with both candidates named if two products hold the
   same name (a safeguard). Rejected: per-product uniqueness, which would put a
   product qualifier on every name-keyed store.
6. **One resolver, `products.js`**, gives the roots (`[{ key, code, dir }]`,
   or the single implicit `specs` root) and one spec-path matcher. It replaces
   every hard-coded `path.join(…, 'specs', bucket, …)` and `/^specs\//` regex.
   Without the file, it returns exactly today's single root.
7. **An absent `specsDir` is cannot-tell, not an error** (`negative-checks.md`
   rule 4). Reads see no specs, and the first write creates the folder.
8. **The provider keeps its own per-product keys**
   (`azure.products.<key>.areaPath`) under the base key. A provider key that
   `products.json` doesn't declare is a warning from `spec-sync products`.
   Existing configs keep working.
9. **`{product}` in `branch.pattern` is opt-in**, and expands to the
   lower-cased code (`feat/tnd/skeleton`). Under the default pattern, branch
   names don't change.
10. **`ideas.md` is per product**, at `<specsDir>/ideas.md`. `idea add
    --product <key>` picks the file (the default product when omitted).
    `idea list` reads every file and groups by product. Tracker-held ideas
    are unchanged.
11. **`skitterspec spec move <name> --product <key>`** runs `git mv` on the
    folder into the same bucket under the target's `specsDir`, then rewrites
    `Product:`. It commits nothing, because `/commit` does that. It works in
    the tree that holds the spec: the base checkout for a backlog spec, or
    the spec's own worktree once it is in flight. It refuses a name clash or
    an unknown key.
12. **Every tracker places by product through sync-core's existing
    `remote.placement` hook**, which only Azure implements today: GitHub uses
    a label (plus an optional board field), Linear a project, and Jira a
    component. A change in placement re-files the ticket on push. With no
    `<provider>.products`, nothing is placed, as today. Rejected: a new
    placement mechanism, because the hook and the snapshot `placement` record
    already detect a move.
13. **One phased feature, not an epic.** The phases are ordered and share the
    resolver and core files, so they can't run in parallel.

## Solution overview

```json
// specs/.core/products.json
{
  "products": {
    "ereqs":     { "specsDir": "specs",                    "code": "ERQ" },
    "tendering": { "specsDir": "services/tendering/specs", "code": "TND" }
  },
  "defaultProduct": "ereqs"
}
```

`products.js` loads and validates the file. It exposes `specRoots(repo)`,
`specDir(repo, product, bucket, name)`, `matchSpecPath(relPath)`, which returns
`{ product, bucket, name, rest }` for any root, and `productOf(specPath)`. Every
engine site that builds or parses a spec path goes through it, and the
composed distributions (`skitterspec`, `skitterspec-*`) pick that up from
`pnpm build`. Lists and lookups walk every root. Writes go to the chosen root.
Skills stop spelling `specs/<bucket>` and use the paths the engine prints.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Config key | add | `specs/.core/products.json` (`products.<key>.{specsDir,code}`, `defaultProduct`) |
| Config key | update | `branch.pattern` (+`{product}` token) |
| CLI command | add | `skitterspec products [--json]`, `skitterspec spec move <name> --product <key>` |
| CLI command | update | `spec-env up/review/stage/integrate/resolve`, `epic status`, `gating check`, `status`, `tada`/`todo`, `idea add/list/drop` (`--product`), `init` |
| CLI command | update | `spec-sync plan/apply/linked/products` (all providers; Azure area from the folder's product) |
| Config key | add | `github.products.<key>.{label,option}`, `github.productField`, `linear.products.<key>.projectId`, `jira.products.<key>.component` |
| Skill/rule | update | `/spec` (asks the product, stamps `Product:`), start/complete/cancel/resume/tada/todo/idea/init, `spec-format.md`, `spec-planning.md` |
| Business rule | add | Spec names unique across products, and the product comes from the folder |

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | Products config and the one resolver | ✅ | [01-products-resolver.md](01-products-resolver.md) |
| 2 | Engine lifecycle commands across roots | ✅ | [02-engine-commands.md](02-engine-commands.md) |
| 3 | Providers and sync | ✅ | [03-providers-sync.md](03-providers-sync.md) |
| 4 | Per-product placement in GitHub, Linear and Jira | ✅ | [04-tracker-placement.md](04-tracker-placement.md) |
| 5 | Skills, init and per-product ideas | ✅ | [05-skills-init-ideas.md](05-skills-init-ideas.md) |
| 6 | `spec move`, docs and migration note | ✅ | [06-move-docs.md](06-move-docs.md) |

## Open questions

- None

## Changelog

- 2026-11-30 — Spec created from the ereqs handoff. Decisions made in the
  grill: products in `products.json`, names unique repo-wide, a three-letter
  `code` per product, `spec move`, the `{product}` token and per-product
  `ideas.md` all in scope.
- 2026-11-30 — Added phase 4: per-product placement in GitHub, Linear and Jira
  through the existing `remote.placement` hook, re-filed on move. The old
  phases 4 and 5 are now 5 and 6.
- 2026-11-30 — Phase 1: `skitterspec products` got its `docs/reference.html`
  row here rather than in phase 6, because `docs-claims.test.js` requires
  every top-level command on the site. The page is not stamped until phase
  6 re-reads it in full. A malformed `products.json` makes `allSpecs` skip
  that checkout, so a listing over every checkout still works.
- 2026-11-30 — Phase 2: the name-clash refusal is `spec-env up <name>
  --docs --product <key>`. The engine can't otherwise tell a new name from
  an existing spec in another product, because resolution finds the
  existing one. The authoring plan also prints `write to:
  <specsDir>/backlog/<name>/`, so `/spec` (phase 5) writes where the
  engine says. Configs carry their roots lazily (`attachProject` →
  `config.specRoots`), so pure modules need no directory. Readers of a git
  ref use that ref's `products.json`; a malformed one is cannot-tell.
- 2026-11-30 — Phase 3: Azure files by the folder's product only when both
  `products.json` and `azure.products` are set. Otherwise the header
  decides as before, so base products alone never refuse a push. sync-core
  stays independent of `common`: a small read-only `specroots.js` finds a
  linked epic or incident in another product's folder and writes the
  summary's `Spec` path. Not in the plan: every provider's `spec-sync ref`
  now reads the branch through `branch.pattern` (`specFromBranch`), because
  the hand-split `<type>/<slug>` would misread a `{product}` branch.
- 2026-11-30 — Phase 4: Linear places by project and Jira by component.
  Their optional per-product `label` was dropped, because a second marker
  to swap on a move adds little next to the project or component itself.
  GitHub keeps label + board option. `spec-sync products` is new for
  GitHub, Linear and Jira (only Azure had it). Its docs rows went into
  `docs/{github,linear,jira}.html` now, because `docs-claims.test.js`
  requires every dispatched verb on the site. The pages stay unstamped
  until phase 6. Jira's issue read now carries `components`, so a move
  never overwrites components it didn't read.
- 2026-11-30 — Phase 5: skills don't spell out each product's path.
  `spec-env resolve` prints `specs dir:` (and `--json` carries
  `specsDir`/`product`) for a product spec. The bucket moves in
  start/complete/cancel use `<specsDir>`, and `spec-format.md` says that
  any `specs/<bucket>/` a skill names means the spec's own folder. `/spec`
  (Phase A item 12, then `up --product`) and bug/hotfix/incident ask for
  the product. tada, todo, resume and epic-next needed no text change,
  because they read engine output. `idea` keeps `<specsDir>/ideas.md` per
  product; a single product on `specs/` stays the one file.
- 2026-11-30 — Phase 6: `spec move` moves an untracked folder (written,
  not yet committed) on disk and says so, because `git mv` refuses it.
  `docs/review.html` was re-read and stamped too: phase 2 changed what
  `review.js` folds away, but the page makes no claim about spec paths.
  The Linear distribution's tracked `MIGRATION.md` copy was synced, because
  a test pins it to the root.
- 2026-11-30 — Completed; all phases done, tests green. Before
  completing, `docs/index.html` and the common README gained a
  several-products passage, and every docs page was restamped
  (`stale` and `impact` both clean).
