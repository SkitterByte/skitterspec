'use strict'

/**
 * The engine's one markdown renderer (feat-spec-page-questions phase 6,
 * decision 19). The ta-da page draws its recap with it, and the spec page its
 * Spec tab.
 *
 * It covers what a spec uses and no more: headings, paragraphs, lists and task
 * lists (nested by indent), tables, fenced code, block quotes, rules, links,
 * bold, italic and inline code. Anything else reads as text.
 *
 * EVERY CHARACTER OF THE SOURCE IS ESCAPED. Raw HTML in a file is shown as
 * text and never passed through, and a link is drawn only where the caller's
 * `link` hook (or, without one, an http, https or mailto address) says it may
 * go; every other link is its words alone.
 *
 * Pure: it reads nothing and writes nothing.
 */

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// Absolute addresses a page may link to without the caller's say-so.
const SAFE_URL = /^(?:https?:\/\/|mailto:)[^\s<>"']+$/i

function defaultLink(href) {
  return SAFE_URL.test(href) ? href : null
}

// Bold, then italic, on ALREADY-ESCAPED text, so `*` inside a word stays.
function emphasis(escaped) {
  return escaped
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\w)/g, '$1<em>$2</em>')
}

// Code spans first, so `**` or `[x](y)` inside one stays literal; then links;
// then emphasis on what is left.
function inline(raw, ctx) {
  const re = /`([^`]+)`|\[([^\]]+)\]\(([^()\s]+)\)/g
  const out = []
  let last = 0
  let m
  while ((m = re.exec(raw))) {
    out.push(emphasis(esc(raw.slice(last, m.index))))
    if (m[1] !== undefined) {
      out.push(`<code${ctx.codeClass ? ` class="${ctx.codeClass}"` : ''}>${esc(m[1])}</code>`)
    } else {
      const url = ctx.link(m[3])
      const words = emphasis(esc(m[2]))
      out.push(url ? `<a href="${esc(url)}">${words}</a>` : words)
    }
    last = re.lastIndex
  }
  out.push(emphasis(esc(raw.slice(last))))
  return out.join('')
}

const FENCE = /^(\s*)(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/
const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/
const QUOTE = /^\s{0,3}>\s?(.*)$/
const FIELD = /^\*\*([^*]+?):\*\*\s*(.*)$/

const indentOf = (line) => /^\s*/.exec(line)[0].replace(/\t/g, '    ').length

function dedent(line, n) {
  let i = 0
  let col = 0
  while (i < line.length && col < n && (line[i] === ' ' || line[i] === '\t')) {
    col += line[i] === '\t' ? 4 : 1
    i++
  }
  return line.slice(i)
}

function cells(line) {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))
}

const isTableStart = (lines, i) => /^\s*\|/.test(lines[i]) && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]) && lines[i + 1].includes('-')

// A line that starts a block of its own, so it ends a paragraph.
function startsBlock(lines, i) {
  const l = lines[i]
  return HEADING.test(l) || FENCE.test(l) || QUOTE.test(l) || ITEM.test(l) || RULE.test(l) || isTableStart(lines, i)
}

function slug(text, used) {
  const base =
    String(text)
      .toLowerCase()
      .replace(/<[^>]*>/g, '')
      .replace(/&[a-z#0-9]+;/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'section'
  let id = base
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`
  used.add(id)
  return id
}

const TICK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.3 3.3L13 4.7"></path></svg>'

