---
paths:
  - "specs/**"
---

# Spec Format

How a spec is laid out on disk. The lifecycle is in
`.claude/rules/spec-planning.md`.

## Lifecycle folders

```
specs/backlog/       Ready (or Draft) specs (/spec)
specs/in-progress/   under active implementation (/spec-start, /spec-bug, /spec-incident)
specs/complete/      finished (/spec-complete)
specs/cancelled/     abandoned, with a reason on the header (/spec-cancel)
specs/.core/         project rules — ALWAYS APPLY, never moved
```

Every spec is a **folder**, `specs/<bucket>/<name>/`, even a one-line change.
Inside it:

- `00-overview.md` is the dashboard. It holds the header, Summary, Problem,
  Acceptance criteria, Decisions, Solution overview, the **Impact map** (a
  `Surface | Change | Detail` table naming the endpoints, schemas, tables,
  routes and rules touched), the **phase index** (a table linking each phase
  file with `⬜`/`🔄`/`✅`/`➖`), Open questions, State log and Changelog.
  **No per-phase task lists.**
- **Phase status** is the emoji ending each phase-file H1, mirrored in its
  index row: `⬜` not started · `🔄` in progress · `✅` done · `➖` cancelled.
  A `➖` phase was dropped in place and kept for the record.
  It is **excluded from the total** ("3 of 3 phases done, 2 cancelled"),
  `/spec-next` skips it, and a spec whose remaining phases are all `➖` is
  ready to complete.
- **One file per phase**: `01-<slug>.md`, `02-<slug>.md`, and so on, in
  execution order. Each holds its goal, its task checkboxes (tests included) and
  its notes. A single-phase spec still gets `01-….md`.

Keep the index and the phase files in sync. Legacy specs (a bare `<name>.md`,
or inline phases) are still read, but new specs always use folders.

### A specs folder per product

A repo holding several products may declare them in
`specs/.core/products.json`, each with its own specs folder (`specsDir`) and a
three-letter `code` (`specs/.core/products.config.md`). Each product's folder
has the same four buckets, so `<specsDir>/backlog/` is that product's backlog.
`specs/.core/` stays where it is for every product.

- **A spec's product is the folder it sits in.** Wherever a skill or rule
  names `specs/<bucket>/<name>/`, read it as that spec's
  `<specsDir>/<bucket>/<name>/`. `skitterspec spec-env resolve <name>` prints
  the folder as `specs dir:`, and a project without products.json has no such
  line: its folder is `specs/`.
- **Names are unique across products.** `spec-env up <name> --product <key>`
  refuses a name another product holds, and a bare name resolves from any
  product.
- **A spec moves between buckets of its own folder**, never between products,
  except by `skitterspec spec move <name> --product <key>`.
- `skitterspec products` lists the products. A product whose folder does not
  exist yet is empty, not an error.

## Kinds

Each spec has one of seven kinds, recorded twice: in the header
(`> **Type:** Feature`, `> **Type:** Chore`, …) and in the folder name
(`feat-<name>`, `chore-<name>`, `issue-<name>`, `bug-<name>`, `hotfix-<name>`,
`incident-<name>`, `epic-<name>`). Never use brackets.

- **Feature**: user-facing work that changes code. `feat` commits.
- **Chore**: code work no end user sees (tooling, CI, dependencies, internal
  refactors). `Gating:` defaults to `none: not user-facing`.
  `chore`/`refactor`/`ci` commits with no `Release-Note:`.
- **Issue**: no code change at all (configuration, a data fix, a support task),
  written as manual steps. `Gating:` defaults to `none: no code`. `docs`
  commits, no `Release-Note:`. It closes when the spec completes.
- **Bug**: a defect, test-first. `fix` commits.
- **Hotfix**: a bug fixed against a **released tag**. It carries
  `> **Base version:** <tag>`, forks from that tag, and lands by tagging a patch
  and cherry-picking onto the base branch. `/spec-live` refuses it.
- **Incident**: a live outage, recorded while it happens. It carries
  `> **Severity:**` and a `## Timeline`. Its fixes are separate specs carrying
  `> **Incident:** incident-<name>`, never its phases.
- **Epic**: a spec of specs, with `00-overview.md` and **no phase files**. The
  ordering lives on the members. See `.claude/skills/spec-epic-next/epics.md`.

## Header fields

- `> **Name:**`: the folder name, the handle passed to the lifecycle skills.
- `> **Author:**`: `git config user.name` at creation.
- `> **Developer:**`: `—` until `/spec-start`, then the builder.
- `> **Status:**`: the lifecycle status.
- `> **Gating:**`: only where gating is configured. A flag name, or
  `none: <reason>`.
