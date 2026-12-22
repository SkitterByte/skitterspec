# Release Notes

What's new for users of skitterspec-github. For the full technical log see
[CHANGELOG.md](./CHANGELOG.md).

Generated from `Release-Note:` commit footers.

## 5.10.0 — 22 Dec 2026

### Hub
- **New** — The new hub works one-handed on a phone: the queue, then the item full screen, agents as cards, and manual steps one at a time.
- **New** — The hub's System page says whether you can trust what the other screens show, and every view now says plainly when data is old, still being read, or cannot be read, instead of looking empty.
- **New** — The hub's Day view shows where each project was left and what to pick up first in the morning, and what landed in the evening, each with a standup you can copy.
- **New** — You can start a spec, choosing how much to review and how the run ends, and capture a new idea straight from the hub; the Waiting view shows what is parked, ready and blocked.
- **New** — Each spec has its own page on the hub showing its phases, what comes next, how it runs, and the controls to steer, pause, stop or resume its agent.
- **New** — Running now sorts every agent into working, worth a look, and stopped, says why a run stopped in plain words, and tells you to wait for the plan's reset when it was the usage limit.
- **New** — The hub opens on one list of everything waiting on you, oldest first, with the top item already open and the next one opening as soon as you act.
- **New** — The hub has a new frame: a status strip on every screen showing how fresh the data is, the self-test and plan limits, and four views you can switch with the number keys.

### Review
- **New** — The phase review page is easier to read on a desktop: files, tests and reviewer findings sit beside the change, and the verdict bar says plainly why a phase can't be committed yet.

## 5.9.1 — 21 Dec 2026

### Canary
- **Fixed** — On Windows, the canary's stall drill now says up front that it cannot run there, instead of failing part-way through.

## 5.9.0 — 21 Dec 2026

**Highlights:**
- The relay can now send a notification to your phone when a run needs you, or when a machine goes quiet mid-run, so you no longer have to keep the hub open to notice.
- The hub and review pages now open straight away on this machine and over your tailnet, with no pairing. Another device on your network gets a login page for a password you set once with skitterspec hub password.
- While an agent works, the spec page's reply box offers Pause after this phase and Stop now, and a stopped or paused run offers Resume, from any paired device.
- Autonomous runs now have an independent reviewer: each phase is read by a fresh session before it is committed, blocking findings are fixed and re-reviewed, and the run stops and asks you when one will not clear.

### Agent
- **New** — You can stop an agent session with skitterspec agent
- **Fixed** — A session waiting in one spec's worktree is now woken by a verdict on the spec it is bound to as well, so a second spec's page no longer sits unpicked-up.
- **Fixed** — A verdict or answer sent to a spec an agent is waiting on no longer shows "Not picked up after 2m" while it is being handled.

### Canary
- **New** — The hub and every release plan now say when the whole loop was last proven by skitterspec canary run, and on which version. Set hub.canary.every (for example "24h") to have the hub run it for you.
- **New** — skitterspec canary run --drill stall and --drill host break a run on purpose, ending its session mid-turn or restarting the host at the final wait, and pass only if it recovers the way it should.
- **New** — skitterspec canary run builds a small spec end to end in a scratch project with a real hosted session and reports every state it passed through, so you can check the unattended loop still works after a change. Settings under host in env.config.json now take effect, and starting a backlog spec from the host no longer fails.
- **Fixed** — skitterspec canary run no longer hangs on a permission prompt with a real claude session, and shows each step as it happens.

### Host
- **Fixed** — A session started from the hub no longer asks on the page before writing its own scratch files.
- **Fixed** — A session started from the hub now ends once its spec is complete, instead of waiting on a review that was already answered.
- **Fixed** — A spec started from the hub no longer asks on the page for every edit its session makes.
- **Fixed** — A hosted session no longer asks on the page for every edit when its worktree sits behind a symlink, as macOS temp folders do.

### Hub
- **New** — From the hub you can now hand a spec to an idle terminal tab, which starts or resumes it on its own, and release it again from the agent's page.
- **New** — The hub and the board show the project you run from by its real name instead of "(here)", so it reads clearly on a phone.
- **New** — The hub now opens at its plain address on every device. Links no longer carry codes, there is nothing to pair, and a browser on the Mac reaching the hub by its network address is let straight in.
- **New** — The hub and review pages now open straight away on this machine and over your tailnet, with no pairing. Another device on your network gets a login page for a password you set once with skitterspec hub password.
- **New** — A review now has one place to commit it, the review page, so a pass can no longer be committed twice from two screens. The thread still takes Request changes.
- **New** — Epic pages, the day's recap and re-shown review banners now open in the hub too, so every link lands in one place.
- **New** — A review link now opens the hub on that spec, so you land where its next action is instead of on the bare review page.
- **New** — While an agent works, the spec page's reply box offers Pause after this phase and Stop now, and a stopped or paused run offers Resume, from any paired device.
- **Fixed** — A review opened in the hub keeps its Commit buttons at the foot of the page, so you can commit where you finish reading a long diff.
- **Fixed** — A spec's thread now reads like a chat: the reply box stays at the bottom of the window, with the conversation stacked above it, even when only a few messages have been sent.

### Relay
- **New** — The relay can now send a notification to your phone when a run needs you, or when a machine goes quiet mid-run, so you no longer have to keep the hub open to notice.

### Review
- **New** — A new bundled reviewer, { "use": "claude" }, has your own claude CLI read each diff in a fresh, read-only session and flag missing tasks, unproven acceptance criteria and correctness bugs on the review page.
- **Fixed** — A review's thread now offers Commit and Commit & Continue beside Request changes, so you can commit from the hub without opening the changes first.
- **Fixed** — A reviewer that could not run (missing, failed or timed out) is tried again on the next render, rather than its outcome being served from the cache for the same diff.
- **Fixed** — When a reply cannot be sent, the thread's reply box now says so in one line with the status, instead of showing a raw error page, and keeps what you typed.

### Run
- **New** — Under auto, /spec-bug and /no-spec have the reviewer read the fix before showing it, and their one page is counted as the decision to land rather than an avoidable stop.
- **New** — /spec-init now asks whether specs should run on their own by default, committing each green, reviewed phase without stopping and asking only once, at the end, whether to land.
- **New** — Autonomous runs now have an independent reviewer: each phase is read by a fresh session before it is committed, blocking findings are fixed and re-reviewed, and the run stops and asks you when one will not clear.
- **New** — In an autonomous run with a reviewer configured, a phase is no longer committed over a blocking finding or a review that did not run; set auto.gate to "off" to keep the old behaviour.

### Settings
- **New** — /spec-settings now lists update.detect, so you can see and turn off the notice that a newer skitterspec is installed.

### Skills
- **Fixed** — When a phase's manual steps can't be done until its code is committed, the spec page now asks for the Commit first and shows the steps only after it, instead of steps you can't do yet.

## 5.8.0 — 16 Dec 2026

**Highlights:** Changes made while a spec is live now land on the running copy straight away, so you no longer commit, /spec-live off and /spec-live again to see a fix or the next phase.

### Env
- **Fixed** — Forcing a teardown of work that never landed no longer ends in a failed branch delete. The branch is kept as the last copy of its commits, and the command to delete it is shown.

### Hub
- **New** — The hub's browser tab now shows how many things need you, in its title and as a badge on its icon, and updates the moment that changes. The hub is also easier to use one-handed on a phone.
- **New** — The hub now opens on one page: everything that needs you across your projects, then each project's agents and specs, each a tap from its page. Old Now, Today, Parked, Projects and Agents links still open, landing on the matching part of the new page.

### Live
- **New** — Changes made while a spec is live now land on the running copy straight away, so you no longer commit, /spec-live off and /spec-live again to see a fix or the next phase.
- **New** — While a spec is live, live status and its review page now list any migration changed since it went live, and live snapshot can save the database first so /spec-live off still restores it.
- **New** — spec-env resolve now says where a spec's work should be written, and names your main checkout while the spec is live there.

### Review
- **Fixed** — The live spec page now catches up within 15 seconds when macOS misses a file-watch event, instead of showing stale answers until something else changes.

### Steps
- **Fixed** — Manual steps now show on the spec page on Windows, where git checks specs out with CRLF line endings.

### Turn
- **Fixed** — When a phase that stopped at its manual steps comes back for its review, the spec page's thread now offers the verdict instead of showing the review as already answered.

## 5.7.0 — 16 Dec 2026

**Highlights:**
- A review link a session sends you now lets the browser that opens it answer that review, so pressing a verdict from a new browser on your phone no longer asks you to pair it at the machine. Set review.pairByLink to false to keep machine-side pairing only.
- skitterspec up brings the hub, your review server and the relay up in one go and prints every address you need, with a QR code for your phone; restart keeps every link working.
- Read and answer your hub from a phone on any network through a small relay you host yourself, with only the projects you opt in ever leaving your machine.
- You can now type a message to any agent from its page on the hub, as if typing into its terminal: a busy agent reads it after its next step, and an idle one wakes for it.

### Agent
- **Fixed** — A session that finished a spec no longer shows on the hub as working it, and its wait follows the spec it is on now.
- **Fixed** — A session that finished one spec and moved to another's worktree is woken by the new spec's verdicts, not the old one's.
- **Fixed** — A session writing a spec in its own worktree is now woken by the verdict you send from that spec's page.

### Agents
- **Fixed** — Two Claude tabs no longer end up with the same agent name after one of them sits idle for more than a day.

### Eval
- **New** — skitterspec eval run builds a sample spec end to end on claude and checks it stopped for you only where it had to, so a change to the workflow can be measured before it ships.
- **New** — skitterspec eval now counts review links handed out in place of the hub's and verdicts offered on two pages at once, and shows how each count moved since the committed baseline.
- **New** — skitterspec eval sessions counts how often your sessions stopped for you, and whether each stop was needed, so you can see how much the workflow still interrupts you.

### Host
- **New** — A hosted run that stops early with phases left is resumed once on its own, and is no longer shown as ended.

### Hub
- **New** — A run that stops early now shows as "Stopped early" on the hub, with its reason and a Resume button, instead of reading as finished.
- **New** — An agent's page answers its spec through the same reply box as the spec's thread, with no separate buttons or forms.
- **New** — In the hub a spec opens as its thread under one header, and its card in the list says who is replying and for how long.
- **New** — Opening a spec from the hub on a phone that is not paired now lets that browser answer the spec's review, with nothing to do at the machine first.
- **New** — A browser paired by a spec's review link can now answer that spec through the hub as well, without pairing at the machine.
- **New** — hub status and the review server's status now say which copy of skitterspec each is running, and flag one left running from code that was deleted or replaced.
- **New** — You can now type a message to any agent from its page on the hub, as if typing into its terminal: a busy agent reads it after its next step, and an idle one wakes for it.
- **New** — An idle agent tab now wakes on its own when you send it a message, a review verdict or an answer, with one background wait.
- **New** — You can send a message to a running agent with skitterspec agent inbox send, and it reads it after its next tool call.
- **Fixed** — Copy buttons on the spec page and the hub stay visible and working after the page updates itself, without a reload.
- **Fixed** — The hub no longer flickers or snaps an opened group shut every few seconds, and the spec page under an opened item stays scrollable while the hub updates itself.
- **Fixed** — A verdict button you have just pressed on the hub no longer comes back pressable before the page moves on.
- **Fixed** — The "Open on your phone" QR code on the hub is readable again; it showed as a grey square that a phone could not scan.

### Install
- **New** — skitterspec up brings the hub, your review server and the relay up in one go and prints every address you need, with a QR code for your phone; restart keeps every link working.
- **Fixed** — A mistyped action on spec-env hotfix, dev or main now fails with exit 1 and names the action, instead of printing usage and reporting success.

### Relay
- **New** — skitterspec relay up --local runs your phone relay on this machine in one command, building it from the installed package, opening Tailscale Funnel and pointing the hub at it; relay down undoes it and keeps your phone's pairing.
- **New** — Store your relay secret once with skitterspec relay secret set, and the hub pushes to your relay however it was started, with no variable to export first.
- **New** — Read and answer your hub from a phone on any network through a small relay you host yourself, with only the projects you opt in ever leaving your machine.

### Review
- **New** — The spec page opens its changes beside the thread, so you read the diff, mark lines and send your verdict on one screen.
- **New** — From a phone, a step that didn't work can be answered with a screenshot, which reaches the agent with your reply.
- **New** — A manual step on the spec page is answered from the reply box: Done, It didn't work with the pasted output, or Skip for now, and a step can name its own outcomes.
- **New** — The spec page's thread now reads like a chat: new messages appear below the conversation without reloading the page, and the reply box stays where it is.
- **New** — Every message you send from a spec's page now shows whether the agent has picked it up and is replying, warns you after two minutes if nothing has, and lets you queue a note while the agent works.
- **New** — A spec's page now reads as one thread: earlier turns fold away, and you answer a question or give a verdict by picking a chip in a single reply box, with a note if you like.
- **New** — A review link a session sends you now lets the browser that opens it answer that review, so pressing a verdict from a new browser on your phone no longer asks you to pair it at the machine. Set review.pairByLink to false to keep machine-side pairing only.
- **Fixed** — Pressing a verdict on a review page after the thread already answered it now says it was decided elsewhere, instead of waiting forever for a pickup that never comes.

### Run
- **New** — Live checks can now start, kill and restart a host of their own, so a drill never touches the host you are using.
- **New** — An auto run no longer stops at each manual step. It builds every phase and lists the steps only you can do once, at the end.
- **New** — A phase can now carry live checks that the run executes itself and records, so they no longer arrive as manual steps for you.
- **Fixed** — A verdict pressed after a session moved to another spec now wakes it, the final page of an unattended run no longer offers Open PR in a repo that lands on trunk, and a mistyped spec-env verb fails instead of exiting 0.

### Sandbox
- **New** — A sandbox drill can run its sessions on a stub CLI with spec-env sandbox up --claude, so it spends nothing and touches no worktree.

### Settings
- **New** — You can install one list of routine commands so a spec run in a terminal tab stops asking before each engine call, test run and commit. Pushes and guard changes still ask.

### Turn
- **Fixed** — The review page no longer hangs on "replying" after a no-spec change lands, and a one-pass bug fix can post its turn.

## 5.6.0 — 11 Dec 2026

**Highlights:** The hub no longer shows specs as running when nothing is working on them: Running now means a live Claude session or hosted agent holds the spec, and a closed tab drops off at once.

### Agent
- **New** — The hub names each agent the moment its session starts, so a tab nobody has typed in yet shows as SKS 1 rather than an id.

### Host
- **New** — skitterspec host agents and host specs show which Claude sessions are really alive and which specs they hold; a closed tab no longer counts as running.

