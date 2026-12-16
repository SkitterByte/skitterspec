---
github_issue_id: "#622"
---

# Phase 2 — Migrations while live: report and snapshot ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** a migration added while live goes live and is reported, and under
`refusedReach: "snapshot"` the database can still be snapshotted before it
runs. Proven by CLI tests.

## Tasks

- [ ] Record `migrationsAtTake` (the branch's `live.migrations` hits at take) on
      the receipt in `live take`. An old receipt without the field reads as
      cannot tell: no line, never a false "changed".
- [ ] Make `live status` and the review render's `live:` line print
      `migrations changed since take: <files>` when the hits now differ, counting
      uncommitted files in the primary checkout.
- [ ] Add `spec-env live snapshot [spec]`: it runs `live.snapshot` into the held
      receipt when the receipt has none. It refuses when nothing is live or
      the reach is not `snapshot`, and is a no-op when a snapshot exists. Release,
      abort and integrate restore it as they do today.
- [ ] Tests: the changed line appears after adding a migration file post-take;
      stays silent for an old receipt and for a non-migration edit;
      `live snapshot` stores, no-ops and refuses as above, and release restores
      it.
- [ ] Run `pnpm build` and `pnpm test`, green.
