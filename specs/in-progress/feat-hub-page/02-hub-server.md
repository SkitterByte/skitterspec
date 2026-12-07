---
github_issue_id: "#456"
---

# Phase 2 — The hub server ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** `skitterspec hub start` serves a placeholder page at a link that
survives a restart, proven by `hub-server.test.js`.

## Tasks

- [ ] Add `hub/server.js`: `routeFor` with the token as first segment,
      `notfound` for a wrong one, 405 for any non-GET
- [ ] Mint the token once into `~/.skitterspec/hub/settings.json` and reuse it;
      add `rotate`
- [ ] Supervise it as a detached process (pid and log in the state dir), as
      the CLI supervises the review server
- [ ] Add `skitterspec hub <start|stop|status|url|rotate>` to `cli.js`; `url`
      prints `local`, `network` and `remote`
- [ ] Let `--state-dir` override the directory, so tests never touch `~`
- [ ] Name beside the token read what could fool it (a settings file that
      will not parse is cannot-tell: refuse to start, never mint over it)
- [ ] Add `packages/common/test/hub-server.test.js`: stable URL across a
      restart, wrong token, POST refused, corrupt settings kept
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done
