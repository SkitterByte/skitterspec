---
github_issue_id: "#612"
---

# Phase 2 — Links carry it, a verdict ends it ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** the links a session prints already carry the code, and the grant
ends with the review it was minted for.

## Tasks

- [x] Add `review.pairByLink` to the config (default `true`) and to
      `env.config.md`
- [x] `spec-env review <spec>`, text and `--json`: the `network` and `remote`
      links, and their `also:` lines, carry `?pair=<code>`. `local` does not.
      Nothing is minted when nothing is served off the machine, or when the
      key is `false`
- [x] `review wait`'s re-show prints the same links
- [x] Keep the code out of the page's payload
- [x] A committing verdict that is honoured revokes the spec's grant
- [x] Reword the not-paired refusal: it names opening the link the session
      sent as the first way in, and `skitterspec host pair` as the other
- [x] Update `docs/review.html`, `docs/reference.html` and `docs/hub.html`,
      then stamp them
- [x] Add `review-grant-links.test.js`, with stays-silent tests: a loopback
      server mints nothing, and `pairByLink: false` prints plain links. Run
      `pnpm build && pnpm test`, green

## Self-checks

- [x] This spec's own render prints a code on a network link

  ```sh
  node packages/common/bin/skitterspec.js spec-env review feat-review-link-pairs --branch --json | grep -o 'pair=' | head -1
  ```

  - Expect: prints pair=