### Hub
- **New** — Opening a spec on the hub from your phone now shows one form for its current question, on the spec's own page, laid out to fit a phone screen.
- **New** — The hub's cards now say what a spec needs from you next and how much follows, show when an agent is reading your answer, and open the spec straight at the thing to do.
- **New** — An agent's page now shows Sending the moment you press, draws each thing it needs as its own card, and keeps the verdict buttons pinned to the bottom of the screen.
- **New** — Run skitterspec hub tailnet on to open the hub from your phone at an HTTPS tailnet address with a real certificate. It leaves any other tailscale serve setup on this machine alone.
- **New** — skitterspec hub url --qr and /spec-hub now print a QR code you can scan to open the hub on your phone, and the hub page on your computer shows it under Open on your phone.
- **New** — Open the hub's link once on a phone and after that just your-mac.local:7790 opens it, or add it to your home screen for a one-tap icon.
- **New** — skitterspec hub url now prints a name you can type, such as your-mac.local or your tailnet name, with the IP below it as a fallback, so a new IP from the router no longer breaks the link.
- **New** — A spec's page now names the agent working on it and links to that agent's page, which keeps itself current. Copy buttons on a spec's steps now work over the LAN and tailnet too.
- **New** — Each agent now has its own page on the hub showing what it is working on, or every question, review and manual step it needs from you, each answerable right there.
- **New** — The hub and each spec's page now update by themselves as things change, without reloading, and never replace what you are typing. When the connection drops, a banner says when the page last heard anything.
- **New** — The hub no longer shows specs as running when nothing is working on them: Running now means a live Claude session or hosted agent holds the spec, and a closed tab drops off at once.
- **New** — A project's hub page now lists its ideas, and a paired phone can press Spec it to start a hosted /spec whose questions come to the new spec's page.
- **New** — The hub now lists every skitterspec project you have run the CLI in, including ones Claude Code has never opened.
- **New** — Answers, verdicts and step results sent from another device now need that device paired with skitterspec host pair, so a leaked page link can only read. Devices already paired keep working, and this machine needs no pairing.
- **Fixed** — Rewriting a spec's manual steps no longer leaves them showing as done, or swallows a press, because of an older press.
- **Fixed** — skitterspec hub url leads the network link with the IP again, since Android phones cannot open .local names; the name is still listed for Apple devices.
- **Fixed** — On a phone, a hub item's spec page now shows in full, so its Send and verdict buttons can be reached without opening the review page directly.

### Install
- **Fixed** — Running one provider's init or update in a project set up for a different provider is now refused, naming the right command, instead of quietly installing the wrong provider's files over it.

### Review
- **New** — After you answer on a spec's page, it shows the agent picking up your answer and replying, warns you when nobody picked it up and what to type to wake it, and moves on by itself.
- **New** — A spec that needs you now opens on the agent's turn: its message, what it needs in order, and only the current item to answer, with the spec's summary, files and history one tab away.
- **Fixed** — A manual step that asks for a result no longer also offers Done: you send what you saw, and the step is ticked once the agent passes it. A wrapped Result line now shows in full.

## 5.5.0 — 10 Dec 2026

**Highlights:**
- When a phase stops on steps only you can do, the report now shows every command right there, and one command writes a script that runs them all and marks each result to paste back.
- In agent mode the hub shows which session is on each spec, whether it is working or waiting on you and for how long, and which sessions have gone quiet, with the line that brings one back.
- skitterspec hub start gives you one page for every project on your machine, at a link you can bookmark: what needs you, what is running, what is waiting and what was done, by status or by project, with yesterday and today on a third tab.

### Board
- **New** — /spec-board now files specs not started yet under Backlog and parked specs under Parked, so Needs you lists only what is waiting on you.
- **Fixed** — A spec stopped on steps only you can do now shows under Needs you on the board and the hub, instead of as still building.

### Env
- **New** — A spec's manual steps can now be worked from its page on a phone: copy each script, send back what it printed, and press Done or Passed; the next run writes it into the spec.

### Host
- **New** — A hosted session now waits on your answer or verdict however long it takes, even across a host restart, and carries on in the same conversation.
- **New** — skitterspec host runs your own Claude Code for a spec with no terminal open, asking its questions on the spec page.

### Hub
- **New** — Pair your phone once with skitterspec host pair, then start, continue or stop a spec's agent from the hub with no terminal.
- **New** — The hub now always shows how much of your 5-hour and 7-day plan limits is used, with reset times, and how full each agent's context is.
- **New** — In agent mode, each Claude Code session now records its context fill and plan limits for the hub, without changing the statusline you already use.
- **New** — Questions an agent asks can now be answered straight from the hub, and after answering, the hub takes you to the next thing that needs you.
- **New** — A phase whose review page has nothing open on it can now be committed, or committed and continued, straight from the hub, and the hub shows whether the project took the verdict.
- **New** — The hub now lists every question a run is waiting on, with a link to answer it, and you can answer it without leaving the hub.
- **New** — In agent mode the hub shows which session is on each spec, whether it is working or waiting on you and for how long, and which sessions have gone quiet, with the line that brings one back.
- **New** — The hub's Parked page lists waits by the day they turn, each day saying how far off it is, and red once it has passed.
- **New** — A parked spec that comes due can be answered from the hub, on a phone too: carry on, ask again later, or stop asking.
- **New** — Opening a spec on the hub now shows its review page right there, and a verdict pressed on it is sent to that project.
- **New** — The hub splits a project with several products into them, and every command it shows has a Copy button.
- **New** — The hub is redrawn around four places, Now, Today, Parked and Projects, with the same card everywhere and a line to paste that starts an agent on any spec.
- **New** — The hub now has a desktop layout as well as a phone one: what needs you sits beside a detail pane and the quieter groups, and projects are a grid. Each row leads with the kind of thing it is.
- **New** — skitterspec hub start gives you one page for every project on your machine, at a link you can bookmark: what needs you, what is running, what is waiting and what was done, by status or by project, with yesterday and today on a third tab.
- **Fixed** — Opening a review in the hub on a phone now shows one Commit button and scrolls as one page, and a spec with no phases no longer reads phase 0 of 0.
- **Fixed** — Answering a question from the hub now shows your tap was taken, and tapping again no longer makes it look as if your answer was refused.
- **Fixed** — The hub's agent cards no longer show a weekday on a time from earlier the same day when the page was read yesterday.

### Review
- **New** — On a spec page's Questions tab, one Send now answers every question you filled in, your choices on other questions are no longer cleared, and new questions appear without a reload.
- **New** — A spec's page now shows how full each of its agents' context is, and warns when your 5-hour or 7-day plan limit is close to running out.
- **New** — Pressing Commit on a page that stopped for your manual steps now shows those steps straight after the commit.
- **New** — A result you send from a spec's Steps tab while a run is waiting is now read at once and judged on the page, pass or fail with a reason, and you can report a step that went wrong.
- **New** — A spec's page now has a Spec tab that shows its overview and phase files as formatted pages, with tables, task lists and copyable scripts, linked to each other.
- **New** — When a skill needs a decision part-way through a run, the question now appears on the spec's page, so you can answer it from your phone and the run carries on.
- **New** — Each spec's page now has tabs for open questions, the review, a summary and its history, and you can answer a question from the page, including on your phone.
- **New** — Skills can now put a question to you and wait for the answer, which is recorded once and never chosen between when two arrive together.
- **New** — A review verdict sent twice, or sent from a page for work that has since moved on, no longer acts twice or on the wrong
- **New** — Paste the output of a run-all manual-steps script back into /spec-next and the steps that passed are ticked for you, with the output kept as evidence and only the open steps asked about.
- **New** — A phase stopped on manual steps now shows every step and its commands on the review page and the hub, each with a Copy button, plus one command that runs them all.
- **Fixed** — Reporting that a step went wrong from a spec's page now works, and a refused answer or step no longer leads to a "not found" page when you try again.
- **Fixed** — Claiming an answer in the terminal now shows the answer straight away instead of repeating the question.
- **Fixed** — Cancelling a spec whose phase is still waiting on its review page now finishes instead of stopping part-way, and /spec-skip takes its reason with or without quotes.

### Skills
- **New** — When a phase stops for steps only you can do, the report now lists them only when you can do them right away; when something has to happen first, it ends on that one action.

### Spec Env
- **New** — When a phase stops on steps only you can do, the report now shows every command right there, and one command writes a script that runs them all and marks each result to paste back.

### Sync
- **Fixed** — Epic members linked from their own worktree are now put under their epic even when the epic's link exists only on its own branch, and a later push adds a parent that was missed.

### Title
- **New** — Set session.title to "agent" and each session gets a fixed name such as SKS 1 that no /clear or spec switch can leave stale.

## 5.4.3 — 4 Dec 2026

**Highlights:** Specs can now prove a change worked in production. Write a hypothesis, a saved query and the expected result into a phase, and /spec-next runs the query, records what came back with the evidence, and waits for you to mark it passed.

### Azure Boards
- **Fixed** — Placeholders such as <name> in a spec now reach Azure Boards intact, including in code spans, and verify reports any that go missing. Re-pushing an already mirrored spec repairs it.

### Headers
- **Fixed** — A spec that quotes a header such as Run: auto in a code example no longer takes that value; only the header block at the top of the spec is read.

### Install
- **New** — skitterspec --version now shows the commit a build came from, so two installs built from different code can be told apart at a glance.

### Park
- **Fixed** — A bare /spec-park now works out why the spec is waiting from what the session was just told or from the spec itself, and asks you for a reason only when it cannot find one.

### Review
- **New** — You can now add code reviewers that run only on your own machine, in .spec-env/env.config.local.json, without changing the config your team shares.
- **New** — When you ready a pull request, any reviewer finding marked as an error now has to be fixed, spun off or dropped with a reason first, so a serious finding can no longer slip through unread.

### Spec
- **New** — When a change crosses two services or two repos, /spec now offers a contract-first phase 1 and writes the consuming side's wait on the other repo's release in a form the board can group.
- **New** — A phase can now carry a Proof section, a hypothesis, a saved query and the result you expect. The phase stays open, and the ticket lists it as a step to do, until a person ticks Passed.
- **New** — /spec now asks for the test or command that proves each acceptance criterion, so a requirement nobody can check is caught before any code is written.

### Spec Env
- **New** — A parked spec can now say what kind of wait it is, what proves it is over, and when to ask again; spec-env resume reports whether each wait is waiting, worth asking about, or due.

### Spec Next
- **New** — Specs can now prove a change worked in production. Write a hypothesis, a saved query and the expected result into a phase, and /spec-next runs the query, records what came back with the evidence, and waits for you to mark it passed.

### Spec Park
- **New** — Parking a spec can now record what kind of wait it is, when to ask again and what proves it is over; resuming shows that proof and can start a wait's clock when the deploy it waits on goes out.

### Spec Todo
- **New** — Waits that are due, or worth asking about, now come to

### Status
- **New** — /spec-board shows every spec in flight across your projects in four groups: Needs you, Running, Waiting and Done today.
- **New** — skitterspec status no longer offers /spec-next for a parked spec; it says what the spec waits on, and --board groups your specs into Needs you, Running and Waiting.

### Sync
- **Fixed** — Retrying a push that failed part-way no longer warns that someone edited the issue on GitHub when nobody did.

### Tada
- **Fixed** — A project whose config cannot be read now shows as "cannot tell" in /spec-board, tada and todo instead of vanishing.

## 5.4.2 — 2 Dec 2026

### Title
- **Fixed** — A spec linked to an Azure Boards work item now shows its number joined to the project code in the tab title, as ERQ-1234 rather than ERQ AB#1234.
- **Fixed** — A session is no longer titled after a background task's notification; sessions already titled that way correct themselves on the next prompt.

## 5.4.1 — 2 Dec 2026

### Review
- **Fixed** — Pressing Commit & Land, Complete, Push branch or Open PR on a review page is now reported as that action, where it used to be summarised as "discuss first" and could be left uncommitted.

### Title
- **Fixed** — A session running /spec-review, /spec-resume or another spec command from the main checkout now shows that spec in its tab title, whether you named the spec or its ticket number.

## 5.4.0 — 2 Dec 2026

### Title
- **New** — A tab you name with /spec-tab, or rename by hand, inside a spec linked to a ticket now keeps the ticket's number in front of your name.
- **New** — A session working on a spec that is linked to a ticket now shows the ticket's number in its tab title, right after the project code, so a tab can be matched to the board at a glance.

## 5.3.1 — 1 Dec 2026

### Settings
- **Fixed** — On Windows, changing a team setting now names the file to commit with forward slashes, as git expects.

## 5.3.0 — 1 Dec 2026

**Highlights:** Claude can no longer read, search, edit or print your

### Commands
- **New** — /spec-commands lists every slash command, skill and CLI verb in your project with what it does and how to run it; add a word to filter it.

### Env
- **New** — Session titles without an icon now read SKS · name, and a session you rename by hand picks up your project's prefix on the next prompt.
- **New** — A session named with /spec-tab keeps your project's prefix, so it still reads as that project's in the session list; add --no-prefix for the name alone.
- **New** — A session handed back with /rename . is now titled No spec outside a spec, instead of after whatever you typed next.

### Guards
- **New** — Claude can no longer read, search, edit or print your

### Settings
- **New** — /spec-settings now shows and changes your tracker's config (GitHub, Azure Boards, Linear or Jira) and tells you whether your credential is set, without ever showing it.
- **New** — /spec-settings can now set up products (adopt, add, change a code, pick the default) and release gating, so neither needs a file edited by hand.
- **New** — Type /spec-settings in Claude Code to see every skitterspec setting with a line of help, and change one without opening a file or a console. Secrets are never shown or set there.
- **New** — skitterspec settings lists every setting with its value, where it came from and a line of help, and changes one in place. It never reads, shows or accepts a secret.

### Skills
- **New** — /spec-tab <name> names a session's tab on the prompt that runs it, and a bare /spec-tab hands it back to its default title.
- **New** — Pressing Commit & Start on a new spec's page now commits it, puts it in flight and builds phase 1 in one go.
- **New** — /spec-start now moves into the spec's worktree and builds phase 1 straight away, without asking first.

## 5.2.0 — 1 Dec 2026

**Highlights:** Type /spec-auto off to stop an autonomous run before its next commit, or /spec-auto on to let a spec build itself from the next phase; --always makes it your own default in this project.

### Env
- **New** — Passing --supervised to /spec-next now keeps the spec supervised, instead of the next /spec-next resuming the autonomous run.

### Review
- **New** — The run index page now has an Auto on/off switch, so you can stop an autonomous run from your phone before its next commit.

### Skills
- **New** — Type /spec-auto off to stop an autonomous run before its next commit, or /spec-auto on to let a spec build itself from the next phase; --always makes it your own default in this project.

## 5.1.0 — 30 Nov 2026

**Highlights:**
- After installing a new skitterspec, an open session notices on your next prompt: a local install updates itself, and a team install offers the update on its own branch.
- A repo holding several products can give each its own specs folder in specs/.core/products.json. Every lifecycle skill, command and tracker then works per product, and spec move moves a spec between them.
- Claude Code sessions now name themselves after their project, spec and phase, so the session list on your phone and on claude.ai/code shows what each one is working on. A name you set with /rename is kept until you move to another spec.

### Commands
- **New** — /spec-colour picks your project's square in session titles, and the title changes straight away, with no further prompt needed.
- **New** — /spec-ide opens the spec you are working on in your IDE, and remembers which IDE each project uses on your machine.

