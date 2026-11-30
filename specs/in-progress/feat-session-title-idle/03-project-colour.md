---
github_issue_id: "#384"
---

# Phase 3 — A colour per project ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** every title starts with the project's coloured square in place of
its name, automatic and overridable per machine, proven by engine and CLI
tests.

## Tasks

- [ ] `env/colour.js`: the automatic colour from a hash of the project name
      over 🟥 🟧 🟨 🟩 🟦 🟪 🟫 ⬛; the override read from
      `~/.config/skitterspec/colours.json`, keyed by the primary checkout's
      path (decision 11)
- [ ] `titleFor`: `<colour><state> <spec>` and `<colour> <label>`; with
      `session.colour: false`, the phase 2 shape with `· <project>` at the end
      (decision 12)
- [ ] `skitterspec colour [<square>|--unset]`: shows, sets or clears this
      project's colour on this machine; refuses anything but the eight
      squares
- [ ] Config: `session.colour` (default `true`) in `config.js` and
      `env.config.md`
- [ ] Tests: the same project gets the same colour every time; an override
      wins and `--unset` reverts it; a bad square is refused and writes
      nothing; an unreadable `colours.json` falls back to the automatic colour
      and is not written over; `session.colour: false` restores the name
- [ ] Update `docs/reference.html` (the verb, the key, the shape) and run
      `node scripts/docs-freshness.js verify reference`
- [ ] Run `pnpm build`, `pnpm relink` and `pnpm test` — green before the phase
      is done

## Manual steps

- [ ] With sessions open in two projects, check the phone list shows a
      different square for each, then `skitterspec colour 🟩` in one and
      check its next prompt shows 🟩