function blocks(lines, ctx) {
  const out = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    const fence = FENCE.exec(line)
    if (fence) {
      const [, pad, mark, lang] = fence
      const body = []
      i++
      while (i < lines.length && !(lines[i].trim().startsWith(mark[0].repeat(mark.length)) && /^\s*[`~]+\s*$/.test(lines[i]))) {
        body.push(dedent(lines[i], pad.length))
        i++
      }
      i++ // the closing fence, or the end of the file
      out.push(ctx.code(body.join('\n'), lang || ''))
      continue
    }
    const heading = HEADING.exec(line)
    if (heading) {
      const level = Math.min(6, heading[1].length + ctx.shift)
      const html = inline(heading[2], ctx)
      if (ctx.headings) {
        const id = slug(html, ctx.used)
        ctx.headings.push({ level: heading[1].length, id, html })
        out.push(`<h${level} id="${id}">${html}</h${level}>`)
      } else {
        out.push(`<h${level}>${html}</h${level}>`)
      }
      i++
      continue
    }
    if (RULE.test(line)) {
      out.push('<hr>')
      i++
      continue
    }
    if (QUOTE.test(line)) {
      const inner = []
      while (i < lines.length && QUOTE.test(lines[i])) inner.push(QUOTE.exec(lines[i++])[1])
      out.push(quote(inner, ctx))
      continue
    }
    if (isTableStart(lines, i)) {
      const head = cells(lines[i])
      i += 2
      const rows = []
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(cells(lines[i++]))
      const th = head.map((c) => `<th>${inline(c, ctx)}</th>`).join('')
      const tb = rows.map((r) => `<tr>${head.map((_, k) => `<td>${inline(r[k] || '', ctx)}</td>`).join('')}</tr>`).join('')
      out.push(`<div class="box"><table><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table></div>`)
      continue
    }
    if (ITEM.test(line)) {
      i = list(lines, i, ctx, out)
      continue
    }
    const para = [line.trim()]
    i++
    while (i < lines.length && lines[i].trim() && !startsBlock(lines, i)) para.push(lines[i++].trim())
    out.push(`<p>${inline(para.join(' '), ctx)}</p>`)
  }
  return out
}

// A quote of `**Key:** value` lines is a spec's header: a definition table. A
// line that is not a field continues the value above it.
function quote(inner, ctx) {
  const text = inner.filter((l) => l.trim())
  if (text.length && FIELD.test(text[0].trim())) {
    const fields = []
    for (const l of text) {
      const f = FIELD.exec(l.trim())
      if (f) fields.push({ k: f[1], v: f[2] })
      else fields[fields.length - 1].v += ' ' + l.trim()
    }
    return `<dl class="wd">${fields.map((f) => `<dt>${inline(f.k, ctx)}</dt><dd>${inline(f.v, ctx)}</dd>`).join('')}</dl>`
  }
  return `<blockquote>\n${blocks(inner, ctx).join('\n')}\n</blockquote>`
}

// One list, from line `i`, at that line's indent. Returns the next line.
function list(lines, i, ctx, out) {
  const first = ITEM.exec(lines[i])
  const base = indentOf(lines[i])
  const ordered = /\d/.test(first[2])
  const items = []
  while (i < lines.length) {
    const m = ITEM.exec(lines[i])
    if (!m || indentOf(lines[i]) !== base || /\d/.test(m[2]) !== ordered) break
    const content = base + m[2].length + 1 + (/^\s*/.exec(m[3])[0].length)
    const body = [m[3]]
    i++
    // The item runs on while lines are indented past its marker, or blank and
    // followed by one that is.
    while (i < lines.length) {
      if (!lines[i].trim()) {
        let j = i
        while (j < lines.length && !lines[j].trim()) j++
        if (j < lines.length && indentOf(lines[j]) > base) {
          for (; i < j; i++) body.push('')
          continue
        }
        break
      }
      if (indentOf(lines[i]) <= base) {
        // A lazy continuation: a paragraph line that does not start a block.
        if (body[body.length - 1].trim() && !startsBlock(lines, i)) {
          body.push(lines[i++].trim())
          continue
        }
        break
      }
      body.push(dedent(lines[i], Math.min(indentOf(lines[i]), content)))
      i++
    }
    items.push(body)
  }
  const tasks = items.some((b) => /^\[[ xX]\]\s/.test(b[0]))
  const html = items.map((b) => {
    const task = /^\[([ xX])\]\s+(.*)$/.exec(b[0])
    const head = task ? [task[2], ...b.slice(1)] : b
    // An item's opening paragraph is its line, drawn without <p>; whatever is
    // nested under it (a list, a script, a note) follows as blocks.
    const rest = blocks(head, ctx)
    if (rest.length && rest[0].startsWith('<p>')) rest[0] = rest[0].slice(3, -4)
    const inner = rest.join('')
    if (task) return `<li class="task${task[1] === ' ' ? '' : ' d'}"><i>${task[1] === ' ' ? '' : TICK}</i><div>${inner}</div></li>`
    return `<li>${inner}</li>`
  })
  const tag = ordered ? 'ol' : 'ul'
  const start = ordered && Number.parseInt(first[2], 10) !== 1 ? ` start="${Number.parseInt(first[2], 10)}"` : ''
  out.push(`<${tag}${tasks ? ' class="tasks"' : ''}${start}>`, ...html, `</${tag}>`)
  return i
}

function stripFrontmatter(text) {
  const m = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/.exec(text)
  return m ? text.slice(m[0].length) : text
}

/**
 * The markdown as HTML. `shift` lowers every heading (the ta-da page's own h1
 * is its title, so its default is 1); `link(href)` returns the address a link
 * may go to, or null to show only its words; `code(body, lang)` draws a fenced
 * block; `codeClass` classes an inline code span; `frontmatter: false` leaves
 * out a leading `---` block. Pure.
 */
function renderMarkdown(md, opts = {}) {
  return render(md, opts).html
}

/** As `renderMarkdown`, with the headings found: `{ html, headings: [{ level, id, html }] }`. Pure. */
function render(md, { shift = 1, link = defaultLink, code = null, codeClass = '', frontmatter = true, ids = false } = {}) {
  let text = String(md ?? '').replace(/\r\n?/g, '\n')
  if (!frontmatter) text = stripFrontmatter(text)
  const ctx = {
    shift,
    link: (href) => {
      try {
        return link(href)
      } catch {
        return null
      }
    },
    code: code || ((body) => `<pre><code>${esc(body)}</code></pre>`),
    codeClass,
    headings: ids ? [] : null,
    used: new Set(),
  }
  const html = blocks(text.split('\n'), ctx).join('\n')
  return { html, headings: ctx.headings || [] }
}

module.exports = { renderMarkdown, render, esc, stripFrontmatter, SAFE_URL }
