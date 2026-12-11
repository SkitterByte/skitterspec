---
github_issue_id: "#577"
---

# Phase 2 — `skitterspec up`, `down`, `restart` ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** one command brings the hub and this project's review server (or every project's, with `--all`) up or restarts them, and prints every address with a phone QR code.

## Tasks

- [ ] `up.js`: plan over the hub, the review servers in scope and the relay client's state. `up` starts what is not running and leaves the rest; `restart` stops then starts; `down` stops what `up` started (the hub only with `--all` or `--hub`, since other projects use it).
- [ ] Output: one line per process (name, state, engine line from phase 1, addresses: local, network, tailnet, relay), then the phone link and its QR code. `--json` for scripts.
- [ ] `--all`: every skitterspec project the hub's board lists. A project whose server will not start is reported and the rest carry on.
- [ ] A hub running code that is `gone` or `differs` is restarted by `up`, saying why; `up` never restarts a healthy process.
- [ ] Wire `up`, `down`, `restart` into `cli.js` and its help, and list them in `commandsref.js` as Claude-runnable.
- [ ] Tests: `packages/common/test/up.test.js` (starts only what is missing; restart keeps links; `--all` over two fixture projects; down stops what up started; a `gone` hub is restarted; JSON shape). Update `docs/reference.html` and run `node scripts/docs-freshness.js verify reference`. `pnpm build` and `pnpm test` green.
