---
github_issue_id: "#456"
---

# Phase 2 — The hub server ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** `skitterspec hub start` serves a placeholder page at a link that
survives a restart, proven by `hub-server.test.js`.

## Tasks

- [x] Add `hub/server.js`: `routeFor` with the token as first segment,
      `notfound` for a wrong one, 405 for any non-GET
- [x] Mint the token once into `~/.skitterspec/hub/settings.json` and reuse it;
      add `rotate`
- [x] Supervise it as a detached process (pid and log in the state dir), as
      the CLI supervises the review server
- [x] Add `skitterspec hub <start|stop|status|url|rotate>` to `cli.js`; `url`
      prints `local`, `network` and `remote`
- [x] Let `--state-dir` override the directory, so tests never touch `~`
- [x] Name beside the token read what could fool it (a settings file that
      will not parse is cannot-tell: refuse to start, never mint over it)
- [x] Add `packages/common/test/hub-server.test.js`: stable URL across a
      restart, wrong token, POST refused, corrupt settings kept
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

- The default port is 7790 and the default host is `0.0.0.0`, since a phone
  bookmark is the point; `--host 127.0.0.1` keeps it to this machine.
- `SKITTERSPEC_HUB_DIR` moves the state directory, as `--state-dir` does.
- The token is checked before the method, so a POST without it answers 404,
  not 405: a 405 there would confirm the server to a port scan.
- `docs/reference.html` gained the command in this phase, not phase 3:
  `scripts/docs-claims.test.js` fails the build on an undocumented top-level
  command.
