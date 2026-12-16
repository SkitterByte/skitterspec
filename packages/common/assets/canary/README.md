# The canary's toy project

`skitterspec canary run` copies `project/` into a scratch directory, installs
skitterspec there, commits `spec/feat-canary-toy/` under `specs/backlog/`, and
has a hosted session build it on auto. Nothing here is installed into a real
project: `skitterspec init` never reads this folder.

The spec is deliberately small: two phases, a pure function and its test each,
so a run costs little and cannot need a decision (feat-run-canary decision 3).

`stub-claude.js` is a stand-in for `claude` that speaks the host's
stream-json and does what a session would through the real engine
(`skitterspec canary run --claude <path to it>`), so the canary's own tests
run the same code with no tokens (decision 7). It lives here rather than
under `test/` because every file there is run as a test.
