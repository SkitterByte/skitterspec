---
github_issue_id: "#384"
---

# Phase 3 — A colour per project 🔄

> Spec: [00-overview.md](00-overview.md) · **Status:** In progress

**Goal:** every title starts with the project's coloured square in place of
its name, automatic and overridable per machine, proven by engine and CLI
tests.

## Tasks

- [x] `env/colour.js`: the automatic colour from a hash of the project name
      over 🟥 🟧 🟨 🟩 🟦 🟪 🟫 ⬛; the override read from
      `.spec-env/local.json` `colour` (decision 11)
- [x] `titleFor`: `<colour><state> <spec>` and `<colour> <label>`; with
      `session.colour: false`, the phase 2 shape with `· <project>` at the end
      (decision 12)
- [x] `spec-env colour [<square>|--unset]`: shows, sets or clears this
      project's colour on this machine; refuses anything but the eight
      squares
- [x] Config: `session.colour` (default `true`) in `config.js` and
      `env.config.md`
- [x] Tests: the same project gets the same colour every time; an override
      wins and `--unset` reverts it; a bad square is refused and writes
      nothing; an unreadable `colours.json` falls back to the automatic colour
      and is not written over; `session.colour: false` restores the name
- [x] Update `docs/reference.html` (the verb, the key, the shape) and run
      `node scripts/docs-freshness.js verify reference`
- [x] Run `pnpm build`, `pnpm relink` and `pnpm test` — green before the phase
      is done
- [x] `/spec-colour [<square>|--unset]`, a person-only command: the title
      hook applies it on that same prompt, so the title changes at once,
      where `spec-env colour` from a shell waits for the next prompt
- [x] Tidy `spec-env colour`'s output: a set or clear confirms itself and says
      it shows from the next prompt; only a bare look lists the squares

## Manual steps

- [x] In a fresh session in this worktree, send a prompt and check the phone
      list shows `🟨🔄 2/4 feat-session-title-idle` (🟨 is skitterspec's
      automatic square)

  ```sh
  cd /Users/reubengreaves/code/skitterspec-wt/session-title-idle && claude --remote-control
  ```

- [x] In that session, change the square with `spec-env colour 🟩`, then
      send a real prompt (a `!` command is not one, so it never fires the
      title hook), and check the title now starts 🟩
- [x] Put it back to the automatic square, send a prompt, and check 🟨 is
      back
- [ ] In a fresh session in this worktree, send `/spec-colour 🟩` and check
      the title starts 🟩 straight away, with no further prompt
- [ ] Send `/spec-colour --unset` and check 🟨 is back straight away
