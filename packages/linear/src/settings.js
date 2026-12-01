'use strict'

// What this provider shows in /spec-settings (feat-spec-settings phase 5):
// its config keys, checked against their shape only (`skitterspec-linear spec-sync
// doctor` checks them against Linear), and one credential row that says
// only whether a credential is set. The shape and the guarantees are the
// kit's (provider-kit src/settings.js).

const { providerEntries } = require('@skitterbyte/skitterspec-provider-kit/src/settings.js')
const { CONFIG_FILE, loadLinearConfig } = require('./config.js')

const ownership = ['both', 'pull', 'push', 'none']

function settingsEntries() {
  return providerEntries({
    provider: 'linear',
    label: 'Linear',
    bin: 'skitterspec-linear',
    configFile: String(CONFIG_FILE).split('\\').join('/'),
    loadConfig: (dir) => loadLinearConfig(dir),
    resolveCredential: (config, env, deps) => require('./api.js').resolveApiKey(config, env, deps),
    keys: [
    ['linear.teamKey', 'text', 'The Linear team key, e.g. ENG'],
    ['linear.projectId', 'text', 'The Linear project specs land in (optional)'],
    ['mapping.phases', 'enum', 'How phases are mirrored', ['subissue', 'deferred', 'inline', 'none']],
    ['mapping.description', 'enum', 'What an issue body carries', ['spec', 'summary']],
    ['intake.label', 'text', 'The label that puts an issue in the intake inbox'],
    ['intake.ideaLabel', 'text', 'The label an idea issue carries'],
    ['intake.bugLabels', 'list', 'Labels that route an issue to /spec-bug'],
    ['intake.hotfixLabels', 'list', 'Labels that route an issue to /spec-hotfix'],
    ['sync.fieldOwnership.workflowState', 'enum', 'Who owns status: the board (pull) or the repo (push)', ownership],
    ['sync.fieldOwnership.assignee', 'enum', 'Who owns the assignee: the board (pull) or the repo (push)', ownership],
    ['states.backlog', 'text', 'The status for a backlog spec'],
    ['states.in-progress', 'text', 'The status for a spec in progress'],
    ['states.complete', 'text', 'The status for a completed spec'],
    ['states.cancelled', 'text', 'The status for a cancelled spec'],
    ['auth.keyEnv', 'envName', 'The env var NAME the API key is read from'],
    ],
  })
}

module.exports = { settingsEntries }
