<!--
Injected into the worktree-provisioning step of /spec-bug and /spec-hotfix.
Both carried these two bullets byte-identically apart from one backtick, which
is exactly the drift that comes of maintaining the same words twice.

NOT shared with /spec-start, deliberately: its provisioning section hands off to a
new session rather than acting on the worktree, so its wording genuinely differs
and merging them would flatten a real distinction.
-->
- **Bootstrap the worktree.** A fresh worktree has no installed dependencies and
  none of the repo's gitignored files (`.env`, local overrides). Run the printed
  `in the worktree, run:` steps (file seeding, then `setup`) in order, before
  anything else.
- **Trust the worktree for this session — and never stop for it.** The engine
  wrote the printed `trusted:` root into `.claude/settings.local.json`. Where
  that line says the root was already there, say nothing. Where it is new, the
  file won't hot-reload now and the first edits may prompt: carry on, and say
  once in the report that `/add-dir <trusted root>` stops the prompts. Only a
  person can type it, so it is advice, never a step.
