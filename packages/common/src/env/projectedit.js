'use strict'

/**
 * Setting `project.name` / `project.category` in `env.config.json` by EDITING
 * its text, never by regenerating it. PURE — text in, text out.
 *
 * WHY NOT `JSON.stringify(parsed, null, 2)`: a person wrote this file, and the
 * way they wrote it — an array on one line, a blank line between blocks — is
 * theirs. A regenerated file would turn a two-key change into a diff of the
 * whole thing, and the reviewer of that commit would have to read all of it to
 * find the two lines that mattered. So the value spans are found and replaced,
 * and everything else is left byte for byte.
 *
 * And it checks itself: the edited text must parse to exactly the object the
 * change describes. If it does not — a shape this scanner did not anticipate —
 * it throws rather than writing something it cannot vouch for.
 */

const KEYS = ['name', 'category']

// The end of the JSON value starting at `i` (exclusive), skipping strings so a
// brace inside one is not counted.
function valueEnd(text, i) {
  const open = text[i]
  if (open === '"') {
    for (let j = i + 1; j < text.length; j++) {
      if (text[j] === '\\') j++
      else if (text[j] === '"') return j + 1
    }
    throw new Error('unterminated string')
  }
  if (open === '{' || open === '[') {
    let depth = 0
    for (let j = i; j < text.length; j++) {
      const c = text[j]
      if (c === '"') j = valueEnd(text, j) - 1
      else if (c === '{' || c === '[') depth++
      else if (c === '}' || c === ']') {
        depth--
        if (depth === 0) return j + 1
      }
    }
    throw new Error('unbalanced brackets')
  }
  const m = /^[^,}\]\s]+/.exec(text.slice(i))
  if (!m) throw new Error(`no value at ${i}`)
  return i + m[0].length
}

const skipSpace = (text, i) => {
  while (i < text.length && /\s/.test(text[i])) i++
  return i
}

/**
 * The members of the object whose `{` is at `open`, as
 * `[{ key, keyStart, valueStart, valueEnd }]`, and where it closes. Only this
 * object's own members — a `mode` inside `seedFiles` is not the top-level one.
 */
function members(text, open) {
  const out = []
  let i = skipSpace(text, open + 1)
  while (text[i] !== '}') {
    if (text[i] !== '"') throw new Error(`expected a key at ${i}`)
    const keyEnd = valueEnd(text, i)
    const key = JSON.parse(text.slice(i, keyEnd))
    let j = skipSpace(text, keyEnd)
    if (text[j] !== ':') throw new Error(`expected ':' at ${j}`)
    const valueStart = skipSpace(text, j + 1)
    const end = valueEnd(text, valueStart)
    out.push({ key, keyStart: i, valueStart, valueEnd: end })
    i = skipSpace(text, end)
    if (text[i] === ',') i = skipSpace(text, i + 1)
  }
  return { members: out, close: i }
}

/**
 * @param {string} text  the file as written
 * @param {{ name?: string, category?: string }} changes  a key left out is left
 *   alone; `''` clears it
 * @returns {string} the edited text
 * @throws when the file is not a JSON object, or the edit would not round-trip
 */
