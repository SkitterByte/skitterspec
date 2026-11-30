'use strict'

/**
 * Is the skitterspec this project's commands would run newer than the one
 * that last set the project up? (feat-update-detect)
 *
 * The logic lives in the update-check HOOK, which runs on every prompt and so
 * must need nothing it cannot reach without a subprocess. The engine re-exports
 * it from the assets it ships, so there is one copy of it.
 */

module.exports = require('../../assets/hooks/update-check.cjs')
