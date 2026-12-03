---
github_issue_id: "#442"
---

# Phase 1 — Read local reviewers ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** reviewers in `.spec-env/env.config.local.json` run beside the committed ones, proven by `env-config-local.test.js` and a CLI test.

## Tasks

- [x] Read `.spec-env/env.config.local.json` in `loadEnvConfig` and append its normalised `review.reviewers`; report other keys and unreadable files on stderr and ignore them
- [x] Fold the local file's malformed entries into `badReviewers`, naming the file
- [x] Tests: appended after committed; no file is unchanged (stays silent); unreadable file and stray keys reported and ignored; bad entry dropped; a `disposition --reviewers` run from a worktree picks it up
- [x] Document the file in `env.config.md` and `docs/review.html`; stamp the page (`node scripts/docs-freshness.js verify review`)
- [x] Run `pnpm build` and `pnpm test` — green before the phase is done
