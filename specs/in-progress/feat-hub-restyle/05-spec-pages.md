---
github_issue_id: "#478"
---

# Phase 5 — Spec pages inside the shell ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** opening a card shows that spec's page from its project's review
server inside the hub's shell, at the hub's address (decision 3), proven by
`hub-server.test.js`.

## Tasks

- [ ] Add GET `/<token>/p/<project>/<spec>/…` to `hub/server.js`: look up
      the project's review server (`reviewServerFor`), fetch the page over
      loopback with its token, and return it inside the shell with the list
      beside it on a desktop
- [ ] Forward GET and HEAD only; never pass the project's token to the
      browser, and rewrite the page's own links to the hub's prefix
- [ ] A project server that is down, slow or refuses: draw the cannot-tell
      state with the start command for its review server, never an empty
      pane; a timeout like the board's
- [ ] Cards in phase 4 link here instead of to the project's address
- [ ] Previous and next arrows move through Needs you without answering
- [ ] Tests in `hub-server.test.js`: forwarded behind the hub's token and
      not in front of it; the project token never in the response; an
      unknown project or spec is 404; a dead server is cannot tell (stays
      silent on a healthy but empty one); escaping of the project name
- [ ] Update `docs/hub.html`; `node scripts/docs-freshness.js verify hub`
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

- The pages forwarded today are the existing review page. Its restyle into
  a Review tab, and the Summary, Spec and History tabs, are
  `feat-spec-page-questions`' (handoff, "Changes to each spec"). This phase
  is the frame they will appear in.
- Writes through the shell (verdicts, answers) are `feat-hub-verdicts`'.
