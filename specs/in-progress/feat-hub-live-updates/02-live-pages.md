---
github_issue_id: "#533"
---

# Phase 2 — Live pages: hub and spec page ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done

**Goal:** no page needs a reload, and none loses what you were typing.

## Tasks

- [x] Small client: subscribe, swap `data-live` sections, keep focus and input
- [x] Reconnect banner with "last heard <time>", and a 10s poll fallback
- [x] Spec page: replace the 5s reload loop with the client
- [x] Update `docs/hub.html` and `docs/review.html`; `docs-freshness verify`
- [x] Tests (`specpage-live.test.js`): a draft answer survives a new question,
      and the banner shows when the stream is dropped; `pnpm build && pnpm test` green

## Manual steps

- [x] Run the hub and this project's host from this branch's code
  - Where: this Mac
  - Result: paste what it printed
  ```sh
  W=/Users/reubengreaves/code/skitterspec-wt/hub-live-updates/packages/common/bin/skitterspec.js
  node "$W" hub stop; node "$W" hub start --host 0.0.0.0
  cd /Users/reubengreaves/code/skitterspec && { node "$W" host stop; node "$W" host start; }
  ```
- [x] Run the page server from this branch's code
  - Where: this Mac, any terminal
  - Result: the last line prints `200` (the installed server answers `404` there). The token and port are kept, so the page links don't change
  ```sh
  cd /Users/reubengreaves/code/skitterspec
  skitterspec spec-env review serve --stop
  nohup node /Users/reubengreaves/code/skitterspec-wt/hub-live-updates/packages/common/src/env/serve.js .spec-env/review-serve.json > .spec-env/review-serve-branch.log 2>&1 &
  echo $! > .spec-env/pids/review-serve.pid
  sleep 1; curl -s -o /dev/null -m 2 -w '%{http_code}\n' "http://127.0.0.1:7760/$(cat .spec-env/review-token)/feat-hub-live-updates/events"
  ```
- [x] On your phone, open this spec's page: http://192.168.0.241:7760/7e9e123e7540/feat-hub-live-updates
  - Where: phone, on the same Wi-Fi (on the tailnet, use http://100.126.111.34:7760/7e9e123e7540/feat-hub-live-updates)
  - Result: the page for feat-hub-live-updates, with no Reconnecting banner at the top
- [x] Tap the Steps tab
  - Where: phone
  - Result: this step and the ones after it are listed as open
- [x] Keep the phone page open. In this Claude Code tab, send the message `tick`
  - Where: this Claude Code tab
  - Result: Claude ticks this step and re-renders the page. Within 2s of its reply, and with no reload, this step shows as done on the phone
- [x] Put the hub and the page server back on the installed version
  - Where: this Mac, any terminal
  - Result: both report running. The page links are unchanged
  ```sh
  skitterspec hub stop; skitterspec hub start --host 0.0.0.0
  cd /Users/reubengreaves/code/skitterspec && skitterspec spec-env review serve --stop && skitterspec spec-env review serve --host 0.0.0.0
  ```
