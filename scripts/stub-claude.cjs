#!/usr/bin/env node
'use strict'

// Not under test/: bare `node --test` would run it, and it never exits.
// A stand-in for the `claude` CLI, for sandbox drills (feat-run-stall-watchdog).
// It says which session it is, as the real CLI's stream-json `init` does, and
// then sits idle until it is killed: it reads nothing, spends nothing and
// writes no file. `--resume <id>` keeps that id, as a resumed session does.
//
//   skitterspec spec-env sandbox up <spec> --claude scripts/stub-claude.cjs

const i = process.argv.indexOf('--resume')
const id = i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : `stub-${process.pid}-${Date.now()}`
process.stdout.write(JSON.stringify({ type: 'system', subtype: 'init', session_id: id }) + '\n')
process.stdin.resume()
setInterval(() => {}, 1 << 30)