### Env
- **New** — Projects whose names share a beginning, like skitterspec and skitterload, now get codes that tell them apart (SKS, SKL) instead of the same letters.
- **New** — skitterspec spec-env code shows the three-letter code each of your projects and products uses in session titles, and sets this project's code for the whole team.
- **New** — Session titles now start with a three-letter code for the project, or for the product in a repo with several, such as "SKS 🔄 2/4 feat-x", in place of a coloured square. Set the code with session.code in env.config.json.
- **New** — Each project on your machine now gets its own colour in session titles, kept for good, and /spec-colour shows which squares the other projects use.
- **New** — A session that runs /spec-complete or /spec-cancel now reads as finished in the session list, so idle sessions stand out.
- **New** — Session titles now start with a coloured square for the project instead of its name, so the phone shows more of the spec. Pick a different square with skitterspec spec-env colour.
- **New** — Session titles now start with where the session is up to, such as 🔄 2/4 feat-x, so the phone's session list shows progress before the name is cut off. Rename a session to . to hand it back.
- **New** — After /clear, a session's title (and its terminal tab) goes back to naming its project and spec, instead of keeping the name of the conversation you cleared.
- **New** — After installing a new skitterspec, an open session notices on your next prompt: a local install updates itself, and a team install offers the update on its own branch.
- **New** — skitterspec spec-env ide opens a spec's worktree in your IDE, chosen per run, per project, everywhere, or detected from the terminal you work in.
- **New** — Claude Code sessions now name themselves after their project, spec and phase, so the session list on your phone and on claude.ai/code shows what each one is working on. A name you set with /rename is kept until you move to another spec.
- **Fixed** — Writing a spec no longer fails at commit in repos whose git hooks need installed tooling, such as husky: list what the hooks need under docs.seedFiles and it is linked into the spec's worktree.

### Install
- **New** — After updating, skitterspec tells you about /spec-ide and how to pick your IDE, and /spec-init now asks which one to use.

### Products
- **New** — A repo holding several products can give each its own specs folder in specs/.core/products.json. Every lifecycle skill, command and tracker then works per product, and spec move moves a spec between them.

## 5.0.0 — 27 Nov 2026

**Highlights:** Per-spec Docker stacks are gone: every spec now gets a plain worktree, and an old docker config key or Stack: worktree + docker header is ignored with a notice instead of starting a stack.

### Env
- **Action required** — /spec-connect is gone: /spec-live is now the one way to try a spec on your usual ports, and spec-env dev up runs a spec on its own ports. A leftover proxy block in env.config.json is ignored with a notice, and its host is read as live.host until you move it.
- **Action required** — Per-spec Docker stacks are gone: every spec now gets a plain worktree, and an old docker config key or Stack: worktree + docker header is ignored with a notice instead of starting a stack.

### Epic
- **Fixed** — An epic no longer counts a member that has a spec worktree but was never started as in flight, so it keeps its lane free and offers /spec-start for it instead of /spec-next.

### Hotfix
- **Fixed** — A hotfix carried onto your main branch, or onto an extra release tag, now records which hotfix commit it came from, so release tooling can match it even when the patch changed.

### Live
- **New** — A project can now let /spec-live take a branch that changes migrations: the dev database is snapshotted first and restored when the spec is handed back, so it is left as it was before.

### Review
- **Fixed** — A /no-spec branch whose name starts with epic- now gets a working review page instead of a 404.

## 4.1.0 — 27 Nov 2026

**Highlights:** You can report a skitterspec bug or feature request from any project with /spec-report-issue. Claude drafts it, shows exactly what will be shared, and opens a prefilled GitHub form for you to submit, instead of leaving a note to paste elsewhere.

### Install
- **New** — skitterspec report-issue prepares a bug report or feature request for skitterspec from any project, with your paths and project name removed, and opens a prefilled GitHub form for you to submit.
- **Fixed** — Worktrees of a local install now get your provider's own skills, such as /spec-push and /spec-status, instead of only the base ones.

### Skills
- **New** — You can report a skitterspec bug or feature request from any project with /spec-report-issue. Claude drafts it, shows exactly what will be shared, and opens a prefilled GitHub form for you to submit, instead of leaving a note to paste elsewhere.

## 4.0.0 — 26 Nov 2026

**Highlights:**
- Commands no longer say main where they mean your base branch, so they read true on master or release-branch projects. Use /spec-live off, /spec-connect off and /allow-base, and rename guards.mainIsLandingZone to guards.baseIsLandingZone in env.config.json.
- PR-based projects now have /spec-pr: it opens a draft pull request while you build and readies it once every phase is done. /spec-complete runs once, after the merge, and also recognises squash and rebase merges.
- Steps only a person can do, such as SQL on Prod, now appear on the ticket and its phase while they are open, each script as a code block you can copy. They drop off once ticked.

### Env
- **New** — When live refuses a branch because it changes migrations, it now tells you how your project reaches such a branch instead. Set live.refusedReach to worktree, pr or live-confirm; unset lists all three.
- **Fixed** — A phase cancelled in place, its heading ending in ➖, now counts as cancelled. Progress leaves it out of the total, the next action skips it, and the tracker shows it as cancelled, not backlog.

### Install
- **Fixed** — On a local install, updating skitterspec no longer leaves changed specs/.core templates in git status. Templates already committed are named with the git rm --cached command that takes them out of git.

### Review
- **Fixed** — The review page closes its tab again once Claude picks up your verdict, even when the pickup takes more than a few seconds.

### Skills
- **Action required** — Commands no longer say main where they mean your base branch, so they read true on master or release-branch projects. Use /spec-live off, /spec-connect off and /allow-base, and rename guards.mainIsLandingZone to guards.baseIsLandingZone in env.config.json.
- **Action required** — /spec-to-main is now /spec-land and lands mid-spec on trunk projects only. On PR-based projects use /spec-pr instead, which opens a draft pull request.
- **New** — PR-based projects now have /spec-pr: it opens a draft pull request while you build and readies it once every phase is done. /spec-complete runs once, after the merge, and also recognises squash and rebase merges.
- **New** — New specs write steps only a person can do under a Manual steps section, so they reach the ticket as soon as their phase starts.

### Sync
- **New** — Steps only a person can do, such as SQL on Prod, now appear on the ticket and its phase while they are open, each script as a code block you can copy. They drop off once ticked.
- **Fixed** — Pushing without an API token no longer writes a phase the parent's state: a done Task now gets its own type's state (such as Closed) instead of the story's Resolved.

## 3.2.8 — 26 Nov 2026

### Env
- **Fixed** — On Windows, where git checks files out with CRLF line endings, linked specs are now recognised as linked again. A push no longer treats one as new, and branch names, /spec-resume and the land's ticket check find the spec's ticket.

## 3.2.7 — 26 Nov 2026

### Env
- **Fixed** — Tearing down a spec after re-landing its commits by cherry-pick no longer needs --force when nothing on its branch would be lost.
- **Fixed** — Landing a spec whose branch was started on top of another spec's unfinished work now stops before anything moves, naming those commits and the spec they belong to.
- **Fixed** — Starting a spec while another is live in your main checkout no longer carries the live spec's unfinished commits onto the new branch, where landing would put them on main.
- **Fixed** — spec-env prune no longer offers to delete your primary checkout's own Docker volumes, such as a dev database. It now lists only volumes a spec's stack created that no container uses, and lists nothing when Docker is turned off for the project.
- **Fixed** — /spec-resume can now get back into an in-progress spec whose branch has merged and gone, when its only copy is on the base branch. It re-creates the branch at the base instead of refusing.

## 3.2.6 — 25 Nov 2026

### Epic
- **Fixed** — After you complete a member of an epic, the suggested /spec-epic-next now names the epic, and a bare epic status still finds it from the main checkout.

## 3.2.5 — 25 Nov 2026

### Resume
- **Fixed** — /spec-resume #N now finds a spec linked to Azure Boards (AB#N), as well as by bare N or AB#N.

## 3.2.4 — 24 Nov 2026

### Update
- **Fixed** — Running skitterspec update or init in a project with a tracker set up now installs that tracker's skills and docs, instead of silently replacing them with the base set.

## 3.2.3 — 24 Nov 2026

### Spec Next
- **Fixed** — When a phase reaches steps only you can do, /spec-next now stops with a page for the code built so far and tells you how to reach it before listing the steps, instead of asking how testing went before you could test. A /spec-live that did not switch now says NOT LIVE first.

## 3.2.2 — 24 Nov 2026

### Env
- **Fixed** — spec-env dev up --plan and dev down --plan now only describe what they would do, instead of starting or stopping your dev servers.

## 3.2.1 — 24 Nov 2026

### Env
- **Fixed** — The skitterspec command now runs spec-sync for the ticketing provider your project has configured, so tracker steps, /spec-push, /spec-status and the Refs: trailer work again on a global install.

### Review
- **Fixed** — A newly written epic now opens on its review page with the epic and all its member specs, ready for Commit & Start, instead of an empty epic dashboard.

## 3.2.0 — 24 Nov 2026

**Highlights:** A spec can now build itself from first phase to last without stopping for review at each one. Every phase still leaves its review page to read, and the run ends paused on one final page, pushed, or opened as a pull request.

### Azure
- **New** — /spec asks which product a spec belongs to when your Azure Boards project holds several, the review page shows it beside the title, /spec-idea can file an idea under a product, and doctor checks every product's area path exists.
- **New** — Azure Boards projects can now hold several products. Map each product to an area path in azure.products, add a Product header to a spec, and its work item and phase items are filed there, and moved when the header changes.

### Review
- **New** — Each review page now shows the phase's report table, so its notes and follow-ups are there for anyone reading the page later.
- **New** — The review page shows how far through the spec the work is, such as Phase 2 of 3 with 5 of 7 tasks done, with a bar for the phases finished.

### Skills
- **New** — A spec can now build itself from first phase to last without stopping for review at each one. Every phase still leaves its review page to read, and the run ends paused on one final page, pushed, or opened as a pull request.

## 3.1.3 — 24 Nov 2026

### Env
- **Fixed** — The skitterspec command now follows the ticketing provider your project has configured, so spec documents ride their own branch and ideas go to your tracker without setting land.specDocs by hand.

## 3.1.2 — 23 Nov 2026

### Review
- **Fixed** — Rendering a review from a worktree on an older release no longer swaps the shared review server for that older engine, and the link open on your phone keeps working.

## 3.1.1 — 23 Nov 2026

### Hotfix
- **Fixed** — Two hotfixes forked from the same release can now ship

## 3.1.0 — 23 Nov 2026

**Highlights:** skitterspec's always-loaded instructions are about a quarter of their old size. Detail a skill needs now loads only when that skill runs, and spec formatting loads only when you work in specs/.

### Install
- **New** — Upgrading moves the typecheck and test commands you filled into spec-planning.md into project-conventions.md, so the slimmer rules install cleanly instead of keeping the old 66k file.
- **New** — Your project's typecheck and test commands now live in .claude/rules/project-conventions.md, which skitterspec writes once and never overwrites, so filling them in no longer marks a managed file as edited.

### Rules
- **New** — The CLAUDE.md section and the remaining skitterspec rules are shorter, which brings everything skitterspec loads into every session under 25k characters.
- **New** — skitterspec's always-loaded instructions are about a quarter of their old size. Detail a skill needs now loads only when that skill runs, and spec formatting loads only when you work in specs/.

## 3.0.0 — 20 Nov 2026

**Highlights:** Every skitterspec provider can now be installed globally on the same machine, side by side. Providers no longer answer to the skitterspec command: install @skitterbyte/skitterspec alongside your provider, at the same version, and run skitterspec update.

### Install
- **Action required** — Every skitterspec provider can now be installed globally on the same machine, side by side. Providers no longer answer to the skitterspec command: install @skitterbyte/skitterspec alongside your provider, at the same version, and run skitterspec update.
- **New** — skitterspec update --all brings every local install on this machine up to date after a release, each with its own provider, and lists team installs and missing providers with what to run.

### Resume
- **New** — /spec-resume on a completed spec now offers to re-open it: a fresh worktree from main, the spec back in progress and its ticket moved back, ready for new phases.
- **New** — /spec-resume on a completed spec now offers to re-open it on a fresh branch from main, so you can add phases after landing.

## 2.18.1 — 20 Nov 2026

### Install
- **Fixed** — Slash commands like /spec-live no longer fail with an npm 404 when the session is standing at the git root or a worktree's root of a repo whose project lives in a subfolder. Run skitterspec update to rewrite existing command files.

## 2.18.0 — 20 Nov 2026

### Install
- **New** — skitterspec disable switches a local install off for Claude on your machine without removing anything, and skitterspec enable turns it back on, installing it first if it is not there.
- **New** — skitterspec uninstall takes a local install back off your machine. Files you edited are set aside rather than deleted, and your specs are left as they are.
- **Fixed** — Running update inside a worktree of a local install no longer writes skitterspec into the shared CLAUDE.md and .claude/settings.json; it stays local, as in the primary checkout.

### Integrate
- **Fixed** — After a pull request merges, spec-env integrate now runs the afterLand commands whose when globs match the merged files, instead of skipping every conditional entry.

### Reports
- **New** — When manual steps are still open, the end-of-run report now lists each one under Next on its own row, instead of saying how many there are, and steps Claude wrote for you are saved to the spec.

## 2.17.0 — 19 Nov 2026

### Install
- **New** — After converting to a local install, skitterspec now tells you which long-lived branches (such as master) still carry the committed install, so teammates working from them stop getting the skills once you clean them up.

### Live
- **Fixed** — After /spec-live main, /spec-next carries on with the spec you just released instead of refusing, and when several specs are in flight it lists them with the --worktree line to pick one.

### Review
- **New** — The review links are now labelled by address: local is this machine, network your LAN and remote your tailnet, each on its own line and all covered by the same wait. Publishing a review as a claude.ai page has been retired.

### Skills
- **New** — The /spec-remote-review command is gone. A reader off your wifi opens the remote (tailnet) link in the review banner instead, and their verdict reaches the session like any other.

## 2.16.0 — 19 Nov 2026

**Highlights:** `/spec-resume <spec|#ticket> [message]` takes you back into a spec that was waiting on a deploy or another project. It rebuilds the worktree if this machine has none, and acts on what you tell it, whether that is feedback, "it's released", or a question. `/spec #N` on a ticket that already has a spec now offers it instead of starting over.

### Env
- **New** — `skitterspec spec-env resume <spec|#ticket>` finds an in-progress spec even when it exists only on its branch, says what it is blocked on, and prints how to rebuild its worktree. `spec-sync linked` now lists those branch-only specs too, so a ticket that already has a spec is no longer mistaken for a new one.
- **New** — Projects can now list their own end-of-spec checks under complete.checks; spec-env checks runs them in the spec's worktree and reports each result without ever blocking a land.
- **New** — With a local install, every spec worktree now gets your skitterspec skills, rules and hooks too, still kept out of git.
- **Fixed** — `spec-env resume` prints a worktree command that works on Windows paths.

### Hooks
- **Fixed** — The main, project and review guards now work in a worktree with no node_modules of its own, such as a fresh /spec worktree, and say so when they cannot find skitterspec at all.

