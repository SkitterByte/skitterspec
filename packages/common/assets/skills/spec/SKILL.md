---
name: spec
description: Create a new spec-driven-development spec. Grills the user to a clear, shared understanding of the requirement AND the proposed solution FIRST, then writes one concise, phased, test-included, change-logged spec into specs/backlog/. Use when the user wants to plan a feature, write a spec, capture a requirement, or says "/spec" or "spec this out".
---

# /spec — author a new spec

> Stay silent while this runs — speak only to ask something you cannot answer
> yourself, or to report a failure at the moment it happens. Read
> `.claude/rules/spec-reports.md` before reporting; it defines the block this
> skill ends with.

Produce ONE concise spec in `specs/backlog/`. Do not start coding — this skill
plans only. Implementation happens later via `/spec-start`.

Lifecycle (the governing skills) — status in parentheses:
`/spec` (writes **Ready** when fully groomed, else Draft; backlog) → `/spec-start`
(In Progress, in-progress; implement phase 1) → `/spec-complete` (Complete) /
`/spec-cancel` (Cancelled). See `.claude/rules/spec-planning.md`. (There is no
separate grooming command — `/spec` grills to a Ready spec directly.)

<!-- seam:spec-tracker-intake -->

## Phase 0b — start from an idea (only when asked)

**Only when the invocation names an idea** with `idea:<id>`, a handle that
`/spec-idea` lists for an idea kept in `specs/ideas.md`. An idea kept in the
tracker is an ordinary issue, so `/spec #N` adopts it through Phase 0 above,
and nothing here applies to it.

1. **Read it.** Run `skitterspec idea list --json` and find the entry whose
   `id` matches. If none does, **stop** and say so: an id that matches nothing
   is never stood in for by the nearest one.
2. **Seed, don't skip, the grill.** The idea's title becomes the working spec
   title, and its body becomes the starting material for **Problem**. Quote it
   rather than paraphrasing it away. An idea is a thought, not a groomed
   requirement, so grill it as hard as anything else.
3. **Retire it once the spec exists — never before.** The idea is dropped
   after the spec reaches somewhere it can be found. With isolation, that is
   once a committing verdict has committed it (and landed it, under
   `"trunk"`). Without isolation, it is once the spec is written. Run:

   ```
   skitterspec idea drop <id> --reason "promoted to <spec-name>"
   ```

   It commits onto the base branch by itself, so it needs no pathspec and has
   no part in the spec's own commit. A drop that is refused leaves the idea
   listed. Say so in `Notes` and carry on: a stale idea is a nuisance, but a
   lost one is the failure this exists to prevent.
   **A run that writes no spec drops nothing** — a `⏸` grill and a
   `discuss` verdict both leave the idea where it was.

## Phase A — reach a clear shared understanding (grill first)

Interview the user until requirement AND proposed solution are unambiguous. Do
not write the spec until this is resolved.

- Break the problem into **distinctive areas** and work them in logical order,
  resolving dependencies between decisions one at a time.
- **Batch independent questions; sequence dependent ones.** When several
  questions do not affect each other's answers, put them to the user together
  (up to four at once — use the harness's multi-question ask tool where it has
  one) rather than spending a round trip on each. When an answer would change
  what you ask next, ask that one alone and wait for it. Give your
  **recommended answer** either way.
- **Where the spec's page is served, the batch goes through it**
  (`.claude/skills/spec-diff/ask-wait.md`): one post per question, the
  recommendation first with `Recommended` in its `hint`, then the question
  banner and the wait. Claim with `--all`, and wait again on the same window
  while any is open. That needs the spec's folder to exist, so it applies
  once Phase B has written it (a question raised while reviewing the draft),
  and to a spec being re-grilled. **A new spec's first grill has no page yet**,
  and a `file://` page starts no wait: use the multi-question tool as above.
- If a question can be answered by **reading the codebase, read it** instead of
  asking. Verify endpoints/models/files actually exist before relying on them.
