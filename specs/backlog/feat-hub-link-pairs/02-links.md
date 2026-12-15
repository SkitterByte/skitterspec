---
github_issue_id: "#616"
---

# Phase 2 — Hub links carry the code ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** opening a spec from the hub on another device is enough to answer
it.

## Tasks

- [ ] When the hub draws a page for a request that is not from this
      machine, put the spec's code (`ensureGrant`) on each link to a spec's
      page and on a framed spec page's `src`, in `hub/page.js` and
      `hub/agentpage.js`. A page drawn for this machine carries none
- [ ] Mint nothing for a project with `review.pairByLink: false`, or whose
      store cannot be written: the plain link still opens
- [ ] Keep the code out of fragments and event streams that other devices
      share a cache of; a fragment is drawn per request like the page
- [ ] The not-paired refusal on the hub names opening the spec from the hub
      as the way in for a review, and `skitterspec host pair` for driving
- [ ] Update `docs/hub.html` and `docs/review.html`, then stamp them
- [ ] Add `hub-grant-links.test.js`, with stays-silent tests: a loopback
      request gets plain links, and so does a project with the key off. Run
      `pnpm build && pnpm test`, green

## Self-checks

- [ ] The hub's page for another device carries a code on a spec link

  ```sh
  node --test packages/common/test/hub-grant-links.test.js
  ```

  - Expect: exit 0

## Manual steps

- [ ] On the phone, open the hub in the Claude app's browser
  - Where: the Claude app on the phone, on the same Wi-Fi as the machine
  - Result: the hub's list of specs shows
- [ ] Tap a spec that is waiting on an answer
  - Where: the hub page from the step before
  - Result: the spec's page opens inside the hub
- [ ] Send the answer
  - Where: the spec's page from the step before
  - Result: the answer is accepted, and no "This device is not paired" line shows
