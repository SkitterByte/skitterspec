#!/usr/bin/env node
'use strict'

// SPIKE — bug-azure-placeholder-stripping phase 1. Not shipped, not tested,
// not wired into anything. It answers one question: which encoding of a
// tag-opening `<` survives Azure Boards' sanitiser AND renders as `<` in
// prose, a code span and a fenced block of a markdown description?
//
// Run from the root of a repo configured for Azure Boards
// (specs/.core/azure-boards.config.json):
//
//   node <this file> create   one scratch Task holding every candidate
//   node <this file> read     the stored description, raw and decoded
//   node <this file> clean    delete the scratch Task (to the recycle bin)
//
// It talks REST directly rather than through the adapter, because the
// adapter's read decodes entities and the raw stored form is the evidence.
// The token is resolved the way the provider resolves it and never printed.
// State (the work item id only) lives in SPIKE_STATE.

const fs = require('node:fs')
const path = require('node:path')

const PKG = path.join(__dirname, '..', '..', 'packages', 'azure-boards', 'src')
const { loadAzureConfig } = require(path.join(PKG, 'config.js'))
const { resolveCredential, authHeader } = require(path.join(PKG, 'credentials.js'))
const { decodeEntities } = require(path.join(PKG, 'dialect.js'))

const STATE = process.env.SPIKE_STATE || path.join(process.cwd(), '.spike-placeholder.json')
const API = 'api-version=7.1'

// Each candidate is the text standing in for `<name>`. `raw` is the control:
// it is what 5.4.2 sends, and the sanitiser is expected to delete it.
const CANDIDATES = {
  raw: '<name>',
  entity: '&lt;name>',
  'entity-both': '&lt;name&gt;',
  zwsp: '<​name>',
  backslash: '\\<name>',
  guillemet: '‹name›',
}

function body() {
  const lines = ['# Placeholder encoding probe', '', 'Each line is labelled; the token should read exactly <name>.', '']
  for (const [label, token] of Object.entries(CANDIDATES)) {
    lines.push(`## ${label}`, '')
    lines.push(`- prose [${label}]: run release ${token} now`)
    lines.push(`- span [${label}]: \`release.cjs --${token} [--skip ${token}]\``)
    lines.push('', '```sh', `release.cjs --${token}   # fence [${label}]`, '```', '')
  }
  return lines.join('\n')
}

function client() {
  const { config, present } = loadAzureConfig(process.cwd())
  if (!present) throw new Error('no specs/.core/azure-boards.config.json here: run from the configured repo root')
  const cred = resolveCredential(config)
  if (!cred.ok) throw new Error(cred.error)
  const base = `${String(config.azure.orgUrl).replace(/\/+$/, '')}/${encodeURIComponent(config.azure.project)}/_apis/wit/workitems`
  const headers = { Authorization: authHeader(cred) }
  async function call(method, url, json, patch) {
    const res = await fetch(url, {
      method,
      headers: { ...headers, ...(json ? { 'Content-Type': patch ? 'application/json-patch+json' : 'application/json' } : {}) },
      body: json ? JSON.stringify(json) : undefined,
    })
    const text = await res.text()
    if (!res.ok) throw new Error(`${method} ${res.status}: ${text.slice(0, 300)}`)
    return text ? JSON.parse(text) : null
  }
  return { base, call }
}

const readState = () => JSON.parse(fs.readFileSync(STATE, 'utf-8'))

async function create() {
  const { base, call } = client()
  const item = await call(
    'POST',
    `${base}/$Task?${API}`,
    [
      { op: 'add', path: '/fields/System.Title', value: 'SPIKE: placeholder encoding probe (safe to delete)' },
      { op: 'add', path: '/fields/System.Description', value: body() },
      { op: 'add', path: '/multilineFieldsFormat/System.Description', value: 'Markdown' },
    ],
    true,
  )
  fs.writeFileSync(STATE, JSON.stringify({ id: item.id }, null, 2) + '\n')
  const web = item._links && item._links.html && item._links.html.href
  console.log(`created AB#${item.id}${web ? `\n  open: ${web}` : ''}\n  state: ${STATE}`)
}

async function read() {
  const { base, call } = client()
  const { id } = readState()
  const item = await call('GET', `${base}/${id}?${API}&$expand=all`)
  const stored = String(item.fields['System.Description'] || '')
  const fmt = item.multilineFieldsFormat && item.multilineFieldsFormat['System.Description']
  console.log(`AB#${id} · format: ${fmt || '(none reported)'}\n`)
  const want = body().split('\n')
  const got = stored.split('\n')
  const labelled = (lines) => lines.filter((l) => /\[[a-z-]+\]/.test(l))
  const gotLabelled = labelled(got)
  for (const line of labelled(want)) {
    const tag = line.match(/^(?:- )?(\w+) \[([a-z-]+)\]|fence \[([a-z-]+)\]/)
    const key = line.match(/\[([a-z-]+)\]/)[0]
    const ctx = /fence \[/.test(line) ? 'fence' : tag[1]
    const hit = gotLabelled.find((l) => l.includes(key) && (ctx === 'fence' ? /fence \[/.test(l) : l.includes(`${ctx} [`)))
    console.log(`${key} ${ctx}`)
    console.log(`  sent:    ${JSON.stringify(line)}`)
    console.log(`  stored:  ${hit == null ? '(line not found)' : JSON.stringify(hit)}`)
    console.log(`  decoded: ${hit == null ? '-' : JSON.stringify(decodeEntities(hit))}`)
  }
  console.log('\n--- raw stored description ---\n' + stored)
}

async function clean() {
  const { base, call } = client()
  const { id } = readState()
  await call('DELETE', `${base}/${id}?${API}`)
  fs.unlinkSync(STATE)
  console.log(`deleted AB#${id} (recycle bin)`)
}

const verbs = { create, read, clean }
const verb = process.argv[2]
if (!verbs[verb]) {
  console.error('usage: azure-placeholder-encoding.js <create|read|clean>  (run from the configured repo root)')
  process.exit(2)
}
verbs[verb]().catch((e) => {
  console.error(`spike: ${e.message}`)
  process.exit(1)
})