### Install
- **New** — Running init --local on a repo where skitterspec is already committed now converts it in place: the install stays on your machine and the removal is staged for you to commit.
- **New** — You can now set skitterspec up in a shared repo just for yourself with init --local: its skills, rules and hooks stay on your machine and out of git, and only your specs are committed.
- **Fixed** — Ticketing skills now call skitterspec the way your project actually installs it - npm, pnpm, yarn or a global install - instead of assuming pnpm, and never download an unofficial package when the local install is missing.

### Skills
- **New** — `/spec-park "<reason>"` records what a spec is waiting on (a deploy, another project's release, a week in prod), and specs can plan those waits per phase. `/spec-next` stops before building past one, and `/spec-resume` picks the work back up once it is met.
- **New** — `/spec-resume <spec|#ticket> [message]` takes you back into a spec that was waiting on a deploy or another project. It rebuilds the worktree if this machine has none, and acts on what you tell it, whether that is feedback, "it's released", or a question. `/spec #N` on a ticket that already has a spec now offers it instead of starting over.

### Spec Complete
- **New** — /spec-complete now runs the checks you list under complete.checks before it lands and reports what each one found, so an end-of-spec step like a docs review is never forgotten.

### Todo
- **New** — A parked spec now reads as parked rather than stalled. `/spec-todo` names what it is waiting on and says when a dated wait has run out, and its ticket shows the blocker in its summary.

## 2.15.0 — 18 Nov 2026

### Env
- **New** — Between release branches, every command offers to use the fallback base instead of refusing outright, and once you accept, the review page, status and land plans say the base is pinned for the gap.
- **New** — When no release branch matches your base pattern, skitterspec can pin the fallback branch for the gap with spec-env base --use-fallback; the pin clears itself once the next release branch appears.

## 2.14.0 — 18 Nov 2026

### Review
- **New** — On Windows, a review run with no desktop session (a Mac driving a VM, ssh, a scheduled task) now leaves out the local link and leads with network, with no wrapper variable to set.

## 2.13.0 — 17 Nov 2026

### Env
- **Fixed** — On Windows, the review page now starts even when Git's sh is not on PATH, and running the engine from a worktree no longer takes down a review server someone is reading.

### Review
- **New** — When skitterspec runs on another machine (a VM wrapper that sets SKITTERSPEC_READER=remote, or an ssh session), review links no longer offer a localhost address that cannot open where you read.

## 2.12.0 — 17 Nov 2026

**Highlights:** /spec-idea parks an idea for a future spec in one step, with no questions, where the team can see it - and /spec idea:<id> turns it into a spec when you are ready.

### Github
- **New** — With GitHub sync, /spec-idea files your idea as an issue labelled idea, kept off the board, which /spec #N adopts.

### Ideas
- **New** — /spec-idea parks an idea for a future spec in one step, with no questions, where the team can see it - and /spec idea:<id> turns it into a spec when you are ready.
- **New** — You can jot down an idea for a future spec with skitterspec idea add, list what is waiting, and drop what you no longer want - without writing a spec or leaving main dirty.

### Sync
- **Fixed** — Completing a linked spec in PR mode no longer leaves a modified tracker snapshot on your base branch after the merge. The ticket still moves to Done only once the PR has merged.

### Todo
- **New** — /spec-todo now says how many ideas are waiting, so parked ideas are not forgotten.

## 2.11.0 — 16 Nov 2026

**Highlights:** A new /spec-todo answers the morning question: where each project was left on your last working day, what is still open, what is waiting on you, and what to pick up first.

### Guard
- **New** — A session can no longer write to, commit in, or run lifecycle commands against a different skitterspec project by accident. /allow-project lifts it for the session when you mean it.

### Live
- **New** — /spec-live can now run your own commands, such as an install or a codegen, when a spec goes live and again when it is handed back, each only when the switch changed the files it names.

### Tada
- **New** — The ta-da list now opens with the day's wins, calling out the bugs and hotfixes you fixed, and its closing next step only ever names work in the project you ran it from.

### Todo
- **New** — A new /spec-todo answers the morning question: where each project was left on your last working day, what is still open, what is waiting on you, and what to pick up first.

## 2.10.0 — 12 Nov 2026

### Live
- **New** — In projects that land through pull requests, /spec-live now tests your branch on top of the latest remote base instead of a possibly stale local one.
- **New** — Apps you run from an IDE such as Visual Studio can be marked "reload": "restart" — /spec-live no longer refuses when they are closed, and tells you which ones to restart after it switches the branch and after it hands main back.
- **New** — /spec-live now warns you to restart your app when a branch changes any file your setup steps declare in when, such as a .csproj, not only npm lockfiles.

## 2.9.1 — 12 Nov 2026

### Tada
- **Fixed** — /spec-tada now finds the sessions for a repo on Windows too, including with --here.

## 2.9.0 — 12 Nov 2026

**Highlights:** The epic page and epic status now show how far along an epic is, group members into in flight, ready, waiting and done, and end on numbered next steps saying what to type in which tab.

### Epic
- **New** — The epic page and epic status now show how far along an epic is, group members into in flight, ready, waiting and done, and end on numbered next steps saying what to type in which tab.
- **New** — /spec-epic-next tells you which epic member can start now and gives you the /spec-start to run in a new tab. Finishing an epic member now points you straight at it.
- **New** — The epic status command is now /spec-epic, matching the other spec commands. Running skitterspec update removes the old /epic.

### Install
- **New** — /spec-init now asks for the project's name and category, suggesting the categories your other projects already use, and `skitterspec init --isolation` accepts --name and --category.
- **New** — `skitterspec project` shows a project's name and category and where each comes from; --name and --category set them without touching the rest of env.config.json, and --categories lists the categories your other projects already use.

### Release tooling
- **New** — Give a project a name and a category (work, personal, a client) in env.config.json: the name heads every page, and /spec-tada reports only the projects sharing your category unless you ask for --all-projects.

### Tada
- **New** — /spec-tada --page now opens on your phone: the review server serves the recap at the same addresses as your review pages, with dates written the way you would write them.
- **New** — /spec-tada leaves out chat on branches with no spec, unless it led to one, so your recap is about the work; --chat brings it all back.
- **New** — /spec-tada now understands "last friday", "3 days ago", "2w" and dates like "6 Nov", can recap a single day as well as everything since one, and can save the recap as a page.
- **New** — Type /spec-tada (or ask "what did I do today?") for a ta-da list of your day in Claude Code: what landed, what you explored and what is still in flight, across every project and grouped by spec, ending in a three-line standup.

## 2.8.0 — 11 Nov 2026

### Env
- **New** — Gating checks and epic status now also see specs that live only on their own branch, so a spec that has not reached main yet is no longer missing from them.
- **New** — When a spec stays on its own branch, writing it now offers to push that branch so the spec is not only on your machine, and cancelling a spec that was never started offers to remove it from the remote too.
- **New** — With a ticketing provider set up, a new spec now stays on its own branch and reaches main with its work, instead of being landed on main the moment it is written. Set land.specDocs to keep the old way.

### Epic
- **New** — Epic status now links waiting members to an address your phone can open, and a review server listening only on this machine says which command opens it to your network.
- **New** — skitterspec epic status --here shows an epic as the worktree you are in defines it, so converting a plan into an epic can be checked before the conversion lands.

### Review
- **New** — The review index and the epic page now show which project they belong to, matching the review pages.
- **New** — Review pages now show which project they belong to, in the browser tab and above the heading, so pages from different repos are easy to tell apart. Set review.projectName to override the name.

### Spec
- **Fixed** — Writing a spec no longer stops to ask whether to push its branch; the report suggests the push instead, for you to run if you want.

### Spec Next
- **New** — When a phase has steps only you can do, such as a manual test pass, /spec-next now lists them in the terminal and asks whether they are done, instead of pointing at the spec file.

### Sync
- **New** — Pushing an epic converted from a plan spec now closes the plan's old phase sub-issues on GitHub and removes them from the epic, so its sub-issues are only its member specs.

## 2.7.0 — 11 Nov 2026

### Epic
- **New** — Starting an epic now tells you which members to start, each in its own tab, and /epic brings back what every member needs next along with the epic page link whenever you return to that tab.
- **New** — skitterspec epic status now tells you, for every member, the one command to run next and which worktree tab to run it in, and skitterspec status shows the same beside each spec in flight.

### Review
- **New** — The review server now shows each epic as a page that refreshes itself, listing what every member needs next and linking straight to any review waiting for your verdict.

## 2.6.0 — 11 Nov 2026

**Highlights:** Epics: group related specs, record what each waits on, and /spec-start and /spec-next warn before building past an unmet wait — with a recorded way to go ahead anyway.

### Env
- **New** — When landing a spec brings in a phase it was waiting on, /spec-complete and /spec-to-main re-run its tests before the base branch moves, so a dependency that arrived by rebase is actually tested underneath it.
- **New** — epic status now names the specs that edit the same files, and /spec-start warns when you start one beside its pair already in flight.
- **New** — skitterspec epic status <epic> shows which of an epic's specs can start now, which are blocked and on what, the waves they fall into and the phase-level sync points between them.
- **New** — A spec can now be an epic (epic-<name>) grouping related specs, and each member can record which epic it belongs to and which specs or phases it waits on.

### Skills
- **New** — Epics: group related specs, record what each waits on, and /spec-start and /spec-next warn before building past an unmet wait — with a recorded way to go ahead anyway.

### Sync
- **New** — On Linear, Jira and Azure Boards, a spec that belongs to an epic is pushed under the epic's issue as its native parent, and spec-sync list shows it there.
- **New** — On GitHub, a spec that belongs to an epic is pushed as a sub-issue of the epic's issue, and spec-sync list shows it under its epic.

## 2.5.1 — 10 Nov 2026

### Env
- **Fixed** — spec-env up --plan is now a true dry run: it no longer adds the worktree folder to .claude/settings.local.json or records anything in the registry.

## 2.5.0 — 10 Nov 2026

**Highlights:** skitterspec now works when your project lives in a subfolder of its git repository, such as a solution folder beside Sql/: specs, worktrees, the review page, the guards and every tracker provider find the project on their own, with nothing to configure.

### Azure
- **Fixed** — Changing which Boards state a lifecycle bucket maps to now reaches work items that were already pushed, updating only their state. A resend never pulls an item back out of a state your own release process moved it to, such as On Prod.

### Env
- **New** — The worktree commands spec-env prints now work when your repository's path contains spaces.
- **New** — skitterspec now works when your project lives in a subfolder of its git repository, such as a solution folder beside Sql/: specs, worktrees, the review page, the guards and every tracker provider find the project on their own, with nothing to configure.
- **Fixed** — On Windows, configured code reviewers run, worktree seed files work without Developer Mode, and printed commands use paths that paste into any shell.
- **Fixed** — On Windows, the review page's server now starts, stored tracker credentials are read, and paths print the same however a command was reached.
- **Fixed** — On Windows, the main-branch guard and the review gate now run as intended, and stopping a spec's dev servers stops the whole server instead of leaving it running.
- **Fixed** — On Windows, skitterspec now finds your project when its path is reached through a short (8.3) folder name, instead of reporting that isolation is not enabled.

### General
- **Fixed** — On Windows, spec-sanitise no longer rewrites the managed docs in specs/.core, and the review page link opens in a browser.

### Install
- **Fixed** — On Windows, upgrading skitterspec keeps the managed files you edited, including ones written by an earlier Windows install.
- **Fixed** — On Windows clones with core.autocrlf, skitterspec update now refreshes skills, commands and rules instead of reporting every one of them as your edit and keeping the old copy.

## 2.4.0 — 8 Nov 2026

**Highlights:** Your tracker now owns each spec's status and assignee: the spec skills stop writing Status, Developer and State log lines, a ticket keeps its assignee when the spec finishes, and pushes no longer move a card someone moved on the board. To keep the old behaviour, set workflowState and assignee to push in sync.fieldOwnership.

### Env
- **New** — `skitterspec status` shows every spec being worked on in its own worktree, with how far along it is, even though the base branch still files it under backlog.
- **New** — Handing a spec to a teammate now publishes its branch (after asking) and leaves a note on the ticket, and their /spec-start picks up the branch with your work on it instead of starting fresh.
- **New** — After a branch-based hotfix lands, the fix is carried to the current release candidate, and hotfix finish cleans up once both are confirmed.
- **New** — A hotfix based on a release branch now lands on that branch, by fast-forward or a ready pull request, and tags the release.
- **New** — A hotfix can now start from a release branch such as master instead of a tag: set hotfix.releaseBranch and it forks from the branch's current head.
- **New** — Specs that outlived a release-candidate roll now land on the new candidate, with the plan saying so, and new specs always fork from the newest one.
- **New** — Run spec-env base to see which release-candidate branch specs fork from and land onto, and which specs started on an older one.
- **New** — A rolling release-candidate branch can now be the base: set baseBranchPattern and specs follow the newest matching branch.
- **New** — Projects whose base branch accepts no direct pushes can now author specs too: the spec document rides the feature branch and lands with the work's pull request.
- **New** — Completing a spec in PR mode now walks every unticked task and follow-up past you before the pull request can be merged, so unfinished work is spun off or recorded instead of buried when the ticket closes.
- **New** — Mid-spec work in PR mode now reaches CI as a draft pull request that cannot be merged early, and review pages measure the diff against the remote base so a stale local base never widens the range.
- **New** — In PR mode, teardown now recognises squash- and rebase-merged branches by asking the host whether the pull request merged, instead of refusing branches the ancestry test cannot see.
- **New** — Projects whose base branch moves by pull request can now set land.strategy to "pr": spec-env integrate plans a rebase onto the remote base and a consent-gated push instead of a local fast-forward.
- **Fixed** — A bare /spec-live now tells you which spec is already live instead of asking you to pick one — naming a spec could never have helped while the running instance was held.

### Hooks
- **Fixed** — A Claude Code session no longer gets locked out of every command when the skitterspec engine fails to load; the review and main-branch guards now let the call through instead of refusing it.

### Skills
- **New** — With a tracker that owns status, the spec skills stop writing Status, Developer and State log lines, so nobody has to keep the spec in step with the board by hand.

### Sync
- **Action required** — Your tracker now owns each spec's status and assignee: the spec skills stop writing Status, Developer and State log lines, a ticket keeps its assignee when the spec finishes, and pushes no longer move a card someone moved on the board. To keep the old behaviour, set workflowState and assignee to push in sync.fieldOwnership.
- **New** — Setting up a tracker now asks whether tickets should carry a short summary or the full spec, and new specs get a summary and acceptance criteria written for the people reading the board.
- **New** — Tickets now show how far along the work is, and on GitHub the percentage can also fill a board Number field you can sort by.
- **New** — Tickets can now carry a short summary of the work (what it is, what done looks like, what it touches) instead of the whole spec, and anything your team writes around it is kept on every push.
- **New** — When a ticket is closed or cancelled on the board while its spec is still in flight, the spec commands now say so once and name the command that tidies the repo up, instead of flagging every status the board changes.
- **New** — Setting a field to "pull" in sync.fieldOwnership now lets the tracker own a spec's status and assignee: pushes stop re-asserting a status someone moved on the board, and assigning writes the ticket directly.
- **New** — Release reports now work under pull-request merge styles: merged PRs no longer show up as commits missing a ticket reference, and the docs say which range to scan when squash merges rewrite history.

## 2.3.0 — 3 Nov 2026

### Skills
- **New** — /spec-incident now notices when there is no outage to record — a defect, a risk, or a feature request — and offers the right entry skill instead of opening an incident, while a finished outage you want recorded still gets its incident spec.
- **New** — /spec-bug and /spec-hotfix now notice mid-investigation when the work belongs to a different entry skill — a production-only defect, a live outage, or a feature request — and offer the right door, keeping what you already told them.
- **New** — When you describe a bug, a production fix or a live outage to /spec, the grilling now notices and offers the right entry skill — confirming first and carrying your answers across.

## 2.2.0 — 3 Nov 2026

### Env
- **New** — A spec can now be an issue (non-code manual-steps work) or an incident (an outage record) — name its folder issue-<name> or incident-<name> and it resolves with its own kind and branch.

### Skills
- **New** — Completing an incident spec now writes a stakeholder- facing incident log and posts it onto the tracker item as a comment, refusing first while any linked fix spec is still open.
- **New** — /spec can now propose an issue spec for non-code work done as recorded manual steps, and a new /spec-incident skill captures a live outage as an incident record with severity, a running timeline and linked fix specs.

### Sync
- **New** — A bug, hotfix or incident spec's Severity header now reaches the tracker, and a fix spec naming its incident is linked to it automatically on every provider.
- **New** — A lifecycle bucket can now map to a different state per work item type or spec kind (statesByType / statesByKind), with null meaning send no state — and a state missing from the exact type that would receive it is refused before anything is written.
- **New** — Issue and incident specs now mint their own tracker types and labels — map them with workItemTypeByKind, issueTypeByKind or labelsByKind, exactly as chores do.

## 2.1.0 — 31 Oct 2026

### Env
- **New** — A spec can now be a chore — name its folder chore-<name> and it resolves to a chore/<name> branch, keeping tooling work out of your feature backlog.

### Review
- **New** — A review left waiting a long time now repeats its links every fifth time the wait restarts, so they are never far up the page.

### Skills
- **New** — /spec now proposes whether your work is a feature or a chore from what the grilling defined, records the kind in the header and folder prefix, and defaults a chore's gating answer and commit types sensibly.
- **New** — While a review waits, the session no longer piles up status lines, and every fifth restart it shows the review links again.

### Sync
- **New** — Every tracker can now mint a spec by its kind — a label on GitHub and Linear, an issue type on Jira — so chores and bugs land as what they are instead of as generic stories.
- **New** — A bug or hotfix spec's ticket now opens on its Symptom, Root cause and Fix instead of the feature-shaped overview, on every tracker.

## 2.0.0 — 29 Oct 2026

### Github
- **Fixed** — Pushing a spec with several phases to GitHub no longer stops part-way with "Content already exists in this project" on boards that auto-add sub-issues.

### Sync
- **Action required** — spec-status no longer reports a ticket whose status was moved on the tracker. Skitterspec tells the tracker about its own changes and leaves everything else on the tracker alone.
- **Action required** — spec-sync no longer moves tickets through a deployment ladder. The stage command and the release.stages setting are gone; list a release's tickets with `spec-sync released <range> --json`.
- **Action required** — spec-sync no longer creates releases or writes deploy state. Use `spec-sync released <range> --json` to list a release's tickets and set what you need with your tracker's own tools.
- **New** — spec-sync released now names the spec and ticket url behind every ref in a range, so a CI script can act on a release without a second lookup.
- **New** — /spec-list now shows each ticket's spec status beside its board state, flags where they disagree, lists the top of the backlog in the board's own order with --next, and takes --state in-progress.
- **New** — /spec-list on Azure Boards and GitHub now shows who each ticket is assigned to, marks tickets no spec has adopted, and takes --mine or --by <person> to see one person's work.
- **New** — A lifecycle state can now map to several board states, so a ticket in Blocked or Released reads as in progress or complete rather than unmapped, and finished states drop out of the live listing.
- **Fixed** — spec-sync status no longer accuses a ticket in a state skitterspec does not map (such as Blocked) of drifting, and no longer claims the next push will move a ticket back when it will not.

## 1.3.0 — 28 Oct 2026

### Release
- **New** — The GitHub provider's release verbs are now documented end to end, including a copy-paste scheduled workflow that keeps board badges honest when releases are approved on the npm website.
- **New** — Tags that never got a GitHub release — a batched push that fired no workflow — are now backfilled onto the board by spec-sync release reconcile, bounded so old history stays untouched.
- **New** — Releases approved outside the repo's own approve command — on the npm website, or after a missed CI run — are now caught by spec-sync release reconcile, which moves their issues to Published on the board automatically.

### Review
- **Fixed** — The review banner and Review row now carry the Tailscale `also:` link under the network tier, so you can open a review from your phone while away from your home network.

## 1.2.1 — 27 Oct 2026

### Review
- **Fixed** — The review page now offers a Tailscale link, so you can open a review from your phone while away from your home network.

## 1.2.0 — 26 Oct 2026

### Azure Boards
- **Fixed** — Azure Boards sync no longer flags intact work items as edited on every push, assigns work items reliably from a fresh machine, routes Bug-type items to /spec-bug and mints bugs as your process's Bug type, and commits a spec's sync snapshot alongside it without hand-editing env.config.json.

## 1.1.0 — 26 Oct 2026

### Env
- **New** — afterLand commands in env.config.json can now run only when a land changes the files they depend on, e.g. regenerate the Prisma client when the schema changed or reinstall when the lockfile did, so the main checkout no longer goes red after a land.

## 1.0.1 — 26 Oct 2026

### Env
- **Fixed** — spec-env live take now finds a dev server listening on every address (such as Vite with host: true) on macOS, and spec-env connect no longer takes over localhost while that server still answers on the network.

### Github
- **Fixed** — A release now marks a spec's finished phases as Staged or Published on the board along with the spec itself, instead of leaving them under No Deployed.

## 1.0.0 — 26 Oct 2026

**Highlights:**
- spec-env hotfix land now runs the land itself, and hotfix.releaseWith lets a project's own release command (such as skittership's release-hotfix) cut the version commit and tag.
- Fixing a bug or shipping a hotfix now waits for your review verdict instead of finishing without one, so a button you press on the page always carries the work on. A commit in that spec's worktree is held until you send a verdict or record a reason for moving on.
- skitterspec now requires Node 22.13 or newer.
- A review now ends in what it will do: Commit, or Commit & Continue, which commits and then builds the next phase so you never have to come back to the terminal to keep going. Request changes and Discuss first are unchanged.
- Spec skills now finish with a readable table — the ticket, the branch, what was built, the tests and the one thing to do next — instead of a block that looked like source code, with the offer to review the diff in it rather than lost underneath.
- Starting a spec in worktree mode now offers to build phase 1 there and then, instead of always stopping to hand off. Say no and you get exactly the old ending -- a provisioned worktree and its path -- so the choice is yours each time.
- Starting a spec is one command again. In worktree mode /spec-start provisions the spec, promotes it and opens a session in its worktree — no /spec-live in the middle and no second run to finish the job — and your main checkout stays free for other work.
- /spec-go is replaced by /spec-start (begin a spec on your checkout) and /spec-next (build the next phase). One checkout holds one spec in flight, so starting a second refuses instead of moving your unfinished work. See MIGRATION.md.
- Phases can now be mirrored as sections of a spec's own Linear issue instead of separate sub-issues, and the choice is made per lifecycle bucket — so finished specs can push as one readable issue while active work keeps the assignable sub-issues agents pick up.
- spec-push now refuses to push when your configured Linear state names have not been checked against the workspace, and when one is wrong it tells you which states you actually have and offers to fix your config. Previously Linear silently ignored an unknown state, so the push looked clean and the issue never moved. Pushing via the CLI directly now needs --workspace-states or --skip-state-check.
- You can now start a spec straight from a Linear issue — `/spec SKI-123` to adopt one by id, or `/spec --from-issue` to browse issues filed by the web app and pick one. The issue becomes the spec's own issue, so the reporter's thread, comments and links all stay put.
- Linear sync is now one-way — the repo is the single source of truth and Linear is a generated mirror. Content is never read back or merged, so the round-trip corruption class is gone. Issues get a short first-sentence title with the full task text as the description.
- Spec sync no longer corrupts bold, italic, or link text that wraps across a line break when it round-trips through the tracker, and a new spec-sanitise command repairs any spec files already affected.
- New /spec-hotfix workflow for production hotfixes. Give it the tag prod is running (e.g. /spec-hotfix v33.16.4 login-crash) and it builds the fix on that exact released version in its own worktree, test-first. /spec-complete then tags a new patch release for your CI/CD to deploy (you push it) and cherry-picks the fix back onto main for the next release — with --also <tag> to patch extra lines like test or demo.
- Test a spec on your already-running dev server with /spec-live — it switches your main checkout to the spec's branch so the running app hot-reloads it at the normal URL, with no second dev stack or proxy. One spec is live at a time; /spec-live main hands the instance back and /spec-complete lands the work.
- Linear hybrid-sync now works against the real Linear API: /spec-pull brings status, priority and labels down and /spec-push sends spec content up, staying in sync across Linear's markdown formatting. See specs/.core/SETUP.md to set it up.
- The everyday surface is now five commands — spec, go, connect, commit, complete. Provisioning folds into /spec-go and teardown into /spec-complete/-cancel, so /spec-env, /spec-env-down and /spec-ready are removed; grooming is part of /spec. New /spec-connect points your normal localhost URL at a spec's dev servers to test a worktree live.
- skitterspec now ships as two packages — install @skitterbyte/skitterspec for the tracker-free base, or @skitterbyte/skitterspec-linear for the same workflow plus Linear hybrid-sync. Pick one; the Linear package is a strict superset.

