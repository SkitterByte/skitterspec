'use strict'

// Every distribution's npm homepage, and every docs link in the READMEs,
// points at a page that exists in docs/ (served by GitHub Pages from main).
// A renamed or deleted page would otherwise leave npm and the README linking
// to a 404 with nothing saying so.

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')
const SITE = 'https://skitterbyte.github.io/skitterspec/'
const DISTS = ['skitterspec', 'skitterspec-github', 'skitterspec-azure-boards', 'skitterspec-linear', 'skitterspec-jira']

function pageOf(url) {
  assert.ok(url.startsWith(SITE), `${url} is not on ${SITE}`)
  const rest = url.slice(SITE.length).split('#')[0]
  return rest === '' ? 'index.html' : rest
}

for (const d of DISTS) {
  test(`${d}: homepage is a docs page that exists`, () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages', d, 'package.json'), 'utf8'))
    assert.ok(pkg.homepage, 'no homepage set')
    const page = pageOf(pkg.homepage)
    assert.ok(fs.existsSync(path.join(ROOT, 'docs', page)), `docs/${page} does not exist`)
  })
}

for (const readme of ['README.md', ...DISTS.map((d) => `packages/${d}/README.md`)]) {
  test(`${readme}: links the docs site, and every site link resolves`, () => {
    const text = fs.readFileSync(path.join(ROOT, readme), 'utf8')
    const links = [...text.matchAll(/https:\/\/skitterbyte\.github\.io\/skitterspec\/[^\s)]*/g)].map((m) => m[0])
    assert.ok(links.length, 'no link to the docs site')
    for (const l of links) assert.ok(fs.existsSync(path.join(ROOT, 'docs', pageOf(l))), `${l} → no such page in docs/`)
  })
}

test('a link to a missing page is caught', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'docs', pageOf(`${SITE}nope.html`))), false)
})