function setProjectKeys(text, changes) {
  const parsed = JSON.parse(text)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('env.config.json is not a JSON object')
  const wanted = KEYS.filter((k) => typeof changes[k] === 'string')
  if (!wanted.length) return text

  const indent = (/\n([ \t]+)"/.exec(text) || [null, '  '])[1]
  const root = text.indexOf('{')
  const top = members(text, root)
  const project = top.members.find((m) => m.key === 'project')
  const edits = [] // [start, end, replacement], applied from the back

  if (project && text[project.valueStart] === '{') {
    const inner = members(text, project.valueStart)
    const missing = []
    for (const k of wanted) {
      const m = inner.members.find((x) => x.key === k)
      if (m) edits.push([m.valueStart, m.valueEnd, JSON.stringify(changes[k])])
      else missing.push(k)
    }
    if (missing.length) {
      const deeper = indent + indent
      const lines = missing.map((k) => `${deeper}${JSON.stringify(k)}: ${JSON.stringify(changes[k])}`)
      // After the last member, or into an empty `{}`.
      const last = inner.members[inner.members.length - 1]
      const at = last ? last.valueEnd : project.valueStart + 1
      const lead = last ? ',\n' : '\n'
      const tail = last ? '' : `\n${indent}`
      edits.push([at, at, `${lead}${lines.join(',\n')}${tail}`])
    }
  } else if (project) {
    throw new Error('project in env.config.json is not an object — fix it by hand')
  } else {
    const block = [
      `${indent}"project": {`,
      KEYS.map((k) => `${indent}${indent}${JSON.stringify(k)}: ${JSON.stringify(typeof changes[k] === 'string' ? changes[k] : '')}`).join(',\n'),
      `${indent}}`,
    ].join('\n')
    // After `mode` where the file has one — where the shipped example puts it —
    // else first.
    const mode = top.members.find((m) => m.key === 'mode')
    if (mode) edits.push([mode.valueEnd, mode.valueEnd, `,\n${block}`])
    else edits.push([root + 1, root + 1, `\n${block}${top.members.length ? ',' : ''}`])
  }

  let out = text
  for (const [start, end, rep] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, start) + rep + out.slice(end)

  const expect = JSON.parse(text)
  expect.project = { ...(expect.project || { name: '', category: '' }) }
  for (const k of wanted) expect.project[k] = changes[k]
  if (JSON.stringify(sortKeys(JSON.parse(out))) !== JSON.stringify(sortKeys(expect))) {
    throw new Error('the edit did not produce the expected config — nothing was written')
  }
  return out
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys)
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]))
  return v
}

/**
 * Set (`code` a string) or remove (`code` null) `session.code`, by editing the
 * text as `setProjectKeys` does (feat-product-colours decision 6). A
 * `session` section is added at the end when there is none; removing the last
 * key leaves an empty `session: {}` rather than guessing it was never wanted.
 *
 * @throws when the file is not a JSON object, `session` is not an object, or
 *   the edit would not round-trip
 */