### Assets
- **Fixed** — The spec-workflow section that init writes into your CLAUDE.md is up to date again — it no longer describes /spec-connect as a skill, and lists every spec-env command rather than half of them.

### Ci
- **New** — skitterspec now requires Node 22.13 or newer.

### Dist
- **New** — skitterspec now ships as two packages — install @skitterbyte/skitterspec for the tracker-free base, or @skitterbyte/skitterspec-linear for the same workflow plus Linear hybrid-sync. Pick one; the Linear package is a strict superset.

### Doctor
- **New** — Setup now offers to assign each spec's Linear issue to whoever is building it, and skitterspec doctor reports who it thinks you are. Projects that decline see nothing about any of it.

### Env
- **Action required** — spec-env up now prints a single bootstrap command in place of the worktree shell steps, so there is no .env path to copy.
- **New** — spec-env hotfix finish removes a hotfix's worktree and branch once its release tag is at HEAD and the branch is on origin, so a failed deploy keeps the branch to cut the next hotfix from.
- **New** — A hotfix's carry to main now leaves out its version commit and anything main already has, and works when main is not checked out; a dirty main is refused with the command to run later.
- **New** — spec-env hotfix land --push now publishes the hotfix branch and then its deploy tag before carrying the fix to main; without --push it stops before the carry and prints the push commands.
- **New** — spec-env hotfix land now runs the land itself, and hotfix.releaseWith lets a project's own release command (such as skittership's release-hotfix) cut the version commit and tag.
- **New** — Setting hotfix.bump to "hotfix-suffix" now cuts hotfixes as X.Y.Z-hotfix.N, continuing from a hotfix base, and a later patch release no longer blocks the land.
- **New** — A new spec-env bootstrap command seeds, configures and sets up a spec's worktree in one call, with no .env path in the command for a secrets guard to refuse.
- **New** — A new afterLand setting in env.config.json lists commands, such as a data migration, to run in your main checkout after a spec lands, so local state catches up with what was just merged.
- **New** — Review waits now ride your harness's persistent monitor where one exists and restart themselves after a harness kill, so a verdict pressed after a long idle is picked up without retyping anything.
- **New** — A phase waiting on your verdict no longer quietly stops watching. The wait proves it is alive while it waits, is restarted on the same window if it dies, and after twelve hours says plainly that you need to send the verdict yourself rather than claiming to still be holding.
- **New** — Your base branch is now protected from accidental edits. Claude is refused when it tries to write there and is pointed at /no-spec or /spec-start instead, so ad-hoc work stops landing on main unreviewed. Only you can lift the guard, with /allow-main.
- **New** — A worktree can now be provisioned just to write a spec in, skipping the dependency install and the Docker stack that only exist to make a tree runnable.
- **New** — A key in `env.config.json` that skitterspec does not read is now named on every `spec-env` command instead of being dropped in silence — so a typo like `docker.portbase` tells you why the setting had no effect. It is advisory only: nothing refuses and nothing changes.
- **New** — Paste the review page's Copy output back into the chat and Claude picks it up: it says what you accepted, reads back your notes, and works only the files you commented on once you say go. Files you ticked off are left unopened, and what it did comes back on the page.
- **New** — A note you left on the review page now comes back answered: once Claude has acted on it, the next time you open the page the note is struck through with a one-line account of what changed, so you can check the fix rather than take it on trust.
- **New** — The review page is no longer read-only: you can tick files off as you read them, write notes against a line or a whole file, answer the questions a written review asks, and copy the whole pass out in one click to hand back to Claude. A tick remembers the file's content, so it lapses by itself when that file changes again.
- **New** — Typing /spec-connect with no argument now connects the spec you are on, where before it did the opposite and handed your ports back. Use /spec-connect main to disconnect -- that form is unchanged.
- **New** — Typing /spec-live with no argument now puts the spec you are on onto the running server, instead of only printing status -- and where it cannot tell which spec you meant, or something else holds the instance, it still shows you the report rather than guessing.
- **New** — The review page is now something you can actually read a diff in: unchanged code folds away into bands you expand as you need them, a file tree jumps you to any file, and it is legible in light and dark on a phone as well as a desktop.
- **New** — You can now see what a spec's worktree changed without leaving the terminal you are in: skitterspec spec-env review writes a self-contained page of the diff, whole-file context and new files included, that opens anywhere -- including on a phone.
- **New** — The worktree opener now only runs when Claude could not move your session into the spec's worktree itself, so a normal start no longer opens a window you did not ask for.
- **New** — Starting a spec you just wrote no longer stops to make you commit it first. /spec-start commits the spec itself, along with its tracker snapshot, and still refuses to touch anything else you have left uncommitted.
- **New** — Starting a spec while another is in flight now tells you which spec holds your checkout and the three ways to free it, instead of naming only the branch and only the park option.
- **New** — Taking a spec live now tells you when a rebase could not start and why, instead of reporting every failure as a merge conflict, and refuses up front when the spec's worktree has uncommitted changes.
- **New** — Projects that set mode to checkout now build each spec on its branch in the checkout you are already in — no second terminal session and no hand-off. Worktree mode stays the default and is unchanged.
- **New** — Tearing down a finished spec now offers to delete the branch it pushed to the remote, so completed specs stop piling up merged branches there. It only offers this once the work has landed, always asks first, and never touches the remote for an unfinished spec — set `teardown.deleteRemoteBranch` to "always" or "never" to skip the question.
- **New** — Finishing or cancelling a spec now offers to clear leftover per-spec test-database volumes from earlier specs, so orphaned DBs get swept up as you go instead of piling up on disk.
- **New** — New `skitterspec spec-env prune` command finds and clears orphaned per-spec test-database volumes left behind by torn-down or abandoned specs, so they stop piling up and eating disk.
- **New** — Fresh spec worktrees now automatically get your gitignored files (.env, local secret/config overrides) via a new seedFiles setting, so setup steps and git hooks that depend on them no longer fail in a new worktree. Symlink them (kept in sync with your main checkout) or copy them, configured in env.config.json.
- **New** — When you start a spec, its worktree can now bootstrap itself automatically — configure a setup command (e.g. install dependencies) and spec-env runs it right after creating the worktree, so hooks, typechecks and tests work immediately instead of failing on missing dependencies.
- **New** — You can now point your normal localhost URL at a spec's dev servers with `spec-connect <spec>` (and `spec-connect main` to switch back), to test a worktree's UI/API changes without changing any URL.
- **New** — You can now start and stop a spec's host dev servers on their own reserved port block with `spec-env dev up` / `spec-env dev down`, so a UI/API feature runs isolated from your main checkout.
- **Improved** — Starting a spec now does one thing -- build the branch and tell you where it is. Nothing tries to move your shell or open a window, so it behaves the same everywhere, including on a phone; use /spec-diff to read what a phase changed.
- **Fixed** — Landing a hotfix whose base is already a hotfix tag now cuts the next hotfix on that line (v36.2.3-hotfix.4 to -hotfix.5) instead of taking the mainline's next patch, and a tag collision now names the free tag rather than suggesting you delete one.
- **Fixed** — spec-env bootstrap now seeds the gitignored files into a /no-spec worktree before running setup, so a setup that needs .env works.
- **Fixed** — The main-branch guard no longer blocks writes outside the repo, such as a scratch file, and now catches a write into the primary checkout made from a worktree.
- **Fixed** — Specs with their own Docker stack now start it isolated: spec-env up brings the stack up last, from the spec's worktree, after setup has run, and docker.envFile can name any file. If your project seeds that env file as a symlink, the env-file step now refuses rather than writing into your main checkout's file; point docker.envFile at a file of its own.
- **Fixed** — /spec-hotfix now provisions its worktree from the release tag before it writes anything, so it no longer seeds a spec on the base branch or moves the folder across by hand.
- **Fixed** — Starting a new spec now provisions its worktree before a line is written, so authoring never touches your base branch and the spec page is ready for review the moment it exists.
- **Fixed** — Pressing the live button on a review page now actually puts the work live. The button says it commits first, a mid-phase page offers the command instead of a press it could not honour, and a phase waiting on a verdict can be moved past with /spec-skip "<reason>".
- **Fixed** — A spec you have just written is now reviewed on a page that offers Commit & Start, not Commit & Continue. Since specs began being authored in their own worktree, the served page had been offering to build a next phase that a backlog spec does not have.
- **Fixed** — Your docker.composeFile setting is now actually used — a project whose compose file is not at the default name has it passed to docker on both setup and teardown. A spec with no Stack header only brings a stack up where there is really one to bring.
- **Fixed** — A /no-spec branch's review page now opens. It rendered fine but the server could not find it, so every link the skill handed you returned "not found" — and the branch was missing from the index too. Specless branches are resolved from the registry now, and a page provisioned after the server started is reachable without restarting it.
- **Fixed** — Disowning a review pass now works when its spec has finished and its worktree is gone — which is the state nearly every stranded pass is in. The hint that `review waiting` prints could not previously be followed for any pass it listed. A refusal with a pass waiting now points at that command instead of telling you to start the spec up again.
- **Fixed** — The review page now serves on Linux, so the link it offers is one you can actually open rather than a dead file:// path.
- **Fixed** — Starting a spec no longer claims to have left one of your files untouched when the file is one skitterspec had just created itself.
- **Fixed** — Starting a spec no longer refuses because another spec is sitting uncommitted beside it. A worktree carries nothing and the spec's commit names its own paths, so the other work is simply listed as left untouched and you carry on. Starting a spec in the one-checkout mode is unchanged, where uncommitted work really would follow you.
- **Fixed** — Re-attaching a spec that is already in flight no longer refuses with a claim that its spec is missing from the base branch. The message you get when a spec really is missing now names the branch that has it.
- **Fixed** — The review page now prints as a file:// link your terminal turns into something you can click, instead of a bare path you had to copy out by hand.
- **Fixed** — Escalating a spec to Docker by editing its Stack header in the worktree now actually brings the stack up, and spec-env reports the spec's real lifecycle bucket instead of the base branch's stale one.
- **Fixed** — `/spec-live <spec>` and `/spec-live main` now do what every guide says they do. Both used to print a usage line and nothing else, so the only way to put a spec on your running dev server was an undocumented `/spec-live take <spec>`. The command's hint now also shows that a bare `/spec-live take` picks up the spec you are already working on.
- **Fixed** — spec-env dev, up, down, connect and resolve now find a spec that /spec-go moved into in-progress on its own branch, so starting a spec's dev servers works from the worktree or from main instead of failing with "spec not found".
- **Fixed** — Tearing down a finished spec now deletes its branch instead of refusing it. Completing a spec left the branch behind whenever work was committed after it was first pushed, which is the normal case.
- **Fixed** — spec-env integrate now lands a spec that was authored entirely on its own branch, instead of failing with "spec not found".

