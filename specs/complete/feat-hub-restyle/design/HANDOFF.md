# Hub design: second handoff

This replaces the first handoff (now `tmp/hub-design-1/`). It is the revised design `feat-hub-restyle` is parked on. Reuben has agreed it, apart from the points under "To settle".

- Canvas: https://claude.ai/artifact/F3vMndKgAindbwJfq5s8z8, the top two rows. Lower rows are earlier rounds: ignore them.
- Design system: https://claude.ai/artifact/VYdTQQDCtTeSjaoT5w7YdH
- Here: `tokens.css`, `hub.css` and `pages/`, one static page per screen. `NP…` is phone, other `N…` is desktop.

The folder is git-ignored. Copy what a spec needs into its own `design/` in its worktree. The pages are drawings with invented data and no script: take markup and classes, do not ship them.

## What changed, and why

The first design was too large and bold, said the same thing several times, and gave the hub, review and spec pages three different looks. It also drew one list three ways (status, project, day).

Now it works like email: one list, one open item, the same everywhere.

1. **Four places:** Now, Today, Parked, Projects. A sidebar on a desktop, four buttons at the foot of a phone.
2. **One card** on every page. Project badge on the right, agent number under it.
3. **Status groups.** Now has Needs you (oldest first) and Running (by project). A project has all five: as columns on a desktop, folding on a phone.
4. **Eight action types** say what Needs you means.
5. **Parked is its own place.** A parked spec that comes due also shows in Needs you, as Check.
6. **Review is a tab of the spec**, in the same shell, with its verdicts fixed to the foot.
7. **Anything with no agent shows how to start one.**

## The action types

This is the contract between skitterspec and the page. Every Needs you row is exactly one. Drawn on `NActions.html`.

| Type | When | Agent stopped | Engine verb |
| --- | --- | --- | --- |
| Question | An agent asked and stopped | yes | new: `question` |
| Review | A phase waits for a verdict | yes | `verdict` |
| Steps | Something only a person can do | yes | new: `steps` |
| Pick up | A verdict was given and nobody was listening | no | `claim` |
| Continue | A phase is committed, or a wait is over | no | `next` |
| Complete | Every phase is done, or its PR merged | no | `complete` |
| Check | A parked spec is due | no | `due`, `ask` |
| Look | Skitterspec could not tell | no | `cannot-tell`, `idle`, anything unknown |

Orange when an agent has stopped, amber for Check, grey for the rest.

**A name clash to avoid.** The engine's `ask` already means "has this wait ended?". `feat-spec-page-questions` adds `spec-env ask` for an agent's questions. Keep the row verb for those `question`.

## Engine changes

In size order.

1. **The groups** (`inflight.js`). `NEEDS_YOU` holds nine verbs today. Keep `verdict`, `claim`, `complete`, `next`, `ask`, `due`, `idle` and `cannot-tell`, each with its action type in the JSON so the page does not map verbs itself. Move `start` and `blocked` to a Backlog group. `held` and `parked` are Parked. Anything unknown still lands in Needs you, as Look.
2. **A start command for every row.** The full line to paste: folder, `claude`, slash command. Today's `command` is the slash command alone. For a parked spec whose wait the user says is over: `cd <project> && claude "/spec-resume <spec> <what happened>"`, so the new session is not asked again.
3. **Three pick-up cases**, so the page knows what to draw: an agent is listening (buttons), open but not listening (the tab, and what to type), none (the start command). The first two need the heartbeat in `feat-agent-names`.
4. **PR landing.** `host.js` can already ask GitHub or Azure about a PR (`prFor`, `mergedAtHead`); the board does not. Open PR: Parked, "PR 91 to be merged". Merged: Complete. Ask in the background read only, as it is a network call per spec, and treat `cannot-tell` as today.
5. **Releases that check themselves.** For `--kind release` naming one of the user's own packages, look for the tag or version. Later; Check covers it until then.

## To settle with Reuben first

1. **How one shell spans several servers.** The list is the hub's; the spec, review and steps are pages on each project's own review server, at another address and token. Drawn literally, the reader pane crosses that line, which is why the built pages feel disjointed. Suggested: the hub also fetches a spec's page from its project's server and shows it inside its own shell, as `feat-hub-verdicts` already forwards answers. One address, one look, one write path still on the project's side. The other way is to give both servers the same shell and stylesheet and link across, which is simpler but changes address on every open. This decides the shape of everything else, so ask it first.
2. **Where a delay is saved.** "Ask me tomorrow" on a Check. `spec-env wait check` writes a date into the spec and commits it, which is heavy, and there is no session to do it. Suggested: in the hub's own state (`~/.skitterspec/hub/`). That is a second write route, and the epic says the hub has one.
3. **Where Yes is saved**, when a parked spec has no agent. Suggested: the same place, only so the page can show the start command. The spec itself changes when `/spec-resume` hears it.
4. **Agent numbers where a project has products.** Drawn as one code for the project (`LSC 1`) with the product as the badge. Reuben has not confirmed it.