- `> **Severity:**`: on bug, hotfix and incident specs, Azure's literal values
  (`1 - Critical` … `4 - Low`).
- `> **Incident:**`: on a fix for an open incident: `incident-<name>`.
- `> **Epic:**`: on an epic member: `epic-<name>`.
- `> **Waits on:**`: on an epic member: `<spec>` or `<spec> phase N`,
  comma-separated, or `none`. A phase file may carry its own. It is met only on
  the base branch.
- `> **Lanes:**`: on an epic, optional: how many members may be in flight at
  once.
- `> **Product:**`: optional: the product the spec belongs to. With
  `specs/.core/products.json` it is a key from there, written by `/spec`
  together with the folder, and only a cross-check: the folder decides, and a
  header that disagrees is reported by `status` and `spec-sync plan`, never
  fixed. Without products.json, it is a key from the provider's config
  (Azure Boards: `azure.products` maps it to an area path).
- `> **Run:**`: optional: `auto` or `supervised`, only where the spec differs
  from `auto.default` in `env.config.json`. A flag on the command overrides it.
- `> **Blocked on:**`: on a spec or a phase file: a wait outside the repo, in
  free text. Only a person can judge it met. `/spec-resume` clears it.
  - An optional **kind** prefix, from a closed set: `release:`, `deploy:` or
    `manual:`. Any other word before a colon is just text.
  - One optional trailing **bracket**, its parts comma-separated:
    `(until YYYY-MM-DD)` the wait is over on that date; `(after Nd)` it is
    over N days after the event the text names, not yet happened;
    `(check YYYY-MM-DD)` ask a person on that date whether it has. A bracket
    with a part that does not parse is read as text.
  - `skitterspec spec-env wait happened|check` rewrites the dates; nobody
    writes a `check` or turns `after` into `until` by hand.
  - Example: `> **Blocked on:** deploy: Prod release carrying phase 2 (after 5d, check 2026-12-10)`.
  - A wait on another repo's spec is written
    `release: <repo>/<spec> phase N`, so a reader can find the other spec.
    It stays a person's judgement: nothing reads the other checkout.
- `> **Proven by:**`: directly under a `Blocked on:` line: the evidence that
  closes the wait, in free text. Shown by `/spec-resume` before it clears.
- Both are read from the header block only: above the first `## ` heading and
  outside any fence. A line quoted further down is not a wait.

**Under a provider's default `pull`**, `Status:`, `Developer:` and the State log
are the tracker's: write none of them, and add `> **Tracker:** <url>` instead.
Lines that already exist stay as history.

## Self-checks

Live checks **the run does itself** go in a phase file's `## Self-checks`
section: a CLI call, an HTTP request, a process it started and can stop. Each
is a checkbox with one `sh` script and an `Expect:` line:

````
## Self-checks

- [ ] The listing names the new verb

  ```sh
  skitterspec spec-env --help
  ```

  - Expect: prints selfcheck [spec]
````

- `Expect:` takes `prints <text>` (the output contains it), `json <path> =
  <value>` (stdout is JSON and the dotted path equals it) or `exit <n>`.
  Anything else is `cannot tell`, which is reported and stops nothing.
- `skitterspec spec-env selfcheck <spec> --phase <n>` runs them, records the
  output and ticks the ones that pass. A `FAIL` exits 1 and is red, like a
  failing test. Nobody ticks one by hand.
- Prefer `prints` or `json` to `exit 0`. A verb that does not exist yet can
  exit 0, so `exit 0` alone proves little.
- A script never uses `pkill` or `killall`. They signal by name and can hit a
  process the run never started; the engine reports such a check as `cannot
  tell` and does not run it.
- A check that starts, kills or restarts a host does it in a sandbox:
  `skitterspec spec-env sandbox up <spec>` starts one with its own state, hub
  and port, `sandbox kill <spec> <session|host>` signals only a process the
  sandbox started, and `sandbox down <spec>` removes it. The operator's own
  host is never the subject of a check.

**The test is one question: could the run do this itself?** If yes, it is a self-check. `## Manual steps` is for
what needs a person.

## Manual steps

Steps only a person can do, such as SQL on Prod, a KQL query, a shell command
or a check in a UI, go in a phase file's `## Manual steps` section. Each step is
a checkbox, and a script sits under its step in a fenced block with its
language:

````
## Manual steps

- [ ] On Prod, grant the override permission:

  ```sql
  INSERT INTO permissions (code) VALUES ('order-line-override');
  ```

- [ ] Confirm the override button appears for an admin
````

Only the outermost checkboxes are steps. A nested checkbox belongs to the step
above it. A step is done when ticked `[x]`. Steps count as tasks, as before.

A step may say where it is done and what a good result is, each as a bullet
nested under the step:

