---
github_issue_id: "#607"
---

# Phase 4 — A permission list a person installs once ✅

> Spec: [00-overview.md](00-overview.md) · **Status:** Done · steps open

**Goal:** a run in a CLI tab does not prompt for routine commands, and the
list that allows them is one a person chose to install.

## Tasks

- [x] Add the list as data: the engine's repeatable verbs, the provider
      binaries' tracker verbs, the project's test and build commands from
      `project-conventions.md`, `git add`, `git commit`, `git mv`, and
      read-only git
- [x] Add a listing verb that prints the list and what is already allowed
- [x] Add its install flag: merges into the primary checkout's
      `.claude/settings.local.json`, keeps every existing entry, and refuses
      when no person is at the terminal
- [x] Keep out of the list: any push, the guard lifts, writes to settings,
      credentials, landing and teardown. Test each by name
- [x] Make the secret guard refuse the install flag from Claude
- [x] Update `spec-planning.md`: Claude may run the listing, never the install
- [x] Update `docs/reference.html`, then stamp it
- [x] Add `permissions.test.js`, with a stays-silent test: an existing
      hand-written allow entry is kept. Run `pnpm build && pnpm test`, green

## Self-checks

- [x] The listing names the project's own test command and writes nothing

  ```sh
  node packages/common/bin/skitterspec.js settings permissions
  ```

  - Expect: prints Bash(pnpm test:*)

- [x] The list never allows a push

  ```sh
  node packages/common/bin/skitterspec.js settings permissions --json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const e=JSON.parse(s).entries.map(x=>x.rule);console.log(JSON.stringify({push:e.filter(r=>/push|integrate|settings|credentials|main|down/.test(r)).length}))})"
  ```

  - Expect: json push = 0

## Manual steps

- [ ] Install the permission list
  - Where: your own terminal, not a Claude session
  - Why a person: it widens what Claude may run without asking, so Claude is refused
  - Blocks: nothing

  ```sh
  cd /Users/reubengreaves/code/skitterspec && node /Users/reubengreaves/code/skitterspec-wt/run-self-checks/packages/common/bin/skitterspec.js settings permissions --install
  ```

  - Result: `installed 98 entries`, or fewer if some were already allowed

## Notes

Once this spec lands, the command is `pnpm exec skitterspec settings
permissions --install` from the primary checkout.
