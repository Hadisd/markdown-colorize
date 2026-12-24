// Front matter: simple YAML (key: value, [a, b] or a "- item" list) becomes a property list.
import { highlight } from './highlight'
import { escapeHtml } from './text'

type Prop = { key: string; values: string[]; list: boolean }

const unquote = (raw: string): { text: string; quoted: boolean } => {
  const v = raw.trim()
  // "double" allows backslash escapes, 'single' doubles its quote; either may be followed by a # comment.
  const dq = /^"((?:[^"\\]|\\.)*)"(?:\s+#.*)?$/.exec(v)
  if (dq) {
    return { text: dq[1].replace(/\\(.)/g, '$1'), quoted: true }
  }
  const sq = /^'((?:[^']|'')*)'(?:\s+#.*)?$/.exec(v)
  if (sq) {
    return { text: sq[1].replace(/''/g, "'"), quoted: true }
  }
  return { text: v.replace(/\s+#.*$/, ''), quoted: false }
}

const splitInlineList = (inner: string): string[] | null => {
  const out: string[] = []
  let cur = ''
  let quote = ''
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (quote) {
      cur += ch
      if (quote === '"' && ch === '\\' && i + 1 < inner.length) {
        cur += inner[++i]
      } else if (quote === "'" && ch === "'" && inner[i + 1] === "'") {
        cur += inner[++i]
      } else if (ch === quote) {
        quote = ''
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch
      cur += ch
    } else if (ch === '[' || ch === '{') {
      return null
    } else if (ch === ',') {
      out.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  if (quote) {
    return null
  }
  out.push(cur)
  return out.map((p) => p.trim()).filter((p) => p !== '')
}

/** null when the YAML is more than flat properties; the caller then shows it as code. */
const parseProps = (yamlText: string): Prop[] | null => {
  const props: Prop[] = []
  let openList: Prop | null = null
  for (const line of yamlText.split('\n')) {
    if (line.trim() === '' || /^\s*#/.test(line)) {
      continue
    }
    const item = /^\s*-(?:\s+(.*))?$/.exec(line)
    if (item) {
      if (!openList) {
        return null
      }
      if (/^[^"'\s][^"']*?:(\s|$)/.test(item[1] ?? '')) {
        return null // "- key: value" is a list of maps, not plain items
      }
      openList.values.push(item[1] ?? '')
      continue
    }
    const kv = /^([A-Za-z0-9_][\w .-]*?):(?:[ \t]+(.*))?$/.exec(line.trimEnd())
    if (!kv) {
      return null
    }
    const rawValue = (kv[2] ?? '').trim()
    const value = rawValue.startsWith('#') ? '' : rawValue
    openList = null
    if (value === '') {
      openList = { key: kv[1], values: [], list: true }
      props.push(openList)
    } else if (/^[|>&*!{]/.test(value)) {
      return null
    } else if (value.startsWith('[')) {
      const inner = /^\[(.*)\]\s*$/.exec(value)
      const items = inner ? splitInlineList(inner[1]) : null
      if (!items) {
        return null
      }
      props.push({ key: kv[1], values: items, list: true })
    } else {
      props.push({ key: kv[1], values: [value], list: false })
    }
  }
  return props.length ? props : null
}

const propValue = (raw: string): string => {
  const { text, quoted } = unquote(raw)
  const kind = quoted
    ? 'str'
    : /^(true|false|yes|no|on|off)$/i.test(text)
      ? 'bool'
      : /^[-+]?\d[\d_.]*$/.test(text)
        ? 'num'
        : /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[-+]\d{2}:?\d{2})?)?$/.test(text)
          ? 'date'
          : /^(null|~)$/i.test(text)
            ? 'null'
            : 'str'
  return `<span class="v-${kind}">${escapeHtml(text)}</span>`
}

export const frontMatterHtml = (yamlText: string): string => {
  const props = parseProps(yamlText)
  const head = '<div class="code-head"><span>front matter</span></div>'
  if (!props) {
    return `<div class="codeblock frontmatter">${head}<pre><code class="hljs">${highlight(yamlText, 'yaml')}</code></pre></div>\n`
  }
  const rows = props
    .map((p) => {
      const value = p.list
        ? p.values.length
          ? p.values.map((v) => `<span class="chip">${propValue(v)}</span>`).join('')
          : '<span class="v-null">empty</span>'
        : propValue(p.values[0])
      return `<div class="prop"><dt>${escapeHtml(p.key)}</dt><dd>${value}</dd></div>`
    })
    .join('')
  return `<div class="codeblock frontmatter"><dl class="props" title="front matter">${rows}</dl></div>\n`
}