### Gating
- **New** — You can now turn on release gating when you install skitterspec — npx @skitterbyte/skitterspec init --gating, or answer the setup prompt. Upgrading an existing project never switches it on by itself, and a config you have edited survives a resync.
- **New** — With release gating on, /spec-review, /spec-start and /spec-complete now tell you when a spec has no flag decision recorded, so the question cannot quietly go unanswered. They only ever report it — none of them will refuse to start, review or complete your work.
- **New** — Turn on release gating and /spec, /spec-bug and /spec-hotfix now ask whether the change should ship behind a feature flag, recording the answer on the spec — a flag name, or a one-line reason for not using one. Skitterspec never touches your flag system; it asks the question and points at your own documentation. Projects that do not configure it see no change at all.

### Install
- **New** — Slash commands installed into your project now call the skitterspec CLI in a way that actually works — whether it is a local dependency or installed globally — and say so plainly when it cannot be found at all, instead of writing four commands that fail the first time you use them.
- **New** — `skitterspec --help` now lists the `spec-env live` and `spec-env stage` subcommands. Both have worked all along, but an undocumented command reads as a removed one.
- **New** — `skitterspec update` no longer reports a file as "your edit" when it is really a path skitterspec has only just started managing. That case now says so in its own words, so you can tell a file you wrote from one you customized and decide whether to take ours.
- **New** — You can now ask which uncommitted files belong to a spec with `skitterspec spec-env stage`, so a commit can name them instead of staging the whole specs/ folder and sweeping up work another session was part-way through writing.
- **New** — skitterspec update --check now tells you what an update would change, including whether your CLAUDE.md spec section has drifted from the shipped one, without touching anything.
- **New** — Spec environment commands now work without naming the spec when you run them from inside that spec's worktree, so having several worktrees open at once no longer means retyping the name.
- **New** — Spec environment commands no longer need the spec name when only one spec has a worktree — run them bare and the right spec is used, with a list offered when there is more than one.
- **New** — Every project you run skitterspec init or update in now gets a negative-checks rule beside spec-planning — a short guide to writing checks that accuse (ones that delete, exit non-zero, or call your repo broken) without misfiring on healthy input.
- **New** — skitterspec update now tells you what each of your customized files declined — a +added -removed summary per file, and --diff to see the upstream changes in full before you decide whether to re-apply your edits.
- **New** — Re-running init on a repo that already has skitterspec set up is now safe: it detects the existing setup and offers to resync (update managed files while keeping your edits), start again, or leave it alone — instead of silently skipping or overwriting. update keeps your customizations too.
- **Fixed** — If you symlink your installed skills or rules back to their source files, update --force no longer follows those links and overwrites the source. It reports the linked paths and leaves them untouched.
- **Fixed** — `/spec-bug` and `/spec-hotfix` no longer send you to a "Picking the Linear Project" section that was never there. Both told you to run the picker and neither shipped it, so linking a bug or hotfix to Linear dead-ended at that step.
- **Fixed** — `spec-env status` now lists every spec with a worktree. It previously reported none at all in projects that do not use Docker, however many specs were in flight.
- **Fixed** — Running init or update from a checkout of the skitterspec repo itself now stops with a clear message instead of installing skills full of unreplaced template markers.
- **Fixed** — skitterspec doctor --check-remote no longer reports your project as broken when it simply could not reach Linear. Being offline or rate-limited is now reported as a check that did not run, so it stops failing the skills that branch on doctor's exit code, while a key Linear actually rejects still does. The key row also tells you when a keyCommand failed, instead of saying you never set a key.
- **Fixed** — skitterspec init now tells you tracker sync is already set up, instead of pointing you at the setup skill on a project that has configured it.
- **Fixed** — The Linear distribution's --help now lists spec-sync and spec-sanitise, and the base distribution points you at the package that ships them instead of reporting an unknown command.
- **Fixed** — update no longer freezes a specs/.core or skill file out of upstream changes when its recorded hash goes stale — restoring the file from the package is now enough to get updates flowing again.
- **Fixed** — Upgrading to the one-way release now removes the retired /spec-pull command instead of leaving it behind, and spec-sanitise no longer touches skitterspec's own managed docs under specs/.core.
- **Fixed** — init no longer crashes when a file it scaffolds is a broken symlink (e.g. left over from a moved directory) — it replaces the dead link with a fresh file instead of erroring out.

### Linear
- **Fixed** — Linear hybrid-sync now works against the real Linear API: /spec-pull brings status, priority and labels down and /spec-push sends spec content up, staying in sync across Linear's markdown formatting. See specs/.core/SETUP.md to set it up.

### Linear sync
- **Fixed** — A fresh Linear install now treats a spec's own Linear snapshot as part of that spec, so /spec-start and /spec-complete commit it with the spec instead of reporting it as someone else's file. Before this, every install had to be corrected by hand or the leftover snapshot would block the branch from landing.

### Live
- **New** — Test a spec on your already-running dev server with /spec-live — it switches your main checkout to the spec's branch so the running app hot-reloads it at the normal URL, with no second dev stack or proxy. One spec is live at a time; /spec-live main hands the instance back and /spec-complete lands the work.

### Per-spec isolation
- **Fixed** — spec-env commands (up, down, status, resolve, integrate) now work correctly when run from inside a worktree, instead of mis-resolving and reporting a provisioned spec as "not provisioned".

