---
github_issue_id: "#513"
---

# Phase 2 — Questions and permissions reach the hub ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a hosted session's question and permission prompts appear on the
spec's page through `spec-env ask`, and the answer pressed there, including
from a phone, comes back into the session.

## Tasks

- [x] Wire the SDK's question callback (AskUserQuestion) in `run.js` to post
      through `skitterspec spec-env ask <spec> --file` and block on the claim
- [x] Wire the permission callback the same way: allow / deny as the options,
      the tool and its input as the detail
- [x] Decide and record what a session does while nobody answers: wait with
      no limit, as the review wait does, or time out. **Decided: no limit.**
      The wait runs in `run.js`'s own process, not as a session background
      task, so the 2-hour cap doesn't apply
- [x] Add a question task to a toy spec so a phase run raises one. That toy
      is a second one, `chore-spike-ask`, because `chore-spike-toy`'s gate
      holds a verdict only a person can give
- [x] Unit-test the mapping from SDK question to ask JSON and from claimed
      answer to SDK response; `pnpm test` green

## Manual steps

- [x] Answer a question and a permission prompt from your phone
  - Where: the toy spec's page through the hub, on the tailnet address

  ```sh
  node scripts/spikes/hub-host/run.js chore-spike-ask start
  ```

  - Result: both answers reach the session; paste the log lines that show it
  - Done 2026-12-10: 15 permission prompts and the greeting question were
    answered from the phone; `q8 claimed … hey (Recommended) via page`
