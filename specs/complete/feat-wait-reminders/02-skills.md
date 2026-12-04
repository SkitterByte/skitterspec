---
github_issue_id: "#431"
---

# Phase 2 — Park, resume and the grill write and read it ✅

> **Status:** Done

> Spec: [00-overview.md](00-overview.md)

**Goal:** the skills write the new line through the engine and show the proof
on the way back; proven by the asset tests over the built distributions.

## Tasks

- [x] `/spec-park`: accept `--kind release|deploy|manual`, `--after Nd`,
      `--check Nd|D` and `--proof "<text>"`; write dates through
      `spec-env wait`, never by hand
- [x] `/spec-park` bare: infer the kind only when the reason names a release
      or a deploy in so many words; otherwise write none
- [x] `/spec-resume`: show `Proven by:` before clearing, ask what was seen, and
      record the answer as a dated Changelog line
- [x] `/spec-resume`: on "it happened" for an `(after Nd)` wait, run
      `spec-env wait happened` and stay parked; on "not yet", ask when to
      check again and run `spec-env wait check`
- [x] `/spec` grill item 10: for each wait ask its kind, what proves it
      passed, and whether it needs an offset or a check-in date; update the
      phase-file template
- [x] `/spec-next` and `autonomous.md`: quote the kind and `Proven by:` in the
      stop's `Why` and push notification
- [x] `spec-format.md`: document the kind prefix, the three bracket forms and
      `Proven by:`
- [x] Extend `assets-spec-resume.test.js` and the park and grill asset tests;
      run `pnpm build` then `pnpm test` — green before the phase is done