function setSessionCode(text, code) {
  const parsed = JSON.parse(text)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('env.config.json is not a JSON object')
  const indent = (/\n([ \t]+)"/.exec(text) || [null, '  '])[1]
  const root = text.indexOf('{')
  const top = members(text, root)
  const session = top.members.find((m) => m.key === 'session')
  let out = text
  if (session && text[session.valueStart] !== '{') throw new Error('session in env.config.json is not an object — fix it by hand')
  if (session) {
    const inner = members(text, session.valueStart)
    const at = inner.members.findIndex((m) => m.key === 'code')
    const m = inner.members[at]
    if (m && code != null) {
      out = text.slice(0, m.valueStart) + JSON.stringify(code) + text.slice(m.valueEnd)
    } else if (m) {
      // Take the member with the separator before it, or after it when first.
      const prev = inner.members[at - 1]
      const next = inner.members[at + 1]
      if (prev) out = text.slice(0, prev.valueEnd) + text.slice(m.valueEnd)
      else if (next) out = text.slice(0, m.keyStart) + text.slice(next.keyStart)
      else out = text.slice(0, session.valueStart + 1) + text.slice(inner.close)
    } else if (code != null) {
      const line = `${indent}${indent}"code": ${JSON.stringify(code)}`
      const last = inner.members[inner.members.length - 1]
      out = last
        ? text.slice(0, last.valueEnd) + `,\n${line}` + text.slice(last.valueEnd)
        : text.slice(0, session.valueStart + 1) + `\n${line}\n${indent}` + text.slice(inner.close)
    }
  } else if (code != null) {
    const block = `${indent}"session": {\n${indent}${indent}"code": ${JSON.stringify(code)}\n${indent}}`
    const last = top.members[top.members.length - 1]
    out = last
      ? text.slice(0, last.valueEnd) + `,\n${block}` + text.slice(last.valueEnd)
      : text.slice(0, root + 1) + `\n${block}\n` + text.slice(top.close)
  }
  const expect = JSON.parse(text)
  if (code != null) expect.session = { ...(expect.session || {}), code }
  else if (expect.session) delete expect.session.code
  if (JSON.stringify(sortKeys(JSON.parse(out))) !== JSON.stringify(sortKeys(expect))) {
    throw new Error('the edit did not produce the expected config — nothing was written')
  }
  return out
}

/**
 * Set (`value` defined) or remove (`value` undefined) the member at `keys` —
 * a path of object keys, e.g. `['land', 'strategy']` — by editing the text as
 * the two above do (feat-spec-settings). Missing parent objects are added at
 * the end of their parent; removing the last member of an object leaves `{}`.
 * Removing a member that is not there returns the text unchanged.
 *
 * @throws when the file is not a JSON object, a parent on the path is not an
 *   object, or the edit would not round-trip
 */
function setJsonPath(text, keys, value) {
  const parsed = JSON.parse(text)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('the file is not a JSON object')
  if (!Array.isArray(keys) || !keys.length) throw new Error('no key to set')
  const unit = (/\n([ \t]+)"/.exec(text) || [null, '  '])[1]
  const removing = value === undefined

  const memberText = (key, v, depth) => {
    const body = JSON.stringify(v, null, unit).split('\n').join(`\n${unit.repeat(depth)}`)
    return `${unit.repeat(depth)}${JSON.stringify(key)}: ${body}`
  }

  let out = text
  let open = text.indexOf('{')
  for (let depth = 0; depth < keys.length; depth++) {
    const { members: ms, close } = members(out, open)
    const key = keys[depth]
    const at = ms.findIndex((m) => m.key === key)
    const m = ms[at]
    const last = depth === keys.length - 1
    if (!m) {
      if (removing) return text
      // Build the rest of the path as one nested value.
      let rest = value
      for (let k = keys.length - 1; k > depth; k--) rest = { [keys[k]]: rest }
      const line = memberText(key, rest, depth + 1)
      const tail = ms[ms.length - 1]
      out = tail
        ? out.slice(0, tail.valueEnd) + `,\n${line}` + out.slice(tail.valueEnd)
        : out.slice(0, open + 1) + `\n${line}\n${unit.repeat(depth)}` + out.slice(close)
      break
    }
    if (last) {
      if (!removing) {
        const body = JSON.stringify(value, null, unit).split('\n').join(`\n${unit.repeat(depth + 1)}`)
        out = out.slice(0, m.valueStart) + body + out.slice(m.valueEnd)
      } else {
        const prev = ms[at - 1]
        const next = ms[at + 1]
        if (prev) out = out.slice(0, prev.valueEnd) + out.slice(m.valueEnd)
        else if (next) out = out.slice(0, m.keyStart) + out.slice(next.keyStart)
        else out = out.slice(0, open + 1) + out.slice(close)
      }
      break
    }
    if (out[m.valueStart] !== '{') throw new Error(`${keys.slice(0, depth + 1).join('.')} is not an object — fix it by hand`)
    open = m.valueStart
  }

  const expect = JSON.parse(text)
  let node = expect
  for (const k of keys.slice(0, -1)) {
    if (!node[k] || typeof node[k] !== 'object') node[k] = {}
    node = node[k]
  }
  if (removing) delete node[keys[keys.length - 1]]
  else node[keys[keys.length - 1]] = value
  if (JSON.stringify(sortKeys(JSON.parse(out))) !== JSON.stringify(sortKeys(expect))) {
    throw new Error('the edit did not produce the expected config — nothing was written')
  }
  return out
}

module.exports = { setProjectKeys, setSessionCode, setJsonPath }