### Review
- **New** — After you send a verdict the review page now tells you it is waiting to hear back, rather than telling you to run a recovery command it takes back a moment later — and once Claude has picked the review up, the tab closes itself.
- **New** — The review page's file list now highlights whichever file you are currently reading, and scrolls itself to keep that row in view — so a long diff stops being a map with no "you are here".
- **New** — The review page for a bug or hotfix fix no longer offers "Commit & Continue" when there is no next phase to build, so pressing it can no longer reach a /spec-next with nothing to do.
- **New** — A phase now ends with your configured reviewer's findings already on the review page, so there is nothing to remember and nothing to run. Mid-phase reads reuse them instead of spending another review, and /spec-diff --reviewers asks for a fresh one when you want it.
- **New** — Adding { "use": "coderabbit" } to review.reviewers is now the whole setup for CodeRabbit's free CLI — skitterspec knows its flags and reads its output. If it cannot run because you are not signed in or have hit the hourly limit, the review page says so rather than showing a clean review nobody did.
- **New** — Point skitterspec at a code reviewer that runs from your terminal and its findings now appear on the review page beside your own notes, each one badged with the tool that found it and linked to the line it is about. They never block a commit — reply to one and your reply does, because then a person has asked for something. A reviewer that could not run says so on the page rather than passing as clean.
- **New** — Each line of a rendered review now names the command that changes it — /spec-live to put the change live, /spec-live main to give the instance back, /spec-remote-review to allow reviewing from off your network. That last one is new and toggles, so you no longer have to remember which way round it was.
- **New** — The review page now has a line above the verdicts for putting the change live, so you can use it as well as read it — and one press takes it down again. A review surface that is switched off shows a button to turn it on instead of a command to go and type.
- **New** — A rendered review now tells you whether the spec is also running live, and where — so you can judge a change by using it as well as by reading it. A spec held live by someone else says so, and names the way to free it.
- **New** — A rendered review now lists every way you could open the page — local, network and remote — each labelled and in the same order, with the one command that turns on whichever is off. No more guessing which link works from where you are reading.
- **New** — You can now say which review surfaces a project allows instead of the tool guessing where you are reading, so a link that works on your phone no longer depends on it guessing right. Network reviews are on by default, which means the review server listens on your local network.
- **New** — The review server no longer keeps answering from an older build of the same version, which made a fixed page look broken and a broken one look fixed.
- **New** — Pressing a verdict on a spec's review page no longer makes that page disappear — reload it and the spec is still there, marked as committed.
- **New** — A review link keeps the same address whether you are reading on this machine or another, so it cannot change shape between one render and the next.
- **New** — A review link now keeps working across a restart, a crash and a reboot, so a page open on your phone does not stop answering for reasons you cannot see.
- **New** — When the review page cannot be served it now says why, naming the port to free rather than quietly handing back a file:// link.
- **New** — The review page is now always served over http, so its verdict buttons work wherever you read it — including a spec you have only just written, which previously had no page the server would answer for.
- **New** — Re-validating a spec now ends on the same review page, showing what drifted and what was rewritten, so a refreshed spec is read before it is committed.
- **New** — A spec can now be reviewed on the same page as everything else, before any work starts — including one still in the backlog with no branch of its own. The page shows the spec's own documents and nobody else's, even when several specs are being written in the same checkout.
- **New** — When a verdict cannot be delivered, the review page now says so where you are looking rather than in a grey footnote — and tells you which failure it was: a server that has moved, a pass the engine refused, or a request that never arrived. Your verdict is not lost: the box hands you the command that carries it, and the buttons stay live.
- **New** — Two repos on one machine no longer compete for the review server's port. Each gets its own, derived from its path and the same on every run, so a review link you handed out yesterday still opens today. Pin review.servePort to a number if you want a fixed one.
- **New** — The review page header now names the phase you are reviewing and lists its tasks — ticked and unticked — with the tracker ticket linked from the title, so a mid-phase diff shows what is and is not covered. On a page opened from a file, the buttons that need a server are hidden and the copyable commands line up in one place.
- **New** — One command now answers "is any review waiting anywhere?" — "skitterspec spec-env status", or "spec-env review waiting" on its own. It finds passes for specs you already finished and tore down, which is where they hid: a verdict you sent while nothing was listening used to be invisible unless you re-rendered that one spec. Starting or continuing a spec reports them too. Nothing is ever picked up on your behalf; each is listed with its code so you can claim it or disown it.
- **New** — Waiting for you to press a verdict is now one command the engine owns, instead of a watcher improvised for each run. Those improvisations failed silently — one could never match at all and spun for five minutes looking exactly like patience — so a verdict you sent could go unheard until you asked about it. The wait also says out loud that it has started, and by default lasts as long as your session rather than giving up after an hour.
- **New** — Reading a review as a local file now gives you a runnable command per verdict — "/spec-reviewed commit", labelled with the same "Commit & Continue" wording the buttons use — each with its own Copy button, instead of a button that only puts a wall of JSON on your clipboard. Tick an accept or write a note and it goes back to handing over the full pass, because a command line cannot carry your notes and it tells you so rather than dropping them.
- **New** — A review page rendered part-way through a run now offers Continue - "I have read it, carry on" - instead of a Commit button that would be the wrong verb for unfinished work. It can never clear the gate a finished phase arms, so a phase that ended still owes you a verdict.
- **New** — When a phase is waiting on you, the terminal now says so in a banner you cannot scroll past instead of a row in a table. Sending a verdict closes the review page and tells you what you chose — the same message is there if you come back to it, with the buttons safely shut and the diff one click away.
- **New** — You can now review from a phone that is nowhere near your
- **New** — A phase waiting on your verdict now holds against a plain git commit as well as the spec commands, so the review is hard to walk past by accident. It never blocks work on another branch or another spec, and anything it cannot determine lets the commit through.
- **New** — Finishing a phase now hands you the diff and waits — press a verdict on the page and the work carries on from there, with no command to remember. Reviewing from a phone keeps your ticks between refreshes, and the history line says what actually happened rather than calling every decision a discussion.
- **New** — A phase that has ended now owes you a verdict before its work is committed, so reading the diff becomes the normal way out of a phase rather than something to remember. Moving on without one is still one command away, and records the reason.
- **New** — The review page now opens with what the change is for -- the problem it solves, the surfaces it touches, and the goal and tasks of the phase you are looking at -- before the first filename.
- **New** — After sending a review from the page, it now hands you the exact command to run — one tap to copy where your browser allows it, and ready-selected text where it does not.
- **New** — On the last phase of a spec, the review page's Commit & Continue button now says there is no phase left instead of offering to build one that does not exist.
- **New** — A review now ends in what it will do: Commit, or Commit & Continue, which commits and then builds the next phase so you never have to come back to the terminal to keep going. Request changes and Discuss first are unchanged.
- **New** — A review you approve on your phone is held by skitterspec until you confirm it in the session. Claude tells you the code it sees and you check it against your screen, so an approval from anyone else on your network cannot reach your review.
- **New** — Reading a review on your phone no longer means pasting a wall of JSON back. A served page sends the pass to skitterspec itself and shows you a six-digit code; read the code out and Claude picks it up, so your marks and notes never pass through the model at all. Opening the page as a local file still copies to your clipboard as before.
- **New** — A review server left running across an upgrade is now replaced automatically, so you stop reading pages drawn by the old version. The link you already have open keeps working.
- **New** — A review page now says which version of skitterspec drew it, so a page served by a server left running across an upgrade is recognisable instead of silently out of date.
- **New** — A review page now ends in a decision instead of a copy button. Approve commits the work through your own commit skill, Request changes sends it straight back to be worked, and Discuss first reports and waits. Approve is unavailable while a comment is still unresolved — you asked for something, so it cannot also be fine — and files you never ticked never block it.
- **New** — Tearing down a spec now tells you when it published a page that will outlive it, with the link and where to delete it, instead of leaving one up with nothing to find it by.
- **New** — When you are reading from somewhere other than the machine holding the page, skitterspec now says so instead of handing you a link that cannot open, and points at the local server instead.
- **New** — Publishing a diff page no longer needs it taken apart by hand first. `--publish-copy` writes a copy shaped for an artifact host, and gets it right even when the diff itself contains HTML.
- **New** — You can now read every spec's diff from one local server with `skitterspec spec-env review serve`, rendered fresh on each request so it is never out of date. Serving on your network with --host 0.0.0.0 prints a URL your phone can open, guarded by an unguessable path.
- **New** — Fixing a bug or a hotfix now ends the same way a phase does, with the diff page rendered and offered. A hotfix's diff is also measured from the release tag it was forked from rather than from the main branch, so it no longer shows commits the fix never touched.
- **New** — Reading a phase's diff no longer goes blank the moment you commit it. With nothing uncommitted, the page shows everything the spec has changed since the base branch and tells you that is what you are looking at, so there is no flag to remember after a commit.
- **Fixed** — Turning on remote review from a worktree no longer edits the shared config on your main branch. It applies only to that spec, and if a review is waiting it publishes the page and shows you the remote link straight away.
- **Fixed** — On the review page the diff panes are now laid out in the same order as the file list beside them, so the highlight marking the file you are reading walks steadily down the list instead of jumping about.
- **Fixed** — An armed review gate can now be cleared from anywhere with `spec-env review skip <spec> "<reason>"`. Previously the gate's own documented exit was unreachable for a spec whose worktree had been removed, leaving an armed gate nothing shipped could clear.
- **Fixed** — The review page's "Commit & put it live" button works again. It was offered only at the end of a phase, where the review gate refused the very commit it depends on, so every press ended in a refusal. The phase still owes you a verdict afterwards.
- **Fixed** — Writing a note on the review page now wraps inside the pane instead of running off to the right, and pressing a verdict while text is still sitting unadded in the box warns you rather than silently throwing it away.
- **Fixed** — A review page opened for a freshly written spec now shows the spec on it. A tracker snapshot sitting beside the spec used to flip the page to the phase view, where every file is bookkeeping — so the page loaded with an empty main column and the wrong verdict buttons. A change that is nothing but spec documents now opens too, rather than folding all of itself away.
- **Fixed** — The review server's index page no longer fails to render in a project that names its companion files by tracker id.
- **Fixed** — A review page you send from your phone now tells you what actually happened to it. When Claude picks the pass up — which is the normal case while a phase is waiting — the page says so and asks nothing of you. The "/spec-reviewed" command only appears when the pass really is still sitting there unclaimed, and it now sits inside the "You chose" box as a green call-to-action rather than a grey line under a bar that has just closed. The command is plain text with a Copy button, so tapping it no longer raises your keyboard.
- **Fixed** — The commit review gate now installs when you upgrade an existing project, not only on a fresh init, and its hook no longer crashes in projects that use ES modules.
- **Fixed** — A waiting review now gives you one link — the page you can actually open — instead of two that behave differently. Publishing is kept for when your machine cannot be reached at all.
- **Fixed** — When a review page is published for reading elsewhere, the report now tells you the verdict needs picking up with /spec-reviewed rather than implying it will be noticed on its own.
- **Fixed** — A review page drawn from a working copy now says it is an unreleased build instead of reporting a version number that was never released.
- **Fixed** — A finished review no longer leaves an empty input box under the verdict buttons.
- **Fixed** — Finishing a review now leaves one clear statement of what you chose, instead of the same fact repeated in four places with a Copy button for a command you were about to type anyway.
- **Fixed** — After sending a review from the page, it now tells you to run /spec-reviewed rather than asking you to mention the review yourself.
- **Fixed** — skitterspec no longer hands you a review URL when the server failed to start. A port held by something else is detected before launch, and a daemon that dies on startup is reported instead of being mistaken for a working one.
- **Fixed** — The review page link now matches where the server is actually listening. If it is only reachable on this machine it says so and tells you how to open it up, instead of handing you a network address your phone cannot reach.
- **Fixed** — The review page no longer breaks after you finish a spec. The server that renders it is now owned by your main checkout, so tearing down a worktree can't leave it serving errors for every spec.
- **Fixed** — When you tear down the last spec, Claude now tells you the local diff server is still running and how to stop it, so a server it started for you does not quietly outlive the work it was serving.
- **Fixed** — The diff link you get when reading remotely now points at your real network address rather than whichever adapter happened to be listed first, so it opens on your phone even with a VM or VPN running. Any other addresses are listed underneath in case the guess is wrong.
- **Fixed** — When you are reading from your phone or over ssh, the diff link now opens — Claude stands the local review server up for you and hands you a URL that works, instead of a file path on a machine you are not sitting at.

### Rules
- **New** — Every spec skill now ends with the same short report block — a verdict, the fields that matter, and a Follow-ups line that is always present — so you can tell at a glance whether a run worked, half-worked, or refused before touching anything.

### Sanitise
- **Fixed** — spec-sanitise no longer corrupts blockquotes or tables, and now refuses to write a file if a reflow would alter its structure.

### Serve
- **Fixed** — A review page opened over http now offers the same verdicts as the page on disk. Work with no spec offered "Commit & Start" — putting a spec in flight that does not exist — and a page rendered mid-phase offered to commit unfinished work.

### Skills
- **Action required** — Starting a spec is one command again. In worktree mode /spec-start provisions the spec, promotes it and opens a session in its worktree — no /spec-live in the middle and no second run to finish the job — and your main checkout stays free for other work.
- **Action required** — /spec-go is replaced by /spec-start (begin a spec on your checkout) and /spec-next (build the next phase). One checkout holds one spec in flight, so starting a second refuses instead of moving your unfinished work. See MIGRATION.md.
- **Action required** — The everyday surface is now five commands — spec, go, connect, commit, complete. Provisioning folds into /spec-go and teardown into /spec-complete/-cancel, so /spec-env, /spec-env-down and /spec-ready are removed; grooming is part of /spec. New /spec-connect points your normal localhost URL at a spec's dev servers to test a worktree live.
- **New** — Starting a spec, a bug or a hotfix no longer stalls on a secrets guard: the skills set the worktree up with one engine call that names no .env file.
- **New** — /spec-complete, /spec-to-main and /no-spec now run your afterLand commands once a land succeeds, so a pending data migration runs on your dev database instead of being forgotten.
- **New** — Fixing a bug or shipping a hotfix now waits for your review verdict instead of finishing without one, so a button you press on the page always carries the work on. A commit in that spec's worktree is held until you send a verdict or record a reason for moving on.
- **New** — A finished phase can now end in a set of options -- pick up your review, commit, commit and continue, or discuss -- instead of a line to retype. Reports also gain a short note of what the run hit on the way.
- **New** — Typing /spec-reviewed now picks up your waiting review and acts on it straight away. You are only asked which one when two are waiting, and the six-digit code is there to tell them apart.
- **New** — You can now paste the six-digit code from a review page straight into /spec-reviewed to pick up that exact review pass.
- **New** — /spec-reviewed can now pick up a review for a spec you are not currently working in — name the spec or its ticket, and it offers to move you to that spec's worktree first, since committing the review has to happen there.
- **New** — After approving a review on your phone, type /spec-reviewed and Claude picks it up — no need to mention that you approved it, and no six-digit code to type unless more than one review is waiting.
- **New** — Questions a spec skill asks you now read as questions rather than as code samples, so an offer is answerable instead of something to scroll past.
- **New** — Spec skills no longer narrate their way through a run — they work quietly and tell you what happened at the end.
- **New** — Starting a spec now brings the review page server up for you, from your main checkout, so the page is ready to open on your phone before the first phase is built.
- **New** — Spec skills now finish with a readable table — the ticket, the branch, what was built, the tests and the one thing to do next — instead of a block that looked like source code, with the offer to review the diff in it rather than lost underneath.
- **New** — Every spec skill now finishes the same way — a verdict, the fields that matter for that skill, and a Follow-ups line that is always there — instead of a differently-shaped paragraph each run.
- **New** — The skills now offer whichever way of reading a diff will actually work where you are — the local file, or the server — instead of always handing over a file:// link.
- **New** — Starting a spec in worktree mode now offers to build phase 1 there and then, instead of always stopping to hand off. Say no and you get exactly the old ending -- a provisioned worktree and its path -- so the choice is yours each time.
- **New** — You can now build a phase in a worktree your session is not sitting in, with /spec-next --worktree <path>. The build checks afterwards that nothing was written into your main checkout by mistake, and says so before you commit.
- **New** — Starting a spec now updates its tracker issue straight away. The workflow state and the assignee no longer wait for the first phase to begin, which in worktree mode could be hours later or never.
- **New** — Finishing a phase now leaves the page already written and tells you where it is, with the written review offered rather than assumed -- so looking at what was built is one line away instead of something you have to remember to ask for.
- **New** — /spec-diff now writes a review of a spec's diff onto the page alongside the code -- a short read plus flagged, confirm and good notes against the files they are about -- and can publish it so you can read the whole thing on a phone.
- **New** — Starting a spec now records who is building it, and its Linear issue is assigned to them on the next push. Nothing is asked when your API key already says who you are, and a start never fails over it.
- **New** — Completing or cancelling a spec from inside its own worktree now returns your session to the main checkout first, instead of leaving it in a directory that no longer exists.
- **New** — Starting a spec no longer opens a second terminal — the session you type /spec-start into becomes the spec's worktree, so you carry straight on with /spec-next in the same tab.
- **New** — A new /spec-start puts one spec in flight on your checkout and builds its first phase. It refuses while another spec is in flight rather than moving your unfinished work, and tells you how to free the workbench.
- **New** — A new /spec-next builds the next phase of whichever spec is in flight on your checkout, and says so plainly when none is, rather than guessing from the conversation.
- **New** — Starting a spec now opens the worktree session for you instead of printing a path to copy, when your project configures an opener. You still re-run /spec-go there, and an empty opener setting keeps the old printed-path behaviour.
- **New** — Claude no longer offers to run the Linear sync and land commands on its own — you type them when you want them, which also frees up context in every session.
- **New** — /spec-connect and /spec-live now run their command directly instead of going through Claude first, so they respond faster and cost far fewer tokens. Both are commands you type yourself.
- **Improved** — Writing or reviewing a spec no longer costs a round trip per question. /spec and /spec-review now put independent questions to you together, and only ask one at a time when an answer genuinely changes what comes next.
- **Improved** — Skill descriptions and the CLAUDE.md section skitterspec installs are much leaner, so every session spends less of its context on the spec workflow before you have asked for anything.
- **Fixed** — /spec-bug now provisions its own worktree before it writes anything, so a project with the main guard installed no longer has the skill denied on its own first step.
- **Fixed** — The last line of a spec report now tells you to commit before the step it names. Skills that deliberately leave your work uncommitted were pointing straight at commands that refuse a dirty tree.
- **Fixed** — When /spec-diff acts on your review notes for a spec whose worktree you are not sitting in, the fixes are now proven to have landed in that worktree rather than on your base branch.
- **Fixed** — Building a phase with a bare /spec-next from outside the spec's worktree now takes the same safeguards as passing the worktree path explicitly, so a stray edit can no longer land on your base branch unnoticed.
- **Fixed** — Completing or cancelling a spec now commits only that spec's own files. Running two sessions side by side no longer risks sweeping a spec you are part-way through writing into someone else's commit, under someone else's ticket.
- **Fixed** — Claude now hands you the working diff link directly when you are reading remotely, rather than telling you to start a server yourself. Publishing is still only ever done when you ask for it.
- **Fixed** — /spec-next now picks up the single spec you have in flight from anywhere in the repo — after clearing the context, from a new terminal tab, or the next morning — instead of refusing until you move into its worktree. With several specs provisioned it still names them and refuses rather than guessing.
- **Fixed** — Completing or cancelling a spec from inside its own worktree no longer strands the session on a deleted directory, where every command after teardown failed.
- **Fixed** — The /spec-init skill no longer tells you to verify a skill that was removed in 3.0 — it lists the nine lifecycle skills that actually ship, so repairing a project's setup stops hunting for one that cannot resolve.
- **Fixed** — Starting a spec now hands you into its worktree instead of driving it from the main checkout, so your terminal's uncommitted- changes view follows the spec you are building rather than reporting a clean main for the whole spec.

