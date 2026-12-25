// Text as HTML and back, and the prefix of the ids the Markdown gives.

/** In front of every id the Markdown gives an element (headings, footnotes, HTML anchors), as on
 *  GitHub, so a heading such as "Outline" cannot take the id of a part of the editor. Links keep
 *  saying #outline; the editor adds the prefix when it follows one. */
export const ANCHOR_PREFIX = 'user-content-'

/** `table[key]` for a key from the document: "constructor" is not in the table, though every object has one. */
export const lookup = <T>(table: Record<string, T>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined)

const HAS_HTML_SPECIAL = /[&<>"]/
const HTML_SPECIAL = /[&<>"]/g
const HTML_CHAR: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }

export const escapeHtml = (s: string): string =>
  HAS_HTML_SPECIAL.test(s) ? s.replace(HTML_SPECIAL, (c) => HTML_CHAR[c]) : s

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™',
  hellip: '…', mdash: '—', ndash: '–', middot: '·', bull: '•', laquo: '«', raquo: '»',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”'
}

/** HTML text as characters: &amp;, &#39; and &#x27; become &, ' and '. Unknown names stay as written. */
export const decodeEntities = (s: string): string =>
  s.includes('&')
    ? s.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});/gi, (all, ref: string) => {
        if (ref[0] !== '#') {
          return lookup(ENTITIES, ref.toLowerCase()) ?? all
        }
        const code = /^#x/i.test(ref) ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
        return code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '\ufffd'
      })
    : s
