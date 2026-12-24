// Code coloring with highlight.js: the languages the page knows, and the HTML of code seen before.
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import diff from 'highlight.js/lib/languages/diff'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import go from 'highlight.js/lib/languages/go'
import ini from 'highlight.js/lib/languages/ini'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import latex from 'highlight.js/lib/languages/latex'
import lua from 'highlight.js/lib/languages/lua'
import markdown from 'highlight.js/lib/languages/markdown'
import php from 'highlight.js/lib/languages/php'
import python from 'highlight.js/lib/languages/python'
import ruby from 'highlight.js/lib/languages/ruby'
import rust from 'highlight.js/lib/languages/rust'
import scss from 'highlight.js/lib/languages/scss'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'
import { escapeHtml, lookup } from './text'

const LANGS: Record<string, Parameters<typeof hljs.registerLanguage>[1]> = {
  bash, c, cpp, csharp, css, diff, dockerfile, go, ini, java, javascript, json, kotlin,
  latex, lua, markdown, php, python, ruby, rust, scss, sql, swift, typescript, xml, yaml
}
for (const [name, def] of Object.entries(LANGS)) {
  hljs.registerLanguage(name, def)
}

// What people write after the opening fence, mapped to a registered language.
const ALIAS: Record<string, string> = {
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', tsx: 'typescript', mts: 'typescript',
  sh: 'bash', shell: 'bash', zsh: 'bash', fish: 'bash', console: 'bash',
  yml: 'yaml', html: 'xml', svg: 'xml', vue: 'xml', xhtml: 'xml',
  md: 'markdown', mdx: 'markdown', jsonc: 'json', json5: 'json',
  toml: 'ini', py: 'python', rb: 'ruby', rs: 'rust', cs: 'csharp', kt: 'kotlin',
  'c++': 'cpp', h: 'c', hpp: 'cpp', tex: 'latex', docker: 'dockerfile', patch: 'diff'
}

const resolveLang = (lang: string | undefined): string | null => {
  const first = (lang ?? '').trim().split(/[\s{]/)[0].toLowerCase()
  const name = lookup(ALIAS, first) ?? first
  return name && hljs.getLanguage(name) ? name : null
}

// Preview redraws and the Live view often color the same fence. Limit retained source and HTML
// together, so long editing sessions cannot build up an unbounded history of code versions.
const MAX_HIGHLIGHT_CHARS = 4_000_000
const MAX_HIGHLIGHTS = 256
const highlights = new Map<string, string>()
let highlightChars = 0

export const highlight = (code: string, lang: string | undefined): string => {
  const name = resolveLang(lang)
  if (!name) {
    return escapeHtml(code)
  }
  const key = `${name}\n${code}`
  const cached = highlights.get(key)
  if (cached !== undefined) {
    highlights.delete(key)
    highlights.set(key, cached)
    return cached
  }
  try {
    const html = hljs.highlight(code, { language: name, ignoreIllegals: true }).value
    const size = key.length + html.length
    if (size <= MAX_HIGHLIGHT_CHARS) {
      for (const [oldKey, oldHtml] of highlights) {
        if (highlightChars + size <= MAX_HIGHLIGHT_CHARS && highlights.size < MAX_HIGHLIGHTS) break
        highlights.delete(oldKey)
        highlightChars -= oldKey.length + oldHtml.length
      }
      highlights.set(key, html)
      highlightChars += size
    }
    return html
  } catch {
    return escapeHtml(code)
  }
}
