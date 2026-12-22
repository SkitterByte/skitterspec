# Design brief: the control surface for a fleet of AI coding agents

## What I need from you

Design, from scratch, the one place a developer goes to run and supervise AI
coding agents working across several software projects on their machine. A
version already exists. Ignore it: I am describing what the product has to do,
not how anything looks now. Don't keep any current screen, grouping, label or
layout because you think it might already exist. Work out the information
architecture, the primary views and the interaction model from the jobs below.

Deliver:

1. An information architecture: the views, what each one is for, and how a
   person moves between them.
2. Key screens at desktop width first, for the situations in "A day" and
   "When something looks wrong" below, then the same situations at phone width
   (375px).
3. Every state each screen can be in, including empty, loading, stale, "cannot
   tell" and failed. These matter as much as the happy path.
4. A short rationale for the big decisions: what you put first, and why.

## The product in one paragraph

A developer writes a **spec** (a written plan for a feature, bug fix or chore)
together with an AI agent. The spec is split into **phases**. An agent then
builds the phases one at a time, each on its own isolated branch, with tests,
and commits each phase. The developer can review every phase, or let the agent
**run autonomously** through all of them and review only twice: the spec at the
start and the finished pull request at the end. Several specs run at once across
several projects, so there are several agents. The developer mostly runs this
at their desk, on a large screen beside their editor and terminals, and
sometimes checks in from a phone when they're away. This product is how they
see what is happening, answer
what the agents need, start new work and notice when something has gone wrong,
without opening a terminal.

## The core idea the design must serve

**The person's attention is the scarce resource.** A working agent should be
left alone. The design succeeds when the developer can open it, see at once
whether anything needs them, deal with that in as few taps as possible, and
close it again, confident that nothing is silently stuck. It fails when it makes
them watch agents work, hunt across projects, or remember what was waiting on
what.

## The things in the world

- **Machine.** One laptop or desktop (sometimes a VM). Everything runs here. A
  person may own more than one machine, and each has its own set of projects.
- **Project.** A code repository. A machine has several, usually 2–10.
- **Spec.** A unit of work in a project. Kinds: feature, chore, bug, hotfix,
  incident. Its lifecycle: idea → written → ready → in progress → complete, or
  cancelled at any point. Several specs can belong to one larger **epic**, where
  some members wait on others.
- **Phase.** One step of a spec. It ends either on a review page waiting for a
  human verdict (supervised), or committed automatically (autonomous).
- **Agent.** An AI coding session working on a spec. There are two kinds:
  - *Hosted*: started by this product on the person's behalf, headless, with up
    to about 3 per project at once and more queued behind them. When it needs
    the person, it pauses with no time limit and continues as soon as they
    answer.
  - *Terminal*: a session the developer opened themselves. The product can see
    it, and can wake it only if that session is set up to listen.
- **Idea.** A one-line thought captured for later, not yet a spec. It can be
  turned into a spec with one action, which starts an agent that interviews the
  person to write it.
- **Wait.** A spec, or one of its phases, deliberately paused on something
  outside the code: a release, a deploy, N days of production data, a question
  for a colleague, another repo's work. A wait can carry a date ("check on
  12 Dec", "5 days after the deploy") and a statement of what evidence ends it.
- **Review.** What a finished phase produces: the code changes, test results, a
  summary, and optionally findings from automated reviewer agents. Findings can
  be blocking (correctness, security, "doesn't meet the spec") or advisory.
- **Plan limits.** The AI subscription has rolling usage windows (5 hours and
  7 days). Running several agents uses them up faster. Each agent also has a
  context window that fills up as it works.
- **Canary.** A periodic self-test that proves the whole loop still works on
  this machine: start an agent, have it do a trivial task, see it commit.

## What a person needs to do

Grouped by intent, not by screen.

### 1. Find out whether anything needs me, across everything

The most important job. Things that can be waiting on a human:

- A **phase verdict**: approve and commit, approve and carry on to the next
  phase, send it back with notes, or discuss first.
- A **new spec** waiting for its one careful read, then "commit it and start
  building".
- A **question** an agent asked mid-work (a design decision, an ambiguity).
- A **permission request**: an agent wants to do something outside what it is
  allowed to do alone (edit outside its own workspace, push code).
- **Manual steps** only a human can do (configure something in a third-party
  console, run a script against production), with the exact commands to copy.
- A **proof to sign off**: after a deploy, the agent gathered evidence (query
  output, metrics) and a human must judge whether it passed. Only a human may
  mark it passed.
