---
github_issue_id: "#622"
---

# Phase 2 — Migrations while live: report and snapshot ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** a migration added while live goes live and is reported, and under
`refusedReach: "snapshot"` the database can still be snapshotted before it
runs. Proven by CLI tests.

## Tasks

- [x] Record `headAtTake` (the HEAD the take left the primary on) on the
      receipt in `live take`, and measure migrations changed since from it. An old receipt without the field reads as
      cannot tell: no line, never a false "changed".
- [x] Make `live status` and the review render's `live:` line print
      `migrations changed since take: <files>` when the hits now differ, counting
      uncommitted files in the primary checkout.
- [x] Add `spec-env live snapshot [spec]`: it runs `live.snapshot` into the held
      receipt when the receipt has none. It refuses when nothing is live or
      the reach is not `snapshot`, and is a no-op when a snapshot exists. Release,
      abort and integrate restore it as they do today.
- [x] Tests: the changed line appears after adding a migration file post-take;
      stays silent for an old receipt and for a non-migration edit;
      `live snapshot` stores, no-ops and refuses as above, and release restores
      it.
- [x] Run `pnpm build` and `pnpm test`, green.
