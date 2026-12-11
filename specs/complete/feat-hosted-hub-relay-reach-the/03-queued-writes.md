---
github_issue_id: "#555"
---

# Phase 3 — Pairing and queued verdicts and answers ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** a browser paired from the local hub can send verdicts and answers on the relay. They queue while the hub is away, are delivered on reconnect, and their outcome is shown. Proven by an in-process relay, hub and review server.

## Tasks

- [x] Pairing: `skitterspec hub relay pair` and a local-hub button (paired device or loopback only) mint a one-time code (5 min, single use) and push its hash to the relay. `POST /pair` exchanges it for an HttpOnly, Secure device cookie kept in the relay store.
- [x] Gate every relay page and write route on a paired device. An unpaired browser gets the pairing page and no row text. Remove phase 1's bearer stopgap.
- [x] Relay `POST /w/<machine>/<project>/<spec>` (verdict or answer): queue `{ writeId, kind, body with passId }` and show it as "queued — delivers when <machine> is back".
- [x] Hub client long-polls `GET /api/machines/<id>/writes?wait=25`. It delivers each write through `createVerdictSender` / `createAnswerSender` and posts the project server's outcome (`received`, `spent`, refused stale, or the server down) to `/api/writes/<id>/outcome`.
- [x] Relay shows each write's outcome on its row. A write is removed from the queue only once an outcome is recorded; delivery is at-least-once, and `passId` makes it idempotent.
- [x] Tests: `packages/common/test/hub-relay-queue.test.js` (a write sent while the hub is down is delivered on reconnect and claimed by `--claim-since`; the same write delivered twice returns `spent`/existing code and mints none; a pass whose head moved is refused and shown as refused; an unpaired browser gets 403 on `/w/...`; an expired or reused pairing code is refused).
- [x] The relay page's 30 s self-refresh (phase 1, standing in for the event stream it lacks) must not wipe a half-typed answer: drop the meta refresh on any page holding a form, or refresh only the row list.
- [x] The relay's item panel inherits the local hub's "pair this device: run `skitterspec host pair`" line, which names the hosted-agents pairing, not the relay's. Say the relay's own pairing there, or nothing.
- [x] `pnpm build` and `pnpm test` green.
