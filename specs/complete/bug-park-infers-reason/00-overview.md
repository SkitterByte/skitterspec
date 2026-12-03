---
github_identifier: "#421"
github_url: "https://github.com/SkitterByte/skitterspec/issues/421"
---

# Bug: `/spec-park` asks for a reason the session already has

> **Type:** Bug
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/421
> **Name:** bug-park-infers-reason
> **Author:** Reuben Greaves
> **Raised:** 2026-12-03
> **Area:** `packages/common/assets/skills/spec-park/SKILL.md`
> **Docs:** reference

## Symptom

Reported by the author: "spec-park demands a reason, I just tried it after
being told that I had to wait for xyz to do the next parts (i.e. release to
test/demo, another team)".

1. A session says the next phase waits on something outside the repo.
2. The reader types a bare `/spec-park`.
3. The skill asks for a reason and writes nothing, although the reason was
   stated one message earlier.

Expected: the skill uses the reason it can already see, and asks only when
there is none to find.

## Root cause

`packages/common/assets/skills/spec-park/SKILL.md`, §1: "**A reason is
required.** A bare `/spec-park` asks for one and writes nothing." The rule
guards against a `Blocked on:` line with no reason, but it was written as
"the reader must type one", so a reason the session or the spec already holds
was never looked for.

## Failing test (red)

`packages/common/test/assets-spec-resume.test.js`, run with
`node --test packages/common/test/assets-spec-resume.test.js`:

```
✖ /spec-park infers the reason from the session or the spec before it asks
✖ stays silent: /spec-park invents no reason and infers no date
```

## Fix

- [x] §1 keeps "a line is never written without a reason" and adds: bare,
  infer it from the session, then from the spec (the next unfinished phase's
  open manual steps, or a wait its tasks or Notes name); ask only when
  neither names one; never invent one.
- [x] An inferred reason is declared in the report's `Notes` with its source.
  The `(until …)` date is still never inferred.
- [x] `docs/reference.html`: the reason is optional in the signature, and the
  row says where a bare park takes it from.
- [x] Failing tests pass; `pnpm build` and `pnpm test` green.

## Impact

| Surface | Change | Detail |
|---------|--------|--------|
| Skill/rule | update | `/spec-park ["<reason>"]`: reason optional, inferred before asked |

## Changelog

- 2026-12-03 — Bug reproduced; failing tests added (red).
- 2026-12-03 — Decision: an inferred reason is written without a confirming
  question. The line is one commit on the spec's branch, the report quotes it
  and names its source, and re-parking replaces it. A confirmation would be
  the question this fix removes.
- 2026-12-03 — Fixed: bare park infers the reason; tests green.
- 2026-12-03 — Completed; fix done, tests green.
