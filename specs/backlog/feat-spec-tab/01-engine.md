---
github_issue_id: "#406"
---

# Phase 1 — Engine: `/spec-tab` in the prompt, and `No spec` on a hand-back ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `spec-env title` answers a `/spec-tab` prompt with the name or the
handed-back title, and a hand-back outside a spec reads `No spec`, proven by
engine tests.

## Tasks

- [ ] `title.js`: add `tabOf(prompt)`, matching only a prompt that starts with
      `/spec-tab` (as `finishOf` does); `name` is null for bare or `.`
- [ ] `sessionTitle`: a null-name `/spec-tab` is a hand-back, as
      `current === '.'` is; a hand-back outside a spec sets the label to
      `No spec` instead of `labelOf(prompt)`
- [ ] `sessionTitle`: a named `/spec-tab` returns the name (whitespace
      collapsed) and records `handsOff` + `handsOffSpec`, not adding the name
      to `titles`; nothing is returned when the session already carries it
- [ ] Update the two `/rename .` tests in `env-title.test.js` for `No spec`
- [ ] Tests: a name is set on its prompt and held across a phase change, and
      lifted by a move to another spec; bare `/spec-tab` gives `No spec`
      outside a spec and the spec title inside one, also from a session that
      was never hands-off; `No spec` sticks on later prompts; a prompt that
      only mentions `/spec-tab` mid-sentence changes nothing; a `/clear` and a
      finish still take a prompt label; `session.title: false` stays silent
- [ ] Run `pnpm build` and `pnpm test` — green before the phase is done