### Spec
- **New** — A refusal now offers the way out of itself. A spec whose worktree has uncommitted work offers to commit it and go live, and a phase still awaiting a verdict offers to commit without reading the diff — recorded as such, and asked only once.
- **New** — Completing or cancelling a spec now tells you when a review pass is still waiting for it, before the worktree goes. Nothing is lost either way — a pass can still be disowned afterwards — but this is the last point at which a commit verdict can actually be acted on.
- **New** — Mechanical work that does not warrant a spec — a version bump, a lockfile refresh, a rename — now has its own lane. /no-spec gives it a branch, a worktree and a review page like any phase, so it never has to be done on your base branch.
- **New** — Writing a spec no longer leaves your base branch dirty while you read the review page. The spec is authored on its own branch in its own worktree and lands as one commit when you send a verdict, so you can cut a release in the middle of grilling a new spec.
- **New** — Writing a spec now ends on the same review page as everything else, with buttons that commit it — or commit it and put it straight in flight. A spec no longer reaches /spec-start uncommitted.
- **New** — You can now start a spec straight from a Linear issue — `/spec SKI-123` to adopt one by id, or `/spec --from-issue` to browse issues filed by the web app and pick one. The issue becomes the spec's own issue, so the reporter's thread, comments and links all stay put.
- **New** — Every spec now shows its Name in the header -- the exact handle you paste into /spec-go and the other lifecycle commands, so you no longer have to hunt for the folder name.
- **New** — New specs now carry a scannable Impact map on their overview — a Surface/Change/Detail table naming the endpoints, schemas, DB tables, domain objects, routes and business rules a change touches, so you can eyeball where a spec got something wrong without reading prose. /spec-review re-checks it against the code.
- **Fixed** — Starting a hotfix no longer risks silently mislaying the new spec's files one folder too high. The worktree's spec bucket is now created before the stub is moved into it, which matters most for a hotfix, since it forks from an old release tag where that folder is usually absent.
- **Fixed** — /spec-review now tells you that a phase's status lives in its heading emoji, and to carry each phase's real status across when it splits a legacy spec into phase files. Previously a finished phase could be written up so that only the file itself knew, and your tracker mirrored it as not-started.
- **Fixed** — /spec-complete and /spec-cancel now commit the bookkeeping edits they make themselves, so finishing a spec lands the branch in one go instead of stopping to ask you to commit first. Work you had already left uncommitted still halts them, which is what that check was for.

### Spec Cancel
- **New** — Cancelling a spec whose work was never published now tells you the worktree is the only copy and offers to publish the branch first, instead of only mentioning the flag that throws the work away.

### Spec Complete
- **New** — Completing a spec now tears down its worktree and branch on its own once the work has landed and the tests are green, instead of stopping to ask. Pass --keep-env to hold on to the worktree.

### Spec Env
- **New** — Continuing a spec you'd taken live with /spec-live now just works — /spec-go keeps building on the running instance instead of sending your edits into a stale worktree where commits could go missing.
- **Fixed** — `spec-env up` no longer reports success for a worktree it has not created. It now states plainly that its plan created nothing, and each command it prints steps into the worktree first — so a step run from the wrong place fails loudly instead of quietly acting on your main checkout and leaving you to commit on main.
- **Fixed** — Completing a spec you'd taken live no longer risks silently dropping your commits — if work would be lost, the tool now stops with a clear message and recovery steps instead of finishing as though nothing was left to land.

### Spec Hotfix
- **New** — New /spec-hotfix workflow for production hotfixes. Give it the tag prod is running (e.g. /spec-hotfix v33.16.4 login-crash) and it builds the fix on that exact released version in its own worktree, test-first. /spec-complete then tags a new patch release for your CI/CD to deploy (you push it) and cherry-picks the fix back onto main for the next release — with --also <tag> to patch extra lines like test or demo.

### Spec Next
- **New** — At the end of a phase you are now asked, in plain words and as the last thing you read, whether you want a written review of the diff page — instead of a link quoted in the middle of a long report.

### Spec Start
- **New** — Starting a spec now leaves you in its worktree, so you can build its first phase by typing /spec-next with no arguments instead of opening a second session.
- **New** — Starting a spec no longer pushes its branch to the remote. The branch and its commits stay on your machine until you publish them yourself, and the command to do that is printed when you want it.

### Spec To Main
- **New** — You can now land an in-progress spec's branch onto main without completing it, using /spec-to-main. It rebases and fast-forwards your work onto the base branch so you can run it in CI or a shared test environment mid-spec, then keep going and land again as you add commits, while the worktree and spec stay in place.

### Spec workflow
- **New** — /spec-bug now runs the failing test and fix on the bug's own worktree branch when per-spec isolation is enabled, keeping main clean and landing each fix as one reviewable PR — pass --no-worktree to fix in place.

### Sync
- **Action required** — spec-push now refuses to push when your configured Linear state names have not been checked against the workspace, and when one is wrong it tells you which states you actually have and offers to fix your config. Previously Linear silently ignored an unknown state, so the push looked clean and the issue never moved. Pushing via the CLI directly now needs --workspace-states or --skip-state-check.
- **Action required** — The Linear provider now ships one-way: /spec-push sends a create/update plan up and /spec-status is a read-only drift report; /spec-pull is removed. spec-sanitise is optional (with a new --exclude).
- **Action required** — Linear sync is now one-way — the repo is the single source of truth and Linear is a generated mirror. Content is never read back or merged, so the round-trip corruption class is gone. Issues get a short first-sentence title with the full task text as the description.
- **New** — If someone edits a spec's ticket description in Linear, /spec-status and /spec-push now tell you before the next push replaces it, with a link to go and read what they wrote. The push still goes ahead — the repo stays the source of truth — it just no longer happens silently.
- **New** — A project can now tell skitterspec it does not own a synced field, with "none" in sync.fieldOwnership — the field is left alone in the tracker rather than written or cleared.
- **New** — You can now ask the spec listing for just your own work, or a teammate's, and filter it to what is in progress — and it tells you plainly when it cannot work out who you are instead of quietly showing you everyone's.
- **New** — A spec that is in progress now shows which phase is live and who holds it, so "what is Jane on" is answered by the listing itself rather than by opening the issue.
- **New** — A spec's Linear issue can now be assigned to whoever is building it, and hands itself back when the spec completes. Turn it on with "assignee": "push" in linear.config.json; without it nothing changes. An issue somebody assigned in Linear is never overwritten.
- **New** — A new spec-sync stage command moves the tickets a release contains onto one of your declared deployment stages, so a pipeline can mark work as reaching test, demo or production. It reports what it will do and changes nothing until you pass --apply, and it names every ticket it declines to move along with the reason, so nothing is skipped silently.
- **New** — Projects can now declare their own deployment ladder in linear.config.json — the stages a ticket moves through after its spec is complete, such as on test, ready for demo and live. The stage names are checked against your Linear workspace alongside the lifecycle states, so a renamed column is caught instead of silently moving nothing, and spec-sync states now prints the whole configured vocabulary.
- **New** — A bug fixed start-to-finish in /spec-bug or /spec-hotfix now shows up in Linear with its tasks ticked, instead of staying open there until someone pushed by hand.
- **New** — Linear now follows your phases as you work. A phase sub-issue moves to In Progress when the phase starts and to Done when it finishes, instead of sitting in Backlog until the whole spec completes.
- **New** — After installing, skitterspec now tells you how to set up tracker sync, and the setup guide leads with `/spec-linear-setup` — with the by-hand walkthrough kept for anyone not using Claude Code.
- **New** — /spec-push and /spec-status now name which phase mode a spec resolved to and the bucket that decided it, so an issue that mirrors without sub-issues reads as deliberate rather than as phase files that failed to parse.
- **New** — Phases can now be mirrored as sections of a spec's own Linear issue instead of separate sub-issues, and the choice is made per lifecycle bucket — so finished specs can push as one readable issue while active work keeps the assignable sub-issues agents pick up.
- **New** — You can now start a hotfix straight from the issue that reported it — /spec-hotfix v33.16.4 SKI-123, or /spec-hotfix SKI-123 to be asked which version production is running. The issue becomes the hotfix's own issue rather than a second one, and any version the report mentions is offered as a suggestion when picking the release to patch.
- **New** — Bug and hotfix specs are now linked to Linear when they are created, so a spec written mid-incident no longer stays invisible in the tracker, and reviewing a spec refreshes what it changed. Together with completing and cancelling, every command that moves a spec through its lifecycle keeps the mirror current on its own.
- **New** — Completing or cancelling a spec now updates its Linear issue as part of the same command, so a finished spec no longer sits in the tracker as In Progress until someone remembers to push. Specs that were never linked are left alone, and a failed push is reported without stopping the spec from completing.
- **New** — Adopting Linear sync on a long backlog no longer costs a call for every phase of every unstarted spec. Set mapping.phases to "deferred" and a spec in the backlog mirrors as the issue alone, keeping its phase list in the description; its sub-issues are created when you start the work.
- **New** — Pushing a spec that was linked under the pre-9.0 Linear model now stops with a warning naming how many live objects would be abandoned, instead of silently creating a second mirror.
- **New** — Pushing a spec no longer hand-edits ids into each file — one spec-sync stamp call writes them all, and refuses outright if any id or phase reference is wrong, so a typo can no longer leave a spec half linked and mint a duplicate issue on the next push. This also fixes the CLI silently reporting success on failure: a bad workflow-state name in your config now stops the push, as it was always meant to.
- **New** — A phase's task list now appears inside its sub-issue in Linear as a read-only checklist, so a sub-issue is more than a title and a single line. Ticking a box in Linear changes nothing — the repo stays the source of truth and the next push overwrites it. Set mapping.tasks to "none" for the old behaviour. Your first push after upgrading reports every existing sub-issue as an update; they update in place and no duplicate issues are created.
- **New** — A phase whose heading is missing its status emoji, or whose heading disagrees with its Status line or the overview phase index, now warns when you run spec-sync. Previously a finished phase could mirror to your tracker as not-started with nothing looking wrong anywhere. Nothing is blocked and no exit code changes — the warning only makes the mismatch visible.
- **New** — When a spec's Linear issue is first created you now choose which Linear Project it belongs to, from a searchable list of your team's projects with an explicit "None" option. The choice is applied once and never stored in the spec, so re-homing the issue in Linear later is not undone by the next push.
- **New** — A new `skitterspec spec-sync linked` command lists every spec alongside the Linear issue it is linked to, so you can see at a glance which specs have been pushed up and which have not.
- **New** — Long tasks get a cleaner Linear issue title — cut at a natural clause boundary instead of mid-phrase, with the full text still in the issue description.
- **New** — Task text that wraps at a hyphen (state-entry-with-assignment) no longer gains a space when synced, and Linear project statuses now use the correct names so status changes actually take effect.
- **Fixed** — Cancelling a spec now closes its unfinished phase tickets too, instead of leaving them open in the backlog.
- **Fixed** — A push now warns when a phase ticket was edited in the tracker since the last push, before it replaces that edit, as it already did for the spec ticket.
- **Fixed** — A phase file that loses its Linear id — to a hand edit, a bad merge, or a tool that rewrites the file — no longer gets a second sub-issue created for it. The push says which phase lost its stamp and which issue it belonged to, so you can put it back.
- **Fixed** — `spec-sync ref` now takes a spec name, so a commit belonging to a different spec than the branch you are standing on — a backlog spec written part-way through another — can be stamped with the right ticket instead of the branch's. A misspelt spec name now fails outright rather than quietly handing back the branch's ref.
- **Fixed** — Editing a finished spec no longer pushes its workflow state back to Linear, so a ticket a deploy pipeline has moved on stays where it is instead of being dragged back. A spec sitting on one of your declared release stages is now reported as being at that stage rather than as drifting from the repo.
- **Fixed** — The phase-status lint no longer warns about a spec whose overview writes a phase status in words rather than the status emoji. It used to read the unrecognised cell as not-started and report the overview disagreeing with a value nobody had written, on every push and status read of a perfectly healthy spec.
- **Fixed** — Pushing a spec whose phases already exist in Linear no longer reports every one of them as a possible stale reference. That warning fired on every push after the first, and its own advice to re-push simply reproduced it; a genuine mismatch is still reported.
- **Fixed** — Phase sub-issues in Linear now mirror the whole phase file instead of only its goal line and checkboxes. Prose, extra sections, and the tables or code blocks written underneath a task all reach the mirror, and task markers your project uses beyond [ ] and [x] — such as [~] — survive as written. Previously all of that was dropped silently and the push still reported success.
- **Fixed** — /spec-push now checks that Linear stored what it was sent and warns you if any text was lost, instead of reporting success on a mirror that quietly dropped characters. It compares the words and ignores the reformatting Linear normally applies, so it only speaks up when something is genuinely missing.
- **Fixed** — Tables written inside a numbered or bulleted list no longer lose characters when pushed to Linear. Linear's parser drops the first few characters of every data cell in a nested table, so they are now sent as a bullet list (or a code block when they have more than two columns), which Linear stores exactly as written. Your spec files are not changed.
- **Fixed** — Notes and sub-lists written under a task now appear in the Linear mirror as the bullets you wrote, never as extra tasks.
- **Fixed** — Notes written underneath a task in a spec phase no longer vanish from the Linear mirror — sub-bullets nested under a task are mirrored alongside it.
- **Fixed** — A task written with a numbered bold label like "**1. Schema additions**" now pushes to the tracker with a clean plain-text title instead of a broken "**1".
- **Fixed** — A checklist or heading shown as an example inside a code block in a spec is no longer mistaken for real content, so pushing to the tracker no longer creates phantom issues or mis-scoped descriptions.
- **Fixed** — Nested sub-tasks written under a task in a spec are no longer folded into their parent, so pushing to the tracker keeps every sub-task as its own issue instead of orphaning them or duplicating the parent.
- **Fixed** — A task whose wrapped text continues onto a line starting with -, *, + or a number is no longer truncated, so pushing it updates the existing Linear issue instead of creating a duplicate.
- **Fixed** — A bold, italic, or link span that wraps across two blockquote lines no longer pushes a stray `>` into the Linear project description.
- **Fixed** — Pushing a spec no longer overwrites a Linear project's priority or labels, and the phase list no longer appears twice in the mirror (once as prose, once as milestones).
- **Fixed** — Spec sync no longer corrupts bold, italic, or link text that wraps across a line break when it round-trips through the tracker, and a new spec-sanitise command repairs any spec files already affected.
- **Fixed** — Task bullets and phase goals that wrap across several lines now sync to Linear in full — issue titles and milestone descriptions no longer stop mid-sentence at the first line break, and pulling an edit back rewrites the whole bullet instead of stranding its continuation lines.