## Changes to each spec

| Spec | Change |
| --- | --- |
| feat-hub-restyle | Decisions 3 to 7 describe the old layout. Replace `design/` with this. Status, Projects matrix and Day give way to Now, Today, Parked and a project board. Build the bottom bar. Suggest new phases rather than reworking phase 2 in place |
| feat-hub-verdicts | Decision 6, Next for you, becomes the previous and next arrows plus moving on after an answer. Decision 3 stands: the pane answers in full. On a phone the opened item is the pane |
| feat-spec-page-questions | 22: no divider, and on a phone one menu button replaces the tabs. 23: on a desktop the steps are a line across the top, not a list beside. 28: drop "here or at the desk"; "Since" is a list on Summary. Add the review restyle, which is in no spec today |
| feat-agent-names | No change to decisions. Its ages, numbers and Remote Control marker are on every card, so it matters more than before. Consider it next |
| epic-hub | Settle the shell question here. Add Parked, and the action types, as decisions |

## What the data does not have yet

- **Ages and "oldest first"**: the board carries no times. Until the heartbeat, use the commit or pass time where there is one, and say nothing where there is not.
- **Agent number, Remote Control, activity** ("Writing tests"): `feat-agent-names`. The marker shows when Remote Control is on, and nothing otherwise, as decision 9 there says.
- **Standup, start-here order**: not in the digest. Leave those blocks out until they are.
- **The day read takes minutes**, so Today needs its own "read at".
- **Plain words.** Cards need sentences ("Every phase is done"), not the board's shorthand ("7 of 7 ✅ · clean").

## Screens

| Page | Desktop | Phone |
| --- | --- | --- |
| Now | NNow | NPNow |
| Today | NToday | NPToday |
| Parked | NParked | NPParked |
| Projects, a project | NBoard | NPProjects, NPProject |
| Steps | NNow | NPItem, NPWrong, NPProblem, NPFail, NPMessage, NPWait, NPProof |
| Question | NQuestion | NPQuestion |
| Review | NReview | NPReview |
| Summary, Spec, History | NSummary, NSpec, NHistory | NPSummary, NPSpec |
| Check, and after Yes | NCheck, NPickup | NPCheck, NPPickup |
| Complete, with no agent | NReady | |
| Sections menu | | NPMenu |
| States | NCannot | NPGone, NPDown, NPNothing |

## Behaviour the pictures cannot show

- **Opening a spec** goes to the section that needs the user.
- **After an answer**, the next Needs you item opens. The arrows move without answering.
- **Groups** are `details`, so they fold with no script.
- **The page title carries the count**, `(9) Now`, so a browser tab shows it.
- **A passed check folds** to one line; it opens again on press.
- **Review**: verdicts are fixed to the foot. The report folds to a sentence, tests and tasks left, with "Full report". Bookkeeping files stay hidden, with a count.
- **Check**: Yes turns the card into Continue with a start command, and can be undone. Ask later takes a date. Stop asking leaves it in Parked with no reminder.
- **A parked spec is in one group on a board**: Needs you while due, Parked otherwise. The Parked page lists both.
- Copy, Paste, drafts, results, problems, blanks and Passed are as `feat-spec-page-questions` decisions 24 to 29 have them. The screenshot button is gone, as decision 29 says.
- **The hub being down** cannot be shown by the hub. NPDown needs a service worker. Later.

## To test

- `claude "/spec-resume <spec> …"` runs the skill as the session opens. Claude Code takes a first prompt that way; a slash command there is untested.
- `claude remote-control` in a project, so an agent can be started from a phone. Untested here.

## Building it

- `class="hub c"` on the body; `tokens.css` then `hub.css`.
- `hub.css` was generated from the drawings. It renders them correctly, but later rules override earlier ones. Flatten it as you build, and check against the pages.
- The sidebar and the bottom bar are separate markup. Render both and choose by width at 760px.
- Neutrals and blue match `assets/review/page.html` in both themes. Every token is on bare `:root` first.
- 44px targets on a phone, 32px for a mouse. Text 4.5:1. Fields 16px on a phone.
- Escape everything. No framework, web fonts, icon library or emoji.
