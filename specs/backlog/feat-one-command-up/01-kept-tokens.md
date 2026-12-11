---
github_issue_id: "#576"
---

# Phase 1 — Review server keeps its link; engines named ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** a review server restarted for any reason (an explicit restart, an engine upgrade) answers on the same link, and every status line names the engine it runs. Proven by in-process tests.

## Tasks

- [ ] Store the review server's token in `.spec-env/review-serve.json` and reuse it on every start, including the engine-upgrade restart in `ensureReviewServer`. A file that will not parse is cannot-tell: refuse to start rather than mint over it.
- [ ] `spec-env review serve --rotate`: mint a new token on purpose, and say the old links stop opening.
- [ ] An engine line for a running process: version and path from its pidfile/settings, `gone` when that path no longer exists, `differs` when it is not the engine running the command. Used by `hub status` and `spec-env review serve` status.
- [ ] Retire the "never restart the review server" guidance in the rules and skills that carry it (`review-wait.md`, `spec-start`), keeping the reason it existed in the rationale.
- [ ] Tests: a restart keeps the token and the old URL opens; `--rotate` changes it; a corrupt settings file refuses; a deleted engine path reads `gone`. `pnpm build` and `pnpm test` green.
