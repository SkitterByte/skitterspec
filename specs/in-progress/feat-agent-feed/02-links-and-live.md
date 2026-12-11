---
github_issue_id: "#536"
---

# Phase 2 — Cross links and live wiring 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** the spec page and the agent page lead to each other and stay current.

## Tasks

- [x] Spec page header: "Agent: <name> →" or "No agent"
- [x] Agent page: `data-live` sections for the header, activity and each need
- [x] Update `docs/hub.html` and `docs/review.html`; `docs-freshness verify`
- [x] Tests (`specpage-agent-link.test.js`); `pnpm build && pnpm test` green
- [x] Turn agent mode on for skitterspec (`session.title: "agent"`, heartbeat hooks registered by `update`), so its sessions have agent pages

## Manual steps

- [ ] Print a pairing link for the device you review on
  - Where: any terminal on the Mac

  ```sh
  cd /Users/reubengreaves/code/skitterspec
  node /Users/reubengreaves/code/skitterspec-wt/agent-feed/packages/common/bin/skitterspec.js host pair
  ```

  - Result: it prints one link to open on the device

- [ ] Open that pairing link on that device
  - Where: the device you press buttons on, at the same address you use for the pages
  - Result: the hub opens and says `This device is paired`

- [ ] Restart the hub on this branch's code
  - Where: any terminal on the Mac

  ```sh
  cd /Users/reubengreaves/code/skitterspec
  node /Users/reubengreaves/code/skitterspec-wt/agent-feed/packages/common/bin/skitterspec.js hub stop
  node /Users/reubengreaves/code/skitterspec-wt/agent-feed/packages/common/bin/skitterspec.js hub start --host 0.0.0.0
  ```

  - Result: it prints `skitterspec hub: running` and the same three addresses as before

- [ ] Restart this project's host on this branch's code
  - Where: any terminal on the Mac

  ```sh
  cd /Users/reubengreaves/code/skitterspec
  node /Users/reubengreaves/code/skitterspec-wt/agent-feed/packages/common/bin/skitterspec.js host stop
  node /Users/reubengreaves/code/skitterspec-wt/agent-feed/packages/common/bin/skitterspec.js host start
  ```

  - Result: it prints `skitterspec host: running for /Users/reubengreaves/code/skitterspec`

- [ ] Start a new Claude Code session in the spec's worktree
  - Where: a new terminal tab on the Mac

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/agent-feed && claude
  ```

  - Result: the tab is titled `SKS` and a number

- [ ] In that new session, send this prompt
  - Where: the new Claude Code tab

  ```text
  Run `node packages/common/bin/skitterspec.js agent bind feat-agent-feed`, then run `node -e "setTimeout(() => {}, 120000)"` in the foreground. Do nothing else.
  ```

  - Result: it prints `agent: bound to feat-agent-feed`, then sits on the `node -e` command for two minutes

- [ ] Print the agent page's address for your phone
  - Where: any terminal on the Mac

  ```sh
  cd /Users/reubengreaves/code/skitterspec
  node -e 'const fs=require("fs"),os=require("os"),p=require("path");const d=p.join(os.homedir(),".skitterspec","hub");const s=JSON.parse(fs.readFileSync(p.join(d,"settings.json"),"utf8"));const b=fs.readdirSync(p.join(d,"agents")).map(f=>JSON.parse(fs.readFileSync(p.join(d,"agents",f),"utf8"))).filter(b=>b.state!=="ended"&&b.spec==="feat-agent-feed"&&b.name).sort((x,y)=>y.at.localeCompare(x.at))[0];if(!b){console.log("no live session is bound to feat-agent-feed");process.exit(1)}console.log("http://100.126.111.34:"+s.port+"/"+s.token+"/agent/skitterspec/"+encodeURIComponent(b.name))'
  ```

  - Result: one `http://100.126.111.34:7790/…/agent/skitterspec/SKS%20N` address

- [ ] Open that address on your phone
  - Where: your phone, on the tailnet
  - Result: the header names `SKS N`, `feat-agent-feed` and Phase 2, and the body says Working with `Bash sleep 60 · Ns ago`

- [ ] Tell this session (the one that built phase 2) to render the review
  - Where: this Claude Code tab

  ```text
  render the phase 2 review
  ```

  - Result: within a few seconds, with no reload, the phone shows a Review need with Commit, Commit & Continue and Open the diff

- [ ] On your phone, press Commit on the agent page
  - Where: your phone, the agent page
  - Result: the page says `Sent. Commit is on its way to the agent.`, and this tab wakes and commits phase 2