````
- [ ] Check the API refuses a bad token
  - Where: any terminal

  ```sh
  curl -s -o /dev/null -w '%{http_code}' https://api.example/session
  ```

  - Result: it prints 401
````

`Result:` asks for the result back. After a script it is that script's; before
any script it is the step's, covering each script with none of its own. The
spec's page shows a box under each such script, and Done on every step; what is
sent waits in `.spec-env/` until `skitterspec spec-env steps <spec> --apply`
ticks the step and writes the result under its `Result:` line as a
` ```result ` block. A result block is a record, never a script.

Two more shapes. A ` ```text ` block under a step is a **message to send**,
not a script: its blanks are written `{{Name}}`, and the page fills them as
they are typed and posts the filled text when the reader presses
**I have sent it**. A `Waiting on:` bullet names who or what the step waits
for, and after a ` — ` what to press when it has happened:

````
- [ ] Ask the CTO for the DNS records
  - Waiting on: the CTO — the records are added

  ```text
  Hi, could you add a CNAME for {{Host}}? Thanks!
  ```
````

**Each step says why it needs a person**, in a `Why a person:` bullet: eyes on
a real device, a secret, a guard, a judgement. A step with none is listed by
`skitterspec spec-env manual <spec> --lint`, which only reports. A step the
run could do itself belongs under `## Self-checks`.

**An auto run does not stop at a manual step.** It commits the phase, sets its
status to `Done · steps open`, leaves the step's box open, and lists every
open step once at the run's end. A
`Blocks: phase N` bullet is the exception: the run stops before building
phase N until that step is ticked. Write it only where phase N cannot be
built without it.

````
- [ ] Confirm the banner reads correctly on a phone
  - Where: the hub, on your phone
  - Why a person: only a person can judge how it reads on a real screen
  - Blocks: phase 4
````

**A step is answered on the spec page with chips**: Done, It didn't work and
Skip for now. An `Outcomes:` bullet names its own, separated by `|`. The
first is the step done; any other goes to the agent as what happened. Skip
for now ticks nothing, and tells the agent why.

````
- [ ] Ask Finance to approve the budget
  - Outcomes: Approved | Asked for changes | Rejected
````

A script that turned out wrong is kept and marked `replaced` after its
language (` ```sh replaced `), with the new script under it. Neither a
message nor a replaced script is run by the run-all script, and a replaced
script asks for no result.

Manual steps written inline among a phase's tasks, as older specs do, stay
valid, but nothing recognises them as manual steps.

## Proof

A check that a change worked once it is deployed goes in a phase file's
`## Proof` section: what should be true, a query file kept in the repo, the
command that runs it, and the result expected.

````
## Proof

**Hypothesis:** inbox count p95 drops below 300 ms after phase 2.
**Query:** `queries/inbox-count-p95.kql`
**Expected:** p95 under 300 ms over 5 working days; before was 1,900 ms.
**Actual:** —
**Evidence:** —

```sh
az monitor app-insights query --app <app-id> --analytics-query "$(cat queries/inbox-count-p95.kql)"
```

- [ ] Passed
````

The first fenced block is the command; skitterspec does not know the tool
behind it. `/spec-next` runs it and writes `Actual`, and saves the output to
`evidence/<phase>-<date>.txt` in the spec's folder and names that file in
`Evidence`. Only a person ticks `Passed`.
**A phase whose proof is not passed is not done**, whatever its tasks, status
line or emoji say. Until then the
tracker lists the proof as an open manual step. Only the `- [ ] Passed` box at
the section's left margin counts. A phase usually pairs a proof with a
`> **Blocked on:**` line naming the deploy it waits for.

## State log

A table of folder and status transitions. Each lifecycle skill appends exactly
one row when it changes state:

```
## State log

| Date | Status | Folder | By |
|------|--------|--------|----|
| 2026-01-01 | Draft | backlog | Jane Dev |
| 2026-01-02 | In Progress | in-progress | Jane Dev |
```

State moves go here. Decisions and course corrections go in the **Changelog**.

## Finding specs

The bucket folders are the source of truth for status, in every product's
specs folder. Under
`land.specDocs: "branch"` a spec is not on the base branch until it lands, so
`gating check` and `epic status` also read the spec branches (local, then
remote-tracking, never fetching). There are no index files.

## Rules

- If a spec already exists, update it. Do not rewrite it from scratch.
- Preserve completed `[x]` tasks, and never delete historical notes.
- Add new tasks to the appropriate phase.
- The spec file is the single source of truth for implementation progress.
- Move specs between buckets with `git mv`.
- Never let `**bold**`, `*italic*` or `[text](url)` cross a hard line break.
  Let the line overflow instead.