- Cover, at minimum, the areas that apply:
  1. **Problem & why** — what's broken/missing, who feels it, why now.
  2. **Scope & non-goals** — explicit out-of-scope items, and the
     **acceptance criteria**: what someone checks, without reading the code,
     to call the work done (they become `## Acceptance criteria`).
     **Each criterion names its proof**: the test, or the command and what it
     prints, that shows it holds. A criterion nobody can name a proof for is
     not finished: ask until it has one, or until it is cut. This is the
     cheapest place to catch a requirement that was never thought through.
  3. **Affected areas** — concrete files/modules/packages this touches.
  4. **Proposed solution shape** — the chosen approach and the alternatives
     rejected, with the reason (this becomes "Decisions").
  5. **Data / API impact** — schema/model changes, new endpoints, and
     **backward compatibility** (additive = safe; breaking = needs explicit
     permission and coordination).
     Then ask **whether the change crosses a service or repo boundary**: two
     repos, or two services in one. If it does, ask who builds the other side
     and when they can build against it, and
     **recommend a contract-first phase 1**: the schema or OpenAPI change plus a consumer stub test, agreed
     before either side is built. **Offer, don't impose**, and record the
     answer in Decisions either way. The consuming side's wait on the other
     repo becomes its phase's `> **Blocked on:** release: <repo>/<spec> phase N`
     (item 10). Two epic members in one repo wait with `Waits on:` instead,
     and get no `Blocked on:` line. When one service owns both sides, skip
     this question in silence.
  6. **Security & multi-tenancy** — authz, tenant scoping, untrusted input.
  7. **Edge cases & failure modes.**
  8. **Testing approach** — what proves each phase correct. Then ask
      **whether anything is proven only after a deploy**: a latency that
      drops in production, an error rate, a row count. If so, that check is a
      **proof phase** — its `## Proof` section (template below) carries the
      hypothesis, a query file kept in the repo (`queries/<name>.<ext>`), the
      command that runs it and the result expected. Ask for its
      `> **Blocked on:**` line in the same breath (item 10): a proof waits for
      the deploy it measures.
  9. **Release gating** *(only when `specs/.core/gating.config.json` exists)* —
      should this ship behind a feature flag, or land live?
      **Offer, don't impose**: the user decides and you raise it, so a spec
      never reaches
      `/spec-complete` with the question unasked. Cite the project's own
      `guidance` path from that config when it names one — skitterspec knows
      nothing about how this project does flags, and must not guess. Record the
      answer **either way**: a flag name, or `none: <one-line reason>`. "No" is a
      decision and belongs in the header; silence is not. Skip entirely when the
      config is absent — that project does not use flags.
  10. **Waits outside the repo**: does any phase only make sense once
      something happens elsewhere? For example, an earlier phase deployed and
      running for logs, another project's release, or a soak of N days. Each
      becomes that phase file's `> **Blocked on:**` line (template below).
      For each wait, ask three things: **its kind** (`release:`, `deploy:`,
      `manual:`, or none), **what proves it passed** (the `Proven by:` line:
      the logs, the dashboard, the sign-off), and
      **whether it needs an offset or a check-in date**: `(after Nd)` for "N days after the deploy",
      `(check YYYY-MM-DD)` for when to ask again, `(until YYYY-MM-DD)` only
      when a date was given. `/spec-next` stops before building that phase,
      and `/spec-resume` is how it goes on. This is free text, a condition
      only a person can judge, which is what sets it apart from an epic
      member's `Waits on:`. With no such wait, write none.
  11. **Run mode** *(only when `specs/.core/env.config.json` exists)*: should
      this spec build autonomously, every phase committed with no stop for
      review, or stop on every phase's page? Offer the project's `auto.default`
      (supervised when unset) and ask only whether this spec differs. A
      difference is written as `> **Run:** auto` or `> **Run:** supervised`.
      Matching the default writes no line, so the config keeps deciding.
      Recommend `supervised` for anything that touches data, auth or a public
      surface.
  12. **Product** *(only when `skitterspec products --json` lists two or more
      products)*: which product this spec belongs to. Recommend one from the
      `Area:` paths (the product whose code or folder they sit in) and let the
      user confirm. The answer decides the folder the spec is written in and
      its `> **Product:**` header, together, so the two cannot disagree. With
      one product or none, skip this in silence.
  13. **Open questions** — anything still undecided.

Stop grilling when there are no unresolved branches that would change the spec.
Briefly play back the agreed understanding before writing.

### Watch for the other doors — bug, hotfix, incident

`/spec` is the default door, so work that belongs to another skill arrives here
described in the user's own words — no issue, no labels for Phase 0 to route
on. While grilling, watch for the signals that mark the other kinds and raise
the hand-off **the moment one appears**, not at the end of the grill: for a
live outage especially, finishing a feature grill first is actively harmful,
because `/spec-incident` exists to be written *during* the outage.

- **Defect** — behaviour differing from intended ("it's broken", a failing
  flow, a stack trace of a failure) → propose **`/spec-bug`**.
