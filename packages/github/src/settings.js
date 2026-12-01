'use strict'

// What this provider shows in /spec-settings (feat-spec-settings phase 5):
// its config keys, checked against their shape only (`skitterspec-github spec-sync
// doctor` checks them against GitHub), and one credential row that says
// only whether a credential is set. The shape and the guarantees are the
// kit's (provider-kit src/settings.js).

const { providerEntries } = require('@skitterbyte/skitterspec-provider-kit/src/settings.js')
const { CONFIG_FILE, loadGithubConfig } = require('./config.js')

const ownership = ['both', 'pull', 'push', 'none']

function settingsEntries() {
  return providerEntries({
    provider: 'github',
    label: 'GitHub',
    bin: 'skitterspec-github',
    configFile: String(CONFIG_FILE).split('\\').join('/'),
    loadConfig: (dir) => loadGithubConfig(dir),
    resolveCredential: (config, env, deps) => require('./credentials.js').resolveCredential(config, env, deps),
    keys: [
    ['github.owner', 'text', 'The account or org that owns the repo and board'],
    ['github.repo', 'text', 'The repo spec issues land in'],
    ['github.project', 'int', "The Projects v2 board's number (from its URL)"],
    ['github.statusField', 'text', 'The board field that holds workflow state'],
    ['mapping.phases', 'enum', 'How phases are mirrored', ['subissue', 'deferred', 'inline', 'none']],
    ['mapping.description', 'enum', 'What an issue body carries', ['spec', 'summary']],
    ['intake.label', 'text', 'The label that puts an issue in the intake inbox'],
    ['intake.ideaLabel', 'text', 'The label an idea issue carries'],
    ['intake.bugLabels', 'list', 'Labels that route an issue to /spec-bug'],
    ['intake.hotfixLabels', 'list', 'Labels that route an issue to /spec-hotfix'],
    ['sync.fieldOwnership.workflowState', 'enum', 'Who owns status: the board (pull) or the repo (push)', ownership],
    ['sync.fieldOwnership.assignee', 'enum', 'Who owns the assignee: the board (pull) or the repo (push)', ownership],
    ['states.backlog', 'text', 'The board status for a backlog spec'],
    ['states.in-progress', 'text', 'The board status for a spec in progress'],
    ['states.complete', 'text', 'The board status for a completed spec'],
    ['states.cancelled', 'text', 'The board status for a cancelled spec'],
    ['apply.transport', 'enum', 'How changes reach GitHub: the API with a token, or MCP', ['api', 'mcp']],
    ['auth.tokenEnv', 'envName', 'The env var NAME the token is read from'],
    ],
  })
}

module.exports = { settingsEntries }
