# Hub design: handoff to Claude Code

The agreed design for `epic-hub`: the hub and the per-spec page, phone and desktop.

- Canvas, every screen: https://claude.ai/artifact/F3vMndKgAindbwJfq5s8z8
- Design system, for later changes: https://claude.ai/artifact/VYdTQQDCtTeSjaoT5w7YdH
- Here: `tokens.css`, `hub.css`, and `pages/`, one static page per screen. Open any of them in a browser. Names starting P are phone, D are desktop.

This folder is `tmp/hub-design/`, which git ignores. Copy what a spec needs into that spec's own `design/` folder in its worktree. Nothing here has touched a branch.

The pages are drawings with invented data. Take markup and classes from them; do not ship them. No page has working JavaScript.

## Decided since the specs were written

1. **Numbers, not animal names.** A session is `LSC 1`, shown as a badge in front of the spec name everywhere.
2. **The spec page is tabs**: Steps, Questions, Review, then a divider, then Summary, Spec, History. It opens on the one that needs the reader.
3. **There is a desktop layout.** One column below 760px wide.
4. **“Something went wrong”** is on every step that sends something back.
5. **Three additions**: Next for you, Since you were here, and the phone's split between what can be done there and what is better at the desk.

## Where this disagrees with the specs

Settle these with Reuben and update the specs before building. None has been changed yet.

| Spec | It says | The design says | Suggested |
| --- | --- | --- | --- |
| feat-agent-names, decision 3 | Names come from a list of words | Project code and a number | Lowest free number per code. The pool rule already there still fits |
| feat-agent-names, decision 2 | Title is `<code> <name>`, and never changes | Reuben's example had the spec name in the title too | Tab title `LSC 1` only. With the spec name in it, `/clear` or a spec switch makes it stale again, which is the bug that spec exists to fix. The hub shows `LSC 1 feat-…` |
| feat-hub-page, 01-design choice 1 | One column at 860px, no second layout | Desktop layouts | Amend choice 1 |
| feat-hub-page, 01-design choice 5 | Steps are an accordion | One step per screen on a phone; list beside step on a desktop | Amend choice 5 |
| feat-hub-page, phase 3 notes | No script on the page | Copy, Paste, saved drafts | Add script on the spec page only; the hub can stay script-free until inline answers |
| feat-hub-verdicts, decision 3 | Free text is never answered inline | The hub's detail pane has a note field | Leave the field out on the hub and link to the spec page, or relax the decision |
| feat-spec-page-questions, phase 5 | Pass or fail | Pass, fail, or problem | Add problem to the store and to what the skill may record |

## Gaps in the design

- **Ready to start.** The built hub has a closed group for backlog specs and the design does not show it. Keep it, closed, after Done today.
- **Two ages.** The board is re-read every 20s and the day every ten minutes, so the Day view needs its own “read at”.
- **Review and History tabs** are not drawn. Review is the page that exists; History is the Timeline component.
- **Commands** in the mock-ups: `skitterspec hub start` is real. The review-server and resume commands are placeholders; use what the engine prints.

## What belongs to which spec

| Screens | Spec |
| --- | --- |
| DHubStatus (as links, no inline answer), DHubProject, DHubDay, PHubStatus, PHubProject, PHubDay, PNothing | Built as one column in feat-hub-page; the restyle needs a home. Suggest a new member of epic-hub, because feat-hub-page is at its last step |
| PHubAgents, session badge, PGone | feat-agent-names |
| PQuestions, DQuestions, PSummary, DSummary | feat-spec-page-questions, phase 2 |
| PStep*, DStep* | feat-spec-page-questions, phase 5 |
| PSpec, DSpec | feat-spec-page-questions, phase 6 |
| DHubStatus's answer pane, IdeaNext | feat-hub-verdicts |
| PDown | Later. A server that is down cannot serve its own error page, so this needs a service worker |

## Behaviour the pictures cannot show

**Copy** copies the script exactly as written, with no prompt or trailing space. Say “Copied” for two seconds.

**Paste** reads the clipboard into the box. `navigator.clipboard` needs HTTPS or localhost: over plain HTTP on the LAN it is missing, so hide Paste and fall back for Copy.

**Drafts** of a result or an answer are kept in `localStorage`, keyed by spec, step and script, until sent. They do not cross devices, so “You left a draft” shows only on the one it was left on.

**Result states**: empty, draft, sent, read, then pass, fail or problem. A sent result is read-only, with “Send a new result”. Keep earlier attempts.

**Something went wrong** posts `{kind: "problem", reason, text}` through the route a result uses, with the same validation. A pasted error sent as a normal result is judged as a problem too. A problem may come back with a replacement script, shown as a new box under the old one, which is marked Replaced. The step stays open. Screenshots are a new upload path: leave the button out until there is one, with a size limit and a type check.

**Passed** on a proof is disabled until a result is in, whatever the agent says.

**Blanks** in a message fill the preview as they are typed. Copy and “I have sent it” stay off until all are filled.

**Here or at the desk**: a step with a shell script is at the desk. So is a review over about 200 changed lines. All else can be done on a phone. It only sorts; everything still opens.

**Since you were here** needs the time this browser last opened this spec: `localStorage` is enough. Show it after two hours away.

**Next for you** goes in the order of the Needs you list, skipping anything skipped this visit.

## Rules

- Server-rendered HTML, one stylesheet, dependency-free JavaScript. No framework, web fonts or icon library. No emoji.
- `class="hub"` on the body, `tokens.css` then `hub.css`. The neutrals and blue match `assets/review/page.html` in both themes. `ground` is its `--bg`, `ink` its `--fg`, `sunken` its `--panel`.
- Every token is defined on bare `:root` first, as the review page's test requires.
- Targets 44px. Text 4.5:1. Fields 16px.
- Escape everything from an agent, a spec or a paste.
- Mono for names, scripts and results only.
