---
github_issue_id: "#524"
---

# Phase 4 — Drive from the hub: pairing, verbs, finishing ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a paired phone starts, continues, resumes, specs an idea and
finishes specs from the hub; the read link alone can do none of it.

## Tasks

- [x] `skitterspec host pair|revoke|pairs`: a one-time link per device that
      sets an HttpOnly device cookie; only hashes are stored (rotate is
      revoke then pair)
- [x] Hub drive routes (POST, drive token) forwarded to the project's host;
      the read token gets 403
- [x] Hub sessions: each spec's row shows its hosted session (id, state,
      what it waits on) with Stop while it is busy
- [x] Verbs on spec rows; queued starts shown. "Spec it" on idea rows is
      not built: the hub lists no ideas yet. `idea:<id>` with `spec` works
      through the drive route and `host run`
- [x] Discoveries: hosted sessions capture ideas with `/spec-idea` and carry
      on (fixed instruction in the host's prompt)
- [x] Complete / Push branch / Open PR on the page drive `/spec-complete` or
      `/spec-pr` in a hosted session; every push is a page question first
- [x] Tests: `hub-drive.test.js` (403 without a drive token, revoked token,
      fixed verbs only, unknown spec), `host-pair.test.js`; `pnpm test` green

## Manual steps

- [x] From your phone, with no terminal open, drive a spec from the hub
  - Where: the hub on the tailnet address, before and after pairing with
    the link `skitterspec host pair` prints
  - Result: unpaired, the row only says how to pair; paired, Resume starts
    a hosted session the row shows working, then ended
  - Done 2026-12-10 on a preview hub: unpaired, the row said how to pair;
    paired through the one-time link, Resume on `chore-host-toy` started
    this project's host on first use and session `d2c90156`, which ended
    24 s later with nothing owed
