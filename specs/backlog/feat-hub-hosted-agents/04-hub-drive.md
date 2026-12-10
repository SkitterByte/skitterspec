---
github_issue_id: "#524"
---

# Phase 4 — Drive from the hub: pairing, verbs, finishing ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a paired phone starts, continues, resumes, specs an idea and
finishes specs from the hub; the read link alone can do none of it.

## Tasks

- [ ] `skitterspec host pair|revoke|rotate`: per-device drive tokens, stored
      hashed, shown once at the machine
- [ ] Hub drive routes (POST, drive token) forwarded to the project's host;
      the read token gets 403
- [ ] Hub sessions list per project: spec, verb, session id, state, Stop
- [ ] Verbs on spec rows; "Spec it" on idea rows; queued starts shown
- [ ] Discoveries: hosted sessions capture ideas with `/spec-idea` and carry
      on (fixed instruction in the host's prompt)
- [ ] Complete / Push branch / Open PR on the page drive `/spec-complete` or
      `/spec-pr` in a hosted session; every push is a page question first
- [ ] Tests: `hub-drive.test.js` (403 without a drive token, revoked token,
      fixed verbs only, unknown spec), `host-pair.test.js`; `pnpm test` green

## Manual steps

- [ ] From your phone, with no terminal open, take a toy spec from idea to
      complete
  - Where: the hub on the tailnet address, paired first with `skitterspec
    host pair` at the machine
  - Result: grilled on the page, built, reviewed and completed; the push was
    asked before it ran; the read link alone could not start anything
