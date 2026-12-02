---
github_identifier: "#419"
github_url: "https://github.com/SkitterByte/skitterspec/issues/419"
---

# Bug: a background task's notification becomes a session's title

> **Type:** Bug
> **Name:** bug-title-label-task-notification (the spec folder name — the handle you paste into `/spec-start`)
> **Author:** Reuben Greaves
> **Raised:** 2026-12-02
> **Tracker:** https://github.com/SkitterByte/skitterspec/issues/419
> **Area:** `packages/common/src/env/title.js` (`sessionTitle`)
> **Docs:** none: the reference row calls the label the session's first prompt, and a notification was never one

## Symptom

A session outside a spec can be titled
`SKS · <task-notification> <task-id>bdfk28xb8<…`. Found while measuring
`bug-title-stale-after-spec`: Claude Code hands a finished background task's
notification to the `UserPromptSubmit` hook as a prompt.

It happens whenever that notification is the prompt a label is cut from:

- the first prompt outside a spec after `/spec-complete` or `/spec-cancel`,
  which is likely, since a completion leaves background work finishing;
- the first prompt after a `/clear`;
- a session's first prompt.

Once recorded, the label stays for the life of the session.

## Root cause

`sessionTitle` cuts the label from whatever prompt it is handed
(`packages/common/src/env/title.js:467`, `labelOf(prompt)`), and nothing tells
a prompt the harness wrote from one the user typed.

## Failing test (red)

In `packages/common/test/env-title.test.js`:

- `a task notification is never a label: after a finish, after a /clear, and
  as a first prompt`
- `a label a notification already left behind is dropped on the next prompt`

```
node --test --test-name-pattern="notification" packages/common/test/env-title.test.js
```

```
✖ a task notification is never a label: after a finish, after a /clear, and as a first prompt
  + '<task-notification> <task-id>bdfk28xb8<… · p'
  - null
```

## Fix

- [x] `isNotice(prompt)`: a prompt that starts with `<task-notification>` is
      the harness's. `sessionTitle` cuts no label from one, so the title is
      left as it is and the next typed prompt gives the label
- [x] A label a notification already left on the record is dropped the same
      way, so sessions titled wrongly today heal on their next prompt
- [x] Stays-silent test: a typed prompt that mentions the tag is still a
      label, and a notification in a spec still retitles to the spec
- [x] Failing tests now pass (GREEN); `pnpm build` and `pnpm test` green

## Impact

_No external surface changes — internal refactor only._

## Changelog

- 2026-12-02 — Bug reproduced; failing tests added (red).
- 2026-12-02 — Fixed: a task notification is never a label, and a recorded
  one is dropped; tests green.
- 2026-12-02 — Completed; fix done, tests green.
