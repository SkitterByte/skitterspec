'use strict'

// What this provider shows in /spec-settings (feat-spec-settings phase 5):
// its config keys, checked against their shape only (`skitterspec-azure-boards spec-sync
// doctor` checks them against Azure Boards), and one credential row that says
// only whether a credential is set. The shape and the guarantees are the
// kit's (provider-kit src/settings.js).

const { providerEntries } = require('@skitterbyte/skitterspec-provider-kit/src/settings.js')
const { CONFIG_FILE, loadAzureConfig } = require('./config.js')

const ownership = ['both', 'pull', 'push', 'none']

function settingsEntries() {
  return providerEntries({
    provider: 'azure-boards',
    prefix: 'azure',
    label: 'Azure Boards',
    bin: 'skitterspec-azure-boards',
    configFile: String(CONFIG_FILE).split('\\').join('/'),
    loadConfig: (dir) => loadAzureConfig(dir),
    resolveCredential: (config, env, deps) => require('./credentials.js').resolveCredential(config, env, deps),
    keys: [
    ['azure.orgUrl', 'url', 'The organization URL, e.g. https://dev.azure.com/acme'],
    ['azure.project', 'text', 'The Azure DevOps project'],
    ['azure.workItemType', 'text', 'The work item type a spec becomes'],
    ['azure.childType', 'text', 'The work item type a phase becomes'],
    ['azure.areaPath', 'text', 'The area path new work items get'],
    ['mapping.phases', 'enum', 'How phases are mirrored', ['subissue', 'deferred', 'inline', 'none']],
    ['mapping.description', 'enum', 'What a work item body carries', ['spec', 'summary']],
    ['intake.tag', 'text', 'The tag that puts a work item in the intake inbox'],
    ['intake.bugTags', 'list', 'Tags that route a work item to /spec-bug'],
    ['intake.hotfixTags', 'list', 'Tags that route a work item to /spec-hotfix'],
    ['sync.fieldOwnership.workflowState', 'enum', 'Who owns state: the board (pull) or the repo (push)', ownership],
    ['sync.fieldOwnership.assignee', 'enum', 'Who owns the assignee: the board (pull) or the repo (push)', ownership],
    ['states.backlog', 'text', 'The state for a backlog spec'],
    ['states.in-progress', 'text', 'The state for a spec in progress'],
    ['states.complete', 'text', 'The state for a completed spec'],
    ['states.cancelled', 'text', 'The state for a cancelled spec'],
    ['auth.tokenEnv', 'envName', 'The env var NAME the PAT is read from'],
    ],
  })
}

module.exports = { settingsEntries }