- A **wait that has come due**: "it's the date you said to check on the vendor's
  release. Has it happened?" The answers are yes (resume), not yet (ask me again
  later, on a date I choose), or stop asking.
- A **finished spec** ready to open as a pull request, or to merge and close.
- A **stopped run**: an autonomous run halted on red tests it couldn't fix, a
  failed self-check, an unresolved blocking review finding, or a decision the
  spec left open.
- An **answer that went nowhere**: the person replied, but the agent that asked
  is gone or busy, so the answer is sitting undelivered.

These come from every project. The person needs them in one place, the
longest-waiting first, and each one should lead straight to the single thing to
do about it.

### 2. Act on it, without going to a terminal

- Read a phase's changes properly: changed files, the change
  in context, tests, summary, reviewer findings. Leave notes on specific lines or
  files, mark files as read, then give one verdict. While any of the person's own
  notes is unresolved, committing is not allowed: they asked for something, so
  it can't also be fine.
- Answer a question, grant or refuse a permission, tick a proof as passed.
- Work through manual steps: each step on its own, each command copyable, plus a
  run-everything option.
- Answer a due wait.
- Deal with each blocking reviewer finding before a pull request is marked
  ready: fix it, spin it off as a new spec, or dismiss it with a reason.

### 3. Start and steer work

- **Start** a ready spec, supervised or autonomous. An autonomous run ends by
  pausing, by pushing the branch, or by opening a pull request.
- **Turn an idea into a spec**: this starts the interview agent, and its
  questions come back to the person.
- Advance a spec one step: build the next phase, resume it, complete it, open its
  pull request.
- **Hand a spec to an idle terminal session** the person already has open.
- **Steer a running agent** with a free-text message ("skip the docs for now").
  A busy agent reads it after its current step, and an idle one wakes for it.
- **Pause after this phase**: let the agent finish the phase it is on, then stop
  for review. **Stop now**: halt immediately and keep all the work, uncommitted
  changes included. **Resume**, supervised or autonomous.
- Switch a spec between autonomous and supervised at any point, even mid-run.
- Park a spec on a wait, saying what it waits on and when to ask again.
- Capture a new idea in one step.

Every action that starts an agent is a fixed action ("start", "next phase",
"resume", "complete", "open pull request", "turn idea into spec"). The person
never types a prompt to start work. The only free text they send an agent is an
answer to its question or a steering message.

### 4. Check that things are running, and trust what I'm told

- See which agents are **actively working** and what each is doing right now:
  the last action and how long ago, its phase, how full its context is.
- See what is **queued** behind the concurrency limit.
- See **plan-limit usage** and when each window resets, so the person knows not
  to start new work when the limit is about to stall it.
- See **when the whole system was last proven to work** (the canary) and whether
  that check passed.
- See whether each machine is **reachable**, and when it was last heard from.
- Tell **running** apart from **in progress with nobody on it**. A spec is only
  "running" while a live agent on this machine is proven to be working it.

### 5. Understand what's waiting elsewhere

- Specs that are **parked**, each showing what it waits on and when it will next
  ask.
- Specs **not started yet**: ready, or blocked behind another spec that hasn't
  landed.
- What got **done today**, completed or cancelled.
- For an epic: how far along it is, which members can start now, which wait on
  which, and what to do next to unblock the most.

### 6. Bookend the day

- **Morning**: where each project was left on the last working day, what's still
  open, what's waiting on me, what to pick up first, and a three-line standup.
- **Evening**: what I did today across every project (what landed, what was
  explored but not kept, what is still in flight), and a three-line standup.

## A day, as the person lives it

Design for this rhythm. It is the main use case.

- **Start of day (5 min).** Bring everything up after a reboot or an update.
  Open the product from a bookmark or the home screen. Check that the system is
  healthy and see how much of the plan limit is left. Read where each project was
  left. Clear everything waiting on me, oldest first. Start at most one new run
  per project.
- **Check-ins (2–3 a day, a couple of minutes each, usually at the desk between other
  work, sometimes on a phone).** Answer
  only what needs me. Glance at what's running, and keep going unless something
  looks stuck. If the 5-hour limit is nearly gone, start nothing new.
- **End of day (5 min).** Read the recap. Park anything waiting on another
  person, saying when to ask again. Leave hosted runs running: they stop by
  themselves at their next need. A laptop that sleeps pauses them.
- **Every couple of weeks (20 min).** Check whether letting agents run with less
  review is letting more defects through. This uses records, not memory: the
  defects that escaped, the review findings that were ignored, and time spent on
  the tooling.

