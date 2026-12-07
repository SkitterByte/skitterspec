---
github_issue_id: "#479"
---

# Phase 6 — Check and Parked ✅

> Spec: [00-overview.md](00-overview.md)

**Goal:** a due parked spec can be answered from the hub (Yes, Ask later,
Stop asking), kept in the hub's own state (decision 6), proven by
`hub-server.test.js`.

## Tasks

- [x] Add `hub/state.js`: read and write `~/.skitterspec/hub/checks.json`
      (honouring `--state-dir` and `SKITTERSPEC_HUB_DIR`), keyed by project
      and spec; an unreadable file is cannot tell and is never written over
- [x] Add POST `/<token>/check/<project>/<spec>` with `yes`, `later
      <date>`, `stop` and `undo`; same-origin and token checked; every other
      write still refused
- [x] Check card (`NCheck`, `NPCheck`): Yes turns it into Continue with the
      `/spec-resume` start command (`NPickup`, `NPPickup`), undoable; Ask
      later hides it from Needs you until the date; Stop asking leaves it in
      Parked with no reminder
- [x] The page works without script: each answer is a form
- [x] Tests: each answer round-trips; a bad date or unknown spec is
      refused; a GET never writes; a corrupt state file is reported and
      kept; a spec that is no longer parked ignores its stale answer
- [x] Update `docs/hub.html` and `docs/reference.html` (the hub is no longer
      read-only); `node scripts/docs-freshness.js verify hub reference`
- [x] Run `pnpm build` and `pnpm test`; green before the phase is done

- [x] Parked as a calendar (from Reuben's look): every wait with a day,
      due Checks included, under a heading per day, the date on the left
      (`8th Dec 26 (Tue)`) and how far off on the right (`1d`), red once
      passed, orange within a week, blue beyond; no Due now column
- [x] The engine carries the day a wait turns (`on`, from `until` else
      `check`) through the board's JSON
- [x] Tests for both; `pnpm build` and `pnpm test` green

## Manual steps

- [x] Park a spec with a due date in the past, answer its Check from the
      phone with Ask later, then Yes, and paste the start command into a
      terminal

## Notes

- Answers post as plain forms to `./check/<project>/<spec>` and come back
  303 to the item; a POST whose Origin or Referer names another host is
  refused, and a GET there is 405. Only a spec the board shows as a Check
  is answered (`undo` excepted).
- Ask later offers tomorrow, in three days, next Monday and a date; the
  Parked page's due cards carry Yes inline and open the item for later.
- Tests: `hub-check.test.js` (the route) and `hub-page.test.js` (the
  drawing and `state.js`).
