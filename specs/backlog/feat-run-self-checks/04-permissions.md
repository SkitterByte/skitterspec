---
github_issue_id: "#607"
---

# Phase 4 — A permission list a person installs once ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** an auto or hosted run does not prompt for routine commands, and the
list that allows them is one a person chose to install.

## Tasks

- [ ] Add the list as data: engine verbs (`skitterspec …` and the provider
      binaries), the project's test and build commands from
      `project-conventions.md`, `git add --` and `git commit -m … --` with a
      pathspec, and read-only git
- [ ] Add a listing verb that prints the list and what is already allowed
- [ ] Add its install flag: merges into the project's Claude settings, keeps
      every existing entry, and refuses when no person is at the terminal
- [ ] Keep out of the list: any push, the `/allow-*` commands, writes to
      settings, and every path the secret guard refuses. Test each by name
- [ ] Update `spec-planning.md`: Claude may run the listing, never the install
- [ ] Update `docs/reference.html`, then stamp it
- [ ] Add `permissions.test.js`, with a stays-silent test: an existing
      hand-written allow entry is kept. Run `pnpm build && pnpm test`, green

## Self-checks

- [ ] A hosted run on the sandbox host records no permission need

  ```sh
  node packages/common/bin/skitterspec.js spec-env sandbox status feat-run-self-checks --json
  ```

  - Expect: json needs.permission = 0

## Manual steps

- [ ] Install the permission list
  - Where: any terminal, in `/Users/reubengreaves/code/skitterspec`
  - Why a person: it lifts a guard aimed at Claude, so Claude never runs it
  - Blocks: nothing. The self-check above reads `cannot tell` until it is done

  The phase prints the exact command when it is built, since the verb's name
  is settled there.

  - Result: `installed N entries`
