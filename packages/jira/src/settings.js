'use strict'

// What this provider shows in /spec-settings (feat-spec-settings phase 5):
// its config keys, checked against their shape only (`skitterspec-jira spec-sync
// doctor` checks them against Jira), and one credential row that says
// only whether a credential is set. The shape and the guarantees are the
// kit's (provider-kit src/settings.js).

const { providerEntries } = require('@skitterbyte/skitterspec-provider-kit/src/settings.js')
const { CONFIG_FILE, loadJiraConfig } = require('./config.js')

const ownership = ['both', 'pull', 'push', 'none']

function settingsEntries() {
  return providerEntries({
    provider: 'jira',
    label: 'Jira',
    bin: 'skitterspec-jira',
    configFile: String(CONFIG_FILE).split('\\').join('/'),
    loadConfig: (dir) => loadJiraConfig(dir),
    resolveCredential: (config, env, deps) => require('./credentials.js').resolveCredential(config, env, deps),
    keys: [
    ['jira.siteUrl', 'url', 'The Jira site, e.g. https://acme.atlassian.net'],
    ['jira.projectKey', 'text', 'The Jira project key, e.g. ENG'],
    ['jira.issueType', 'text', 'The issue type a spec becomes'],
    ['jira.subtaskType', 'text', 'The issue type a phase becomes'],
    ['mapping.phases', 'enum', 'How phases are mirrored', ['subissue', 'deferred', 'inline', 'none']],
    ['mapping.description', 'enum', 'What an issue body carries', ['spec', 'summary']],
    ['sync.fieldOwnership.workflowState', 'enum', 'Who owns status: the board (pull) or the repo (push)', ownership],
    ['sync.fieldOwnership.assignee', 'enum', 'Who owns the assignee: the board (pull) or the repo (push)', ownership],
    ['states.backlog', 'text', 'The status for a backlog spec'],
    ['states.in-progress', 'text', 'The status for a spec in progress'],
    ['states.complete', 'text', 'The status for a completed spec'],
    ['states.cancelled', 'text', 'The status for a cancelled spec'],
    ['auth.emailEnv', 'envName', 'The env var NAME the account email is read from'],
    ['auth.tokenEnv', 'envName', 'The env var NAME the API token is read from'],
    ],
  })
}

module.exports = { settingsEntries }
