---
github_issue_id: "#401"
---

# Phase 6 — `/spec-commands` reference ⬜

> Spec: [00-overview.md](00-overview.md) · **Status:** Not started

**Goal:** `/spec-commands [filter]` lists every installed slash command, skill
and CLI verb with a description and how to run it. Read-only. Proven by
inventory tests.

## Tasks

- [ ] `skitterspec commands [filter] [--json]`: reads `.claude/skills/*`
      and `.claude/commands/*` frontmatter (description, argument-hint, who
      may run it), and the CLI verb tables of common and each installed
      provider. Groups are slash commands, skills, and the CLI with the
      `pnpm exec` / `npx` form this project uses.
- [ ] Credentials verbs are marked "run outside Claude", with no runnable form
      shown inside the chat.
- [ ] `assets/commands/spec-commands.md`: model-invocable, pre-runs the
      command, and relays verbatim.
- [ ] README/docs rows and the reference page entry.
- [ ] Tests: every shipped skill and command appears; a filter narrows; a
      verb without a description is listed with `—`, not dropped; the
      credentials rows carry the marker. Run `pnpm build && pnpm test`, green.