- **Defect on a released version** — the defect is on what is deployed ("in
  prod", "since v2.1") → propose **`/spec-hotfix`**.
- **Live outage** — a service down or degraded **right now**, users affected
  as we speak → propose **`/spec-incident`**.

**Always confirm; never silently switch.** Name the signal in the user's own
words, propose the destination with a one-line reason, and let them decide. A
decline carries the grill on where it was, and the same signal is not raised
again. A signal is a question, never a verdict: a pasted stack trace in
"handle this error nicely" is a feature request. When one description carries
several signals, propose the most specific destination —
**incident > hotfix > bug**.

**On a confirmed switch, hand off in-session and carry the context.** Invoke
the destination skill directly and seed it with everything the grilling has
already established — symptom, version, impact, repro material, decisions so
far — so it grills only what it still needs ("seed, don't skip, the grill",
exactly as issue adoption does). Do not stop and tell the user to retype: that
shape belongs to Phase 0's label routing, which fires before any grilling has
happened and so has nothing to lose. The full routing matrix lives in
`.claude/skills/spec/kind-routing.md`.

### Propose the kind — feature, chore or issue (or an epic of them)

This skill writes three kinds of spec, and
**you propose which from what the grilling defined, with a one-line reason; the user confirms or overrides.**
The
lines that decide it: a **chore** is code work no end user sees — tooling, CI,
dependency bumps, internal refactors. An **issue** is work with
**no code change at all** — in-app configuration, a data fix, a support task —
written as a spec of manual steps so there is a record and a history.
Everything user-facing that changes code is a **feature**. So the proposal
reads like *"no user-visible surface → chore"*, *"no code change, manual
steps → issue"* or *"adds an endpoint users call → feature"*.

The kind is recorded twice, and both follow from the answer: the folder prefix
(`feat-` / `chore-` / `issue-`) and the `> **Type:**` header
(`Feature` / `Chore` / `Issue`). A chore
also defaults its `Gating:` to `none: not user-facing` (only when gating is
configured — offer the default, let the user override it like any other
answer), and its commits default to `chore`/`refactor`/`ci` types with no
`Release-Note:` (see `.claude/rules/spec-format.md`). An issue defaults its
`Gating:` to `none: no code`, and its commits to `docs` with no
`Release-Note:` — its phases are manual steps, not code (written under each
phase's `## Manual steps`), though `/spec-start`
still gives it a worktree, because the document needs one and the history is
the point.

**And when the grilling describes several specs and their order, it is an epic.**
An **epic** is a spec of specs: it records why a group of specs belongs together
and how many may run at once, and holds no phases of its own — its progress is
its members'. Signals: the work is plainly more than one spec, the user is
sequencing them ("this has to land before that"), or two of them would edit the
same files. Propose it as *"several specs with an order between them → epic"*,
and on a yes write the epic **and** each member as its own spec — the epic is
not a container for their phases (see **Writing an epic** below).

There is no `/spec-chore`, `/spec-issue` or epic-writing door and none should be added (`/spec-epic` reads an epic's status; it writes nothing): one entry
point, one grill, and the kind is an output of understanding the work rather
than a door the user must pick before describing it. The kinds with their own
doors — bug, hotfix, and the **incident**, an outage or degradation of a live
service that needs a different grill and starts mid-flight — are the watch's
business above: when the grilling uncovers one, hand off to **`/spec-bug`**,
**`/spec-hotfix`** or **`/spec-incident`** rather than writing it here, and it
is never too late to propose that — reaching this proposal with the signal
unraised is a missed watch, not a reason to write the wrong kind.

## Phase B — write the spec

This skill is for **features, chores and issues**, and the **epics** that group
them. For bugs, use `/spec-bug` (test-first, red→green); for a live outage,
`/spec-incident`.

### Write it in its own worktree

**Only when the project has per-spec isolation** (`specs/.core/env.config.json`
present). Without it there is no worktree to make and this section does not
apply — write the folder where you are standing, exactly as before.

**Provision before you write, not after.** Grilling put nothing on disk and the
spec's name is settled by the time Phase A ends, so this is the one moment where
a worktree costs nothing to obtain and everything is still ahead of it:

```
skitterspec spec-env up <name> --docs
```

With a product chosen (Phase A item 12), pass it: `spec-env up <name> --docs
--product <key>`. The engine refuses a name another product already holds
(spec names are unique across products), and prints `write to:
<specsDir>/backlog/<name>/` — the folder to create below, in place of
`specs/backlog/<name>/`. Relay a refusal and go back to naming; never write a
second folder of the same name in another product.

Run the commands it prints under `to provision, run:`, and the
`skitterspec spec-env bootstrap <name> --docs` under `then, run:` where there is
one (it seeds the gitignored files, nothing more). Then move this session into
the worktree with a plain `cd` — the Bash working directory persists between
calls, so from here on the spec is written on its own branch. Confirm the move landed rather than
reading silence as success (`.claude/rules/negative-checks.md` rule 1):
`skitterspec spec-env resolve` with no argument must name this spec. If it does
not, say so and write the spec where you are standing instead; a spec in the
wrong tree is worse than a spec with no worktree.

**`--docs` is what makes this cheap.** It skips the `setup` commands —
everything whose only purpose is making a tree *runnable* — so
provisioning a worktree to write markdown in is a `git worktree add` and nothing
else. `/spec-start` re-runs `up` over the same worktree without the flag, and the
setup runs then, at the first moment the tree is used for code.

**Why the base branch is no longer where this happens.** the base branch is where work
**lands**, not where it happens. Authoring on it meant the spec sat uncommitted
there for as long as Phase C2's page went unanswered — which is unbounded by
design, because a reader walking away from a diff is the normal case — and a
release could not be cut through it. The verdict lands the spec instead, so
The base branch gains it as one commit and is never dirty on the way.

**A spec written in ANOTHER spec's worktree is still the mistake it always was**,
and this section does not soften that. It physically lives on that branch: not on
The base branch until that spec lands, invisible to anyone listing `specs/backlog/`
meanwhile, and cancelled along with its host. Committing it there also mis-stamps
the ticket trailer, which is resolved from the branch (see
`.claude/rules/commit-trailers.md`, installed with a ticketing provider). The
difference is whose worktree: **its own** is now the normal path, and someone
else's is the accident.

So if Phase A ran inside another spec's worktree — most likely because a design
question came up part-way through implementing it — the provision above is the
fix rather than something to warn about: it moves the session out of that tree
and into this spec's own. Where isolation is off and there is no worktree to
move to, **warn, don't refuse**, and say the trailer for that commit wants
`spec-sync ref <new-spec-name>` rather than the bare form.

- **Every spec is a folder** — never a bare file, even for a one-line change:
  `specs/backlog/feat-<kebab-name>/`. Create it with `mkdir -p`. With a product
  chosen, it is the `write to:` folder `up` printed
  (`<specsDir>/backlog/<name>/`), and the folder may not exist yet — `mkdir -p`
  creates it.
- The entry point is **always `00-overview.md`** — the index/dashboard for the
  spec. It holds the header block, Problem, Decisions, Solution overview, the
  **phase index** (a table linking to each phase file), Open questions, State
  log, and Changelog. It does **not** hold the per-phase task lists.
- **Each phase is its own file** — `01-<phase-slug>.md`, `02-<phase-slug>.md`, …
  numbered in execution order; the slug is a short kebab description of the phase
  goal (e.g. `01-data-model.md`, `02-api-endpoints.md`). The phase file holds
  that phase's goal, its task checkboxes (tests included), and any phase-specific
  notes. **Even a single-phase spec gets `01-….md`** — never lump phase tasks
  into `00-overview.md`. This keeps each phase easy to dive into on its own.
- Choose a short kebab-case name and **prefix it with the kind** — `feat-` for
  a feature, `chore-` for a chore, `issue-` for an issue, `epic-` for an epic
  (the bug counterpart uses `bug-`, the incident one `incident-`).

<!-- seam:spec-status-owner -->

Use this template (keep it **as concise as possible** — no filler, no restating
the codebase, link rather than duplicate):

```markdown
# <Feature title>

> **Type:** <Feature, Chore or Issue — the kind proposed after Phase A>
> **Name:** <feat-, chore- or issue-><kebab-name> (the spec folder name — the handle you paste into `/spec-start`)
> **Status:** Ready — not started
> **Author:** <git user.name — `git config user.name`>
> **Developer:** —
> **Raised:** <YYYY-MM-DD (today)>
> **Area:** <comma-separated files/modules this touches>
> **Product:** <the product key — only when Phase A item 12 asked (two or more
> products). It matches the folder the spec is written in. Omit the line
> entirely otherwise>
> **Run:** <auto or supervised — only when it differs from the project's
> `auto.default` (Phase A item 11). Omit the line entirely otherwise>
> **Incident:** <incident-<name> — only when this spec is a fix for an open
> incident spec; the next push links the two as related on the tracker, and
> `/spec-complete` on the incident counts this spec among its fixes. Omit the
> line entirely otherwise>
> **Epic:** <epic-<name> — only when this spec is a member of an epic. Omit the
> line entirely otherwise>
> **Waits on:** <what must land first: `<spec>` (that spec complete) or
> `<spec> phase N` (that phase ✅ on the base branch), comma-separated, or
> `none`. Only on an epic member; a wait may name a spec outside the epic>
> **Gating:** <flag name — or "none: <one-line reason>". Only when release gating
> is configured; omit the line entirely otherwise. A chore defaults to
> "none: not user-facing". An empty value or a bare
> "none" is not a valid outcome — see Phase A item 9>

## Summary

<1–3 sentences: what the work delivers, for someone who will never open the
spec — no phase breakdown, no implementation detail. With a ticketing provider
in summary mode this is what the ticket leads with.>

## Problem

<2–6 sentences: what's wrong/missing and why it matters. No fluff.>

## Acceptance criteria

- <an observable check, from Phase A item 2 — one per line, ending with its proof: (proven by `<test or command>`)>

## Decisions

<Numbered, confirmed decisions from Phase A. Each: the choice + one-line why,
and the rejected alternative when it sharpens the choice. This is the heart of
the spec — be specific.>

## Solution overview

<Short prose or bullets describing the chosen shape end-to-end. Optional small
schema/grammar/output snippets where they remove ambiguity.>

## Impact

<!-- seam:impact-map-guidance -->

| Surface | Change | Detail |
|---------|--------|--------|
| <e.g. Endpoint> | add | <e.g. POST /orders> |
| <e.g. DB> | update | <e.g. orders (+status col)> |

<_No external surface changes — internal refactor only._ — use this line in
place of the table when the spec touches no external surface.>

## Phases

Each phase lives in its own file in this folder. Status: ⬜ not started ·
🔄 in progress · ✅ done · ➖ cancelled.

| # | Phase | Status | File |
|---|-------|--------|------|
| 1 | <goal> | ⬜ | [01-<phase-slug>.md](01-<phase-slug>.md) |
| 2 | <goal> | ⬜ | [02-<phase-slug>.md](02-<phase-slug>.md) |

## Open questions

- [ ] <anything deferred — or "None">

## State log

| Date | Status | Folder | By |
|------|--------|--------|----|
| <YYYY-MM-DD> | Ready | backlog | <author> |

## Changelog

- <YYYY-MM-DD> — Spec created.
```

Then create **one file per phase** (`01-<phase-slug>.md`, `02-…`, in execution
order). Each phase file uses this template:

````markdown
# Phase 1 — <goal> ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started
> **Blocked on:** <only when this phase waits on something outside the repo
> (Phase A item 10) — an optional kind ("release:", "deploy:", "manual:"),
> the condition, then one bracket of "until YYYY-MM-DD", "after Nd" and
> "check YYYY-MM-DD" where they apply. Omit the line entirely otherwise.
> A wait on another repo's spec (Phase A item 5) is written
> "release: <repo>/<spec> phase N"; a wait on another epic member in this
> repo is that spec's "Waits on:" header, never a Blocked on: line>
> **Proven by:** <only under a Blocked on: line — what shows the wait is over>

**Goal:** <one line — what this phase delivers and how it's proven>.

## Tasks

- [ ] <clear, verb-first task>
- [ ] <clear, verb-first task>
- [ ] Add/extend tests covering this phase; run the project's typecheck and
      test commands (see `.claude/rules/spec-planning.md`) — green before the
      phase is done.

## Self-checks

- [ ] <a live check the run does itself — omit the section when there are none>

  ```sh
  <one shell script, run from the worktree>
  ```

  - Expect: <`prints <text>`, `json <path> = <value>` or `exit <n>`>

## Manual steps

- [ ] <a step only a person can do — omit the section when there are none>
  - Where: <where it is done: Prod database, Azure portal › Logs, any terminal>
  - Why a person: <what the run cannot do: eyes on a device, a secret, a guard, a judgement>
  - Blocks: <phase N — only when a later phase cannot be built until this is done. Omit otherwise>

  ```sql
  <its script, when it has one: sql, kql, sh, …>
  ```

  - Result: <what a good result looks like — only when one is wanted back>

## Proof

**Hypothesis:** <what should be true once this is deployed — omit the
section when nothing is proven after a deploy>
**Query:** `<queries/name.kql — a file in the repo>`
**Expected:** <the result that would confirm it, with the before value>
**Actual:** —
**Evidence:** —

```sh
<the command that runs the query: az, psql, curl, …>
```

- [ ] Passed

## Notes

<Phase-specific decisions, gotchas, or context. Delete if empty.>
````

**A live check the run can do itself goes under `## Self-checks`.** Before
writing any manual step, ask whether the run could do it: a CLI call, an HTTP
request, starting or stopping something it started. If it could, it is a
self-check: one `sh` script and an `- Expect:` line. `/spec-next` runs it with
`skitterspec spec-env selfcheck`, and a failing one is red like a failing
test. Prefer `prints` or `json` to `exit 0`: a command that does not exist yet
can still exit 0. Never write `pkill` or `killall` in one; the engine will not
run it.

**A check made after a deploy goes under `## Proof`.** `/spec-next` runs the
command, writes `Actual` and saves the output under `evidence/`; only a person
ticks `Passed`, and the phase is not done until they do. Leave the section out
when a phase has no such check.

**Steps only a person can do go under `## Manual steps`, never among the tasks.**
That covers SQL on Prod or Demo, a KQL query, a shell command on a
host, or a check in a UI. Each step is a checkbox, and each script is a fenced
block under its step, never inline code. While a step is open, the ticketing
provider puts it on the phase's ticket and its parent, so the people who look
at tickets see the script as a copyable block. An **Issue** spec's steps all go
there. Leave out the section when a phase has no such step. The format is in
`.claude/rules/spec-format.md`.

**Every manual step says why it needs a person.** Write `- Why a person:`
under it. If you cannot name a reason, the run can do it, and it belongs under
`## Self-checks`. An auto run does not stop at a manual step: it commits the
phase and lists every open step once, at the run's end. Write `- Blocks: phase
N` only where phase N truly cannot be built until the step is done.

**Ask each step for where, what and the expected result.** Write a `- Where:`
bullet when it is not obvious, and a `- Result:` bullet under each script whose output
should come back, saying what a good one looks like. The spec's page shows a
box under that script, so the reader can send the result from a phone. A step
with no `Result:` is only done or not.

Keep the `00-overview.md` phase index and the phase files in sync: the index row
is the one-line summary + status; the phase file is the detail.

### Writing an epic

An epic is `specs/backlog/epic-<name>/00-overview.md` and nothing else —
**no phase files**, and it is the one kind for which that is valid. Its overview takes
the template above with `> **Type:** Epic`, an optional `> **Lanes:** N` (how
many members may be in flight at once), and in place of `## Phases` a line saying
its progress is its members'. Its Decisions are the place to record **why** the
order is what it is.

The order itself is **not** written in the epic. Each member is an ordinary spec
of its own kind, written with this skill, carrying `> **Epic:** epic-<name>`
and its `> **Waits on:**` — so a member read alone says what it waits for, and
the epic can never disagree with its members about it. Write the epic first,
then each member; a member's `Area:` is what later tells two members apart as
safe or unsafe to run at once, so be specific there.

The **State log** is the audit trail of folder/status transitions — every
lifecycle skill (`/spec-start`, `/spec-complete`, `/spec-cancel`) appends one row
when it moves the spec. The **Changelog** is for decisions and course-corrections
only — keep the two separate.

Rules for the spec body:

- **Every phase is independently shippable and ends with tests.** A phase is
  not "done" until its tests are written and the suite is green. Bake a test
  task into each phase — never a separate "testing phase" at the end only.
- **Tasks are checkboxes** (`- [ ]`), clear, verb-first, and granular enough to
  finish in one session. They live in the **phase files**, not the overview. Use
  `⬜`/`🔄`/`✅`/`➖` on each phase-file heading and mirror it in the `00-overview.md`
  phase index.
- **Honour project conventions** when writing tasks — reference the relevant
  `.claude/rules/*.md` rather than re-explaining them.
-
  **The `## Impact` table is derived from Phase A items 3 (Affected areas) & 5 (Data/API impact)**
  — a structured place to record what those already surface, not new grilling.
  It is the scannable substitute for spelling impact out in prose: name the
  surfaces (endpoints, schemas, DB tables, domain objects, routes, business
  rules) instead of describing them, keep `Detail` terse, and let it — not
  paragraphs — carry the blast radius. It complements the `Area:` header
  (files) by naming behavioural surfaces.
- **Changelog** is mandatory and lives in the spec. Every later decision or
  course-correction gets a dated one-line entry. Convert relative dates to
  absolute.
- **`## Summary` and `## Acceptance criteria` are the ticket-facing pair.**
  Write them for a reader on the board, not the one building it: the summary
  says what the work delivers, each criterion is something a person can check.
  A ticketing provider in summary mode projects exactly these (plus the
  Impact table's surfaces, Gating and progress) and nothing else.
- Keep it tight. If a section adds no information, delete it.

## Phase C — finish up

Decide the status: **`Ready`** in `backlog` when grilling in Phase A resolved the
open questions, `Draft` when you deliberately left some unresolved. Either way
the next step is `/spec-start`. The Report section below is where all of that
reaches the user — do not narrate it here as well.

## Phase C2 — render the spec, then wait for the verdict

**Only when the project has per-spec isolation** (`specs/.core/env.config.json`
present). Without it there is no page and this phase does not exist — skip it in
silence rather than explaining an absence.

A spec is the one artefact whose whole purpose is to be
**read before work begins**, and until now it was the only one with no reading
surface: `/spec`
finished, the spec sat uncommitted, and `/spec-start` had to point that out and
commit it as a side effect of provisioning. So this phase ends where every other
phase of the lifecycle ends — on a page, in a verdict.

```
skitterspec spec-env review <spec> --docs --buttons authoring
```

`--docs` reads the spec's own documents from the tree you are standing in, which
after Phase B is **this spec's own worktree**. It renders
**this spec's documents and nobody else's**: the `owned` half of
`spec-env stage` is what supplies the file set, and it stays load-bearing even
now that the tree holds one spec — a project's `spec.companionPaths` and a
hand-edited `specs/.core/` both land in the same tree, and only the spec's own
documents belong under this verdict.

**This is free.** The engine reads git and splices text into a template; the
diff never passes through you.

**Never pass `--run-reviewers` here.** A spec is prose, and the reviewers
`review.reviewers` names read code — spending a rate-limited review on a
paragraph buys nothing. The engine refuses it on a `--docs` render whatever this
skill asks for, so this is a note about intent rather than a guard you are
holding: do not add the flag on the assumption that it was an oversight.

**Render nothing when nothing was written.** A `⏸` run — grilling that never
reached a shared understanding — has no spec to show, and must not ask for a
verdict on one.

**Arm nothing.** There is no `spec-env review arm` in this path, and that is a
decision rather than an omission: the gate asserts that *a phase which ended*
owes an answer, and a backlog spec owes no phase. A `/spec` run must leave
`spec-env review gate --check` exiting 0.

**And walking away from this page now costs nobody anything**, which is a
stronger reason than the one that used to sit here. It read *"the spec is simply
still uncommitted, which `/spec-start` already handles"* — true, and a
concession: an uncommitted spec meant a dirty base branch, which is everyone's
problem, so "arm nothing" was tolerating a mess rather than describing a clean
state. Since Phase B the unanswered spec sits on its own branch in its own
worktree, where it is in nothing's way: no release is blocked, no other spec has
to replay over it, and it is still exactly where it was tomorrow morning.

### The two endings this page offers

`--buttons authoring` offers `Commit & Start` and `Commit` in place of the
committing pair, because "commit and build the next phase" is meaningless for a
spec with no phase in flight.

- **`commit-start`** — hand off to `review.commitWith` (`/commit` by default),
  passing the pathspec the render reported on `docs.paths`; **land it** (below);
  then **keep the worktree** and run **`/spec-start <name>`**, and let it finish.
  `/spec-start` carries straight on into `/spec-next`, so the run ends on
  **phase 1's review page**, with nothing asked between the press and that page.
  It never completes or tears anything down, exactly as `commit-continue` stops
  after `/spec-next`. This is the `commit && /spec-start` that was typed by hand.
- **`commit`** — the same commit and the same land, then
  **tear the worktree down** and finish. The spec stays `Ready` in `backlog` —
  on the base branch, where anyone can see it — ready for a `/spec-start`
  whenever it is wanted.

**Both committing verdicts land, and that is what keeps the backlog findable.**
`ls specs/backlog/` is how specs are found, and a folder bucket is only the truth
on the branch you are standing on — so a spec left on its own branch would be
invisible to everyone, including the next `/spec` run. The commit goes on the
branch and then the branch goes onto the base:

**Unless `land.specDocs` is `"branch"`** — set so in `env.config.json`, or
left unset in a project with a ticketing provider configured (its config file
under `specs/.core/`), where it is the default because the tracker already is
the backlog. It is the lane where the spec document rides its feature branch
and lands with the work. There both verdicts commit on the branch and
**touch no base at all**; `commit-start` carries into `/spec-start` over the
same worktree exactly as ever, and plain `commit` keeps the branch AND the
worktree, because they are the document's working copy. What the lane does
instead of landing is **publish the branch**, because an unpushed spec branch
is on one machine and nowhere else — the ticket's summary cannot rebuild it.

**The same command answers both lanes; you do not choose between them:**

```
skitterspec spec-env integrate <name> --docs
```

Under `"trunk"` it prints the ordinary land, unchanged. Under `"branch"` it
says `spec docs ride the branch` and plans one push of the spec's branch,
consent-gated like every push in this workflow: already on the remote at HEAD
is honoured and runs nothing; otherwise it holds the push.
**Do not ask, and do not run it** — a suggestion is not a question.
Report `Landed` as `not pushed`, with the held command it printed beside it as
the way to publish, so it sits in the table for the reader to take or leave. A
question here interrupted the end of an authoring run for something that can
wait until the reader chooses to. Already on the remote reports
`pushed <remote>/<branch>`. A clone with no such remote prints that the branch
stays local; report that as the `Landed` row.

Say the trade in the report's `Notes`: the backlog is found through the
tracker listing (or the spec branches), not `ls specs/backlog/` on base. Under
`"trunk"` everything below applies unchanged.

Under `"trunk"` it plans a rebase onto the base branch in the worktree, then a
`merge --ff-only` in the primary checkout — run the commands it prints. It
refuses on a dirty tree, which is correct here: the commit ran first, so anything
still uncommitted at this point is not this spec's and the land must not proceed.

**Do not run its after-land section.** Where the plan ends with
`then, in the primary checkout (<path>), run:`, those are the project's
`afterLand` commands — a data migration, an install — and they exist for code
that landed. This land is documents only, so it changes nothing they would
catch up on; `/spec-complete`, `/spec-land` and `/no-spec` run them.

**If the rebase conflicts, stop and say so.** It is unlikely on a
documents-only branch and not impossible — two specs authored at once can both
touch `specs/.core/`. Run `git rebase --abort`, leave the commit sitting on the
branch, and report `❌` with the conflict: there is a standing worktree to clear,
which is what separates `❌` from `⏸`. Never resolve someone else's conflict to
get the land through.

**The worktree lifetime follows the verdict, and the asymmetry is deliberate.**
`commit-start` keeps it because you are carrying straight on, and `/spec-start`
re-runs `up` and `bootstrap` over it without `--docs`, which is where the setup commands
Phase B skipped finally run. Plain `commit` tears it down with
`skitterspec spec-env down <name>`, because a spec parked in the backlog should
hold no worktree and no `node_modules`; `/spec-start` provisions from scratch
whenever it is wanted. Always-keep would leave five backlog specs holding five
checkouts, and always-teardown would have `commit-start` re-provision seconds
after destroying the tree it needed.
- **`changes`** — work the notes into the spec, record a resolution for each one
  so the next render shows it struck through with what changed, then
  **re-render, and wait again**. The reader is still holding a decision, so
  ending the turn and
  making them type `/spec-diff` would reopen the loop this exists to close.
- **`discuss`** — report and talk. Claim nothing, change nothing.

**Take the pathspec from the render, not from the tree.** A checkout is shared,
so the set of this spec's uncommitted documents can differ between the render and
the verdict — and the reader's conclusion is about what the page showed them.

### Then wait for it

**The wait is a command. Do not write one.**

1. **Note the moment you start waiting**, as an ISO timestamp. That instant is
   the whole scope of what you may claim.
2. **Run the engine's wait, and end your turn** — under the harness's
   persistent watch primitive where one exists, else in the background
   (`.claude/skills/spec-diff/review-wait.md` carries the preference):

   ```
   skitterspec spec-env review wait <spec> --since <the timestamp>
   ```

   It takes no timeout unless you pass one, and you must not pass one: a reader
   who walks away from a spec is the normal case, and a bounded watch once lost a
   verdict to a lunch break.
3. **On waking, let the engine pick:**

**A watch that dies is re-armed on the same window**, silently and bounded by
the age of that window — `.claude/skills/spec-diff/review-wait.md` carries the contract,
including when to stop, what the banner says instead, and when the
engine's `re-show:` brings the banner back. Do not restate it here.

   ```
   skitterspec spec-env review <spec> --docs --claim-since <the timestamp> --json
   ```

   It claims the one pass that arrived inside the window, acts on nothing when
   none did, and refuses to choose when two did.
4. **Route on the verdict** as above.

**Where the page is `file://`** — the engine could not serve — there is no server
to POST to, so the pass is copied and pasted and the reader's next message is
what carries it. **Do not start a watch that cannot fire**: a wait on the pending
store would spin forever while the report underneath it claimed to be holding,
which is the exact failure `.claude/skills/spec-diff/review-wait.md` guards against. The wait is
the turn ending, and the banner says so.

Relay the engine's **stack** — the `local:`, `network:` and `remote:` lines, all
three, in that order — never the bare `page:` path. `.claude/skills/spec-diff/review-wait.md`
carries the shape and why every tier is named rather than one being chosen.

## Phase D — record the gating decision (only if configured)

**Only when `specs/.core/gating.config.json` exists.** Make sure the
`> **Gating:**` header carries the Phase A item 9 answer — a flag name, or
`none: <reason>` using the config's `default` wording if it sets one. Nothing is
provisioned or enforced by this: the header exists so the decision is
**on the record and reviewable**, and `skitterspec gating check` reports a spec that has
none. It never blocks. If the config is absent, do not write the line at all.

## Phase E — link to a ticketing provider (only if one is installed)

**Only when a ticketing provider is installed and configured** (it ships the
`/spec-push` · `/spec-status` skills and a provider config under
`specs/.core/`). If none is present, skip this phase entirely — the spec stays
local-only and `/spec` behaves exactly as above. When a provider is present, link
the spec to the tracker after writing it, so status and discussion live there
while the repo stays the source of truth — follow the provider's link steps
below (nothing to do here without one).

<!-- seam:spec-tracker-link -->

<!-- seam:spec-project-picker -->

## Report

End with the block defined in `.claude/rules/spec-reports.md`. That file carries
the shape; this section carries only what is specific here.

**Verdicts**

- `✅` — a `Ready` spec is written to `specs/backlog/<name>/`.
- `⚠️` — written as `Draft`; open questions were deliberately left. Name them.
- `❌` — the spec was committed and the land failed part-way: the rebase
  conflicted, or the fast-forward was refused. There is a standing worktree and a
  branch to deal with, so say where both are.
- `⏸` — grilling did not reach a shared understanding, so nothing was written.
  That is the skill working: a spec written over an unresolved requirement is
  the outcome Phase A exists to prevent.

**Fields:** `Tracker` · `Spec` · `Built` · `Landed` · `Worktree` · `Follow-ups` ·
`Next`

`Built` is the spec's path and phase count; `Spec` is its status and bucket;
`Tracker` appears only when a provider is installed and linked it.

**After `commit-start`, emit no block here.** The run carried on through
`/spec-start` into `/spec-next`, and that skill's block is the only one: it
reports phase 1. Add this run's landing to its `Notes`.

`Landed` and `Worktree` belong to the **verdict** half of the run and appear
only once one has been acted on — a run that is still waiting on the page has
neither. `Landed` says the base branch fast-forwarded and to what; `Worktree`
says kept (on `commit-start`) or removed (on `commit`), with the path. Neither
appears where isolation is off: nothing was provisioned and nothing was landed.

**`Next` depends on whether Phase C2 rendered a page.** Where it did, the run is
waiting on a verdict, so the block **omits the `Review` row** and ends on the
banner defined in `.claude/skills/spec-diff/review-wait.md` — counts, the tier stack, and
this page's two exits:

---

## ⏸ Review ready — &lt;N&gt; files, +&lt;a&gt; −&lt;d&gt;

- **local** — &lt;the `local:` URL&gt;
- **network** — &lt;the `network:` URL, or off with the command that turns it on&gt;
- **remote** — &lt;the `remote:` tailnet URL, or what that line says when there is none&gt;

I'm holding here until you send a verdict — the wait covers &lt;the tiers the engine's `covers` names&gt;.

`Commit & Start` puts it in flight and builds phase 1 · `Commit` keeps it for later

---

There `Next` names the page rather than a command, because the button is what
carries the work on.

**Neither exit leaves the spec anywhere awkward**, and the banner does not
explain that — the whole point of Phase B is that there is nothing to warn
about. Both buttons commit and land, so either way the spec reaches the base
branch as one commit; the only difference is whether the worktree stays.

Where no page was rendered — isolation is not configured, or nothing was
written — `Next` is `/spec-start <name>`, with the name spelled the way it must
be typed.

**A spec written without a page is still uncommitted**, so that `Next` relies on
`/spec-start` committing the spec when it is all that is uncommitted. Say
`/commit, then /spec-start <name>` when anything else is uncommitted too, or the
row sends the reader to a refusal.

**`Follow-ups` is almost always `none` here.** This skill's whole job is to
capture work, so anything it surfaced belongs in the spec it just wrote rather
than in a follow-up line beneath it.