The rule behind all of it: **you act only on what needs you, and a run that is
working is left alone.**

## When something looks wrong

A quiet agent is usually fine: a long test suite looks just like a hang. The
person needs to tell "stuck" from "busy" without guessing, and to do the
**smallest safe thing**. Every one of these situations must be clearly
recognisable, and must say what it means and what to do:

| Situation | What it means | What the person does |
|---|---|---|
| Run ended early with work left | It stopped with phases left and asked nothing. It was already retried once automatically | Resume. If the cause was the usage limit, wait for the reset first |
| Interrupted | The machine or service restarted mid-step | Resume; it carries on in the same session |
| Queued | Concurrency limit reached | Nothing; it starts when a slot frees |
| Agent gone | Its process exited: a crash, a closed terminal, a reboot | Resume (hosted), or reopen it with a resume command (terminal) |
| Answer not delivered | The person replied but nothing was listening for it (busy, at a prompt, or no agent) | Depends on why: wait, nudge the terminal, or resume |
| Working but hasn't moved in a long time | Possibly hung, possibly a long task | Read what it's doing first; then steer it, or stop and resume |
| Context filling up | It will compact and carry on | Nothing, unless one phase keeps compacting; then pause after this phase |
| Stopped by the person | Every session on that spec is held | Resume, supervised or autonomous |
| **Cannot tell** | Something couldn't be read: another machine, a missing workspace, a VM that is off | Look, don't act. Never treat it as "nothing there" |
| Self-test failed | The whole loop is broken on this machine (logged out, an update, the limit) | Read why, fix it, run the self-test again |
| Lost connection, or old data | The live feed dropped or reading is slow | Wait a few seconds; if it persists, restart the services |
| Project looks idle | Its agent runner hasn't been started yet, which is normal until work is requested | Nothing; any action starts it |

The person should never be pushed toward destructive fixes (deleting a
workspace, resetting a branch, cancelling a spec) to make a warning go away.
Stop keeps everything.

## Principles and hard constraints

- **Honesty over tidiness.** The product has three answers, not two: yes, no
  and **cannot tell**. Never show "cannot tell" as empty, zero or fine. Never
  show old data as current: always say how fresh it is, and when it is being
  re-read. A project that couldn't be read is shown as unreadable, not left out.
- **One next action.** For any item, the person should see the one thing to do
  next, in one place, not a menu of everything possible.
- **Desktop first, phone capable.** The main use is a desktop browser, often
  left open all day in a window or on a second monitor beside the editor.
  Design for that: glanceable from the corner of the eye, dense where density
  helps (reading a review, seeing every project at once), and keyboard-friendly.
  The phone is for occasional check-ins away from the desk. Every job above must
  still be doable there at 375px, with tap targets at least 44px and no sideways
  scrolling, but the phone layout is an adaptation of the desktop one, not the
  starting point. The product can be
  added to a phone's home screen, and its icon or tab title carries a count of
  what needs the person.
- **Updates itself.** It changes live as agents work and needs change, with no
  reload. It also keeps working, read-only and acceptably, with scripts off.
- **Several projects, one machine; several machines, optionally.** A project
  with nothing happening still appears, quietly. Through an optional relay, a
  phone on any network can read the state and queue answers. When the machine is
  asleep, answers are visibly queued ("delivers when the laptop is back"), and
  the machine is shown as not seen since a time, with its items greyed rather
  than removed. The relay can send push notifications when something starts
  needing the person, and once when a machine with work in flight goes silent.
- **Access.** This machine and the person's private network get in with no
  login. Any other device on the local network logs in once with a password. A
  device that isn't logged in sees nothing about projects, specs or agents.
- **It shows and relays; it never types.** It doesn't type into the person's
  terminals and doesn't answer permission prompts by itself. Each action it
  takes is passed to a project's own service, which checks it and can refuse.
  Show refusals plainly, in the service's own words.
- **Actions are safe to repeat.** Pressing twice, or a verdict delivered late
  after things moved on, must not do the work twice. The person should see that
  it was "already handled" or "already decided elsewhere".
- **Attention costs.** Prefer plain sentences ("Every phase is done, ready for a
  pull request") to codes and counts. Reserve emphasis for what needs the
  person. A healthy, busy system should look calm.

## Out of scope for this design

- Writing or editing a spec's text (an agent and the person do that in
  conversation).
- A code editor or terminal emulator.
- Administering the AI subscription, secrets or credentials. The product never
  asks for or shows a secret.
- Project settings, beyond switching a spec between autonomous and supervised.
