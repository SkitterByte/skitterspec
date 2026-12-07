# Phase 3 — Groups and action types ⬜

> Spec: [00-overview.md](00-overview.md)

**Goal:** the board hands the page everything it draws, with no verb mapping
left to the page: group, action type, start command and sentence, proven by
`env-board.test.js`.

## Tasks

- [ ] Regroup in `env/inflight.js`: Needs you keeps `verdict`, `claim`,
      `complete`, `next`, `ask`, `due`, `idle`, `cannot-tell`; `start` and
      `blocked` go to Backlog; `held` and `parked` to Parked. Anything
      unknown stays Needs you
- [ ] Stamp each Needs you row with its action type (decision 5):
      `verdict`→review, `claim`→pickup, `next`→continue,
      `complete`→complete, `due`/`ask`→check, everything else→look.
      Reserve `question` and `steps` in the table with no verb yet
- [ ] Add a full start command to every row: `cd <project> && claude
      "<slash command>"`; for a due parked spec,
      `/spec-resume <spec> <what happened>` with the blank left for the reader
- [ ] Add a sentence to every row in place of the board's shorthand
      (decision 9); keep the terminal board's own text as it is
- [ ] Update `status --board` text to the five groups; `docs/reference.html`
      and `docs/hub.html` where they name Waiting
- [ ] Tests in `env-board.test.js`: each verb's group and type; an unknown
      verb is Needs you as look (stays in Needs you, never dropped); a
      `/no-spec` row stays Running; the start command quotes a spec name
      with a space
- [ ] Run `pnpm build` and `pnpm test`; green before the phase is done

## Notes

- `ask` is the engine's "has this wait ended?" and is a Check, not a
  Question. `question` is kept for `feat-spec-page-questions`' agent
  questions (handoff, "A name clash to avoid").
- Untested: whether `claude "/spec-resume …"` runs a slash command as the
  first prompt. Try it once by hand before the page relies on it, and say
  what was seen in the Changelog.
