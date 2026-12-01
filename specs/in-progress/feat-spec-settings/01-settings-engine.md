---
github_issue_id: "#396"
---

# Phase 1 — Settings engine and secret checks ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** `skitterspec settings` lists, shows, sets and unsets the core
settings (Session & you, Run & landing, Guards), and `secrets.js` refuses
anything secret-shaped. Proven by unit and CLI tests.

## Tasks

- [x] `settings/registry.js`: entries for session.code, session.title, your
      run default (auto.json), your IDE, auto.default, auto.then, mode,
      land.strategy, land.specDocs, baseBranch, guards.baseIsLandingZone,
      guards.projectBoundary, guards.refuseTeardownIfDirty/Unpushed. Each
      entry has name, group, file, path, scope, class, validator, help and
      detail.
- [x] `settings/secrets.js` (pure): `isSecretKey(path)` (denylist minus
      registry `plain` entries) and `looksLikeSecret(value)` (known prefixes +
      length/entropy). Never return or format the value.
- [x] `settings/resolve.js`: value + source for each entry, reusing
      `readUserDefault`, the IDE resolver and `code.js` rather than
      re-reading. Unregistered env.config keys are listed read-only.
- [x] `settings/write.js`: validate → `looksLikeSecret` → in-place edit via
      `projectedit.setProjectKeys` (team) or the per-machine writer (you).
      Refusals name the key, never the value.
- [x] Route existing `spec-env code`, `run mode --always` and `ide --set`
      writes through the same functions (behaviour unchanged).
- [x] `cli.js`: `skitterspec settings [help|<name> [<value>|--unset]]
      [--json]`. Bare and `help` print the grouped table with the secrets
      footer. Team writes end with "commit it to keep it".
- [x] Tests: the registry is well-formed; each validator; the sniff catches
      each prefix and a high-entropy string, and stays silent on normal values
      (`../{repo}-wt`, `{type}/{slug}`, `GITHUB_TOKEN` as an env-var name); a
      refusal output never contains the input value; in-place edits keep
      comments; the listing works with no env.config. Run `pnpm test`, green.

## Notes

Built as `settings/{registry,secrets,resolve,write,command}.js`, with
`setJsonPath` added to `env/projectedit.js`. The existing commands are left
as they were: settings writes through the functions they already use
(`setSessionCode`, `writeUserDefault`, `writeLocal`), so the two cannot
disagree.

`auth.tokenEnv`-style keys hold an env var **name** and are `plain`. The sniff
still runs on their value, which is the point: it catches a pasted token.
