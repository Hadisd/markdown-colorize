// Raw HTML in the Markdown: a small, harmless set of tags and attributes is kept, the rest is shown as
// text. Images and badges are drawn here too, from Markdown and from <img>.
import { ANCHOR_PREFIX, decodeEntities, escapeHtml, lookup } from './text'

const SAFE_TAGS = new Set([
  'a', 'abbr', 'b', 'blockquote', 'br', 'caption', 'center', 'code', 'dd', 'del', 'details', 'div',
  'dl', 'dt', 'em', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'mark',
  'ol', 'p', 'picture', 'pre', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'summary', 'sup',
  'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul'
])
const VOID_TAGS = new Set(['br', 'hr', 'img'])
const SAFE_ATTRS = new Set(['href', 'title', 'alt', 'src', 'align', 'width', 'height', 'open', 'colspan', 'rowspan', 'id', 'name'])

/** A link the page may hold: web and mail addresses, and addresses without a scheme (a path, a
 *  #section, a ?query). Other schemes (javascript:, data:, file:...) are refused, and so are control
 *  characters, which browsers drop from an address and so could hide a scheme. */
export const safeUrl = (url: string): string | null => {
  const u = url.trim()
  if (/[\u0000-\u001f\u007f]/.test(u)) {
    return null
  }
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(u)
  return scheme === null || /^(?:https?|mailto)$/i.test(scheme[1]) ? u : null
}

// ---- images and badges ----
// The frame fetches nothing itself: an image is drawn as a placeholder whose data-img the editor
// (editor/images.ts) asks the plugin's worker for. Badges whose address says what they show are
// drawn as pills straight away.

const REMOTE_URL = /^(?:https?:)?\/\//i
const SHIELDS_HOST = /^(?:https?:)?\/\/(?:[^/?#]*\.)?shields\.io\//i
const BADGE_HOST =
  /shields\.io|badgen\.net|badge\.fury\.io|codecov\.io|coveralls\.io|travis-ci\.(?:com|org)|circleci\.com|app\.codacy\.com|\/badge[./?]|\/badge\.svg|badge\.svg/i

const BADGE_COLORS: Record<string, string> = {
  brightgreen: 'green', green: 'green', yellowgreen: 'green', success: 'green',
  yellow: 'yellow', orange: 'orange', important: 'orange', red: 'pink', critical: 'pink',
  blue: 'blue', informational: 'blue', lightblue: 'cyan', cyan: 'cyan',
  purple: 'lav', blueviolet: 'lav', violet: 'lav', teal: 'mint',
  lightgrey: 'dim', lightgray: 'dim', grey: 'dim', gray: 'dim', inactive: 'dim'
}

const badgeColor = (raw: string | undefined): string => {
  const name = (raw ?? '').toLowerCase()
  const known = lookup(BADGE_COLORS, name)
  if (known) {
    return `var(--${known})`
  }
  return /^[0-9a-f]{3}$|^[0-9a-f]{6}$/.test(name) ? `#${name}` : 'var(--lav)'
}

const unescapeShield = (s: string): string => {
  let text = s
  try {
    text = decodeURIComponent(s)
  } catch {
    // keep the raw text
  }
  // shields.io: "--" is a dash, "__" is an underscore, a single "_" is a space.
  return text.replace(/__/g, '\u0001').replace(/_/g, ' ').replace(/\u0001/g, '_')
}

const badgeHtml = (label: string, message: string, color: string, title: string, load = ''): string =>
  `<span class="badge"${load} title="${escapeHtml(title)}">` +
  (label ? `<span class="badge-l">${escapeHtml(label)}</span>` : '') +
  `<span class="badge-m" style="--b:${color}">${escapeHtml(message)}</span></span>`

/** img.shields.io/badge/<label>-<message>-<color>.svg says everything the badge shows. */
const staticBadge = (src: string): string | null => {
  const m = /\/badge\/([^?#]+)/i.exec(src)
  if (!m) {
    return null
  }
  const path = m[1].replace(/\.(svg|png)$/i, '').replace(/--/g, '\u0000')
  const parts = path.split('-').map((p) => unescapeShield(p.replace(/\u0000/g, '-')))
  if (parts.length === 3) {
    return badgeHtml(parts[0], parts[1], badgeColor(parts[2]), src)
  }
  if (parts.length === 2) {
    return badgeHtml('', parts[0], badgeColor(parts[1]), src)
  }
  return null
}

const IMG_SIZE = /^\d{1,4}(?:px|%)?$/

/** The attributes that let the editor load an image: its address (web, file: or a path), alt text
 *  and size. Nothing for an address of another kind. */
const loadAttrs = (alt: string, src: string, size: { width?: string; height?: string } = {}): string => {
  let s = src.trim().replace(/^<|>$/g, '')
  if (s.startsWith('//')) {
    s = `https:${s}`
  }
  const ok = s.length > 0 && s.length <= 4096 && (/^(?:https?|file):/i.test(s) || /^[a-z]:[\\/]/i.test(s) || !/^[a-z][a-z0-9+.-]*:/i.test(s))
  if (!ok) {
    return ''
  }
  let out = ` data-img="${escapeHtml(s)}" data-alt="${escapeHtml(alt)}"`
  if (size.width && IMG_SIZE.test(size.width.trim())) {
    out += ` data-w="${size.width.trim()}"`
  }
  if (size.height && IMG_SIZE.test(size.height.trim())) {
    out += ` data-h="${size.height.trim()}"`
  }
  return out
}

export const imageHtml = (alt: string, src: string, size: { width?: string; height?: string } = {}): string => {
  const trimmed = src.trim()
  // Pictures embedded in the Markdown (data: URIs) are drawn at once. The pattern keeps this to
  // base64 image data, so nothing else can ride in through `src`.
  if (
    (trimmed.charCodeAt(0) === 100 || trimmed.charCodeAt(0) === 68) &&
    /^data:image\/(?:png|jpe?g|gif|webp|svg\+xml|avif|apng|bmp|x-icon);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)
  ) {
    const w = size.width && IMG_SIZE.test(size.width.trim()) ? size.width.trim().replace(/px$/, '') : ''
    const h = size.height && IMG_SIZE.test(size.height.trim()) ? size.height.trim().replace(/px$/, '') : ''
    const dims = w ? ` width="${w}"${h ? ` height="${h}"` : ''}` : h ? ` style="height:${/\d$/.test(h) ? `${h}px` : h}"` : ''
    const img = `<img class="md-img" src="${trimmed}" alt="${escapeHtml(alt)}"${dims}>`
    // The alt text as a caption below; editor/images.ts draws loaded images the same way.
    return alt.trim() ? `<span class="md-fig">${img}<span class="md-cap">${escapeHtml(alt.trim())}</span></span>` : img
  }
  if (REMOTE_URL.test(trimmed) && BADGE_HOST.test(trimmed)) {
    const fixed = SHIELDS_HOST.test(trimmed) ? staticBadge(trimmed) : null
    if (fixed) {
      return fixed
    }
    // A live badge (build status, version, license...): its text is only known to the server, so
    // until the real one loads show the alt text, split at "label: message" when it has that shape.
    const text = alt.trim() || 'badge'
    const split = /^(.{1,40}?):\s+(.+)$/.exec(text)
    const load = loadAttrs(alt, src)
    return split ? badgeHtml(split[1], split[2], 'var(--lav)', src, load) : badgeHtml('', text, 'var(--lav)', src, load)
  }
  return `<span class="img-ph"${loadAttrs(alt, src, size)} title="${escapeHtml(src)}"><span class="img-ph-icon">▣</span>${escapeHtml(alt || 'image')}</span>`
}

const cleanTag = (raw: string): string => {
  const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)([\s\S]*?)(\/?)>$/.exec(raw)
  if (!m) {
    return escapeHtml(raw)
  }
  const [, closing, rawName, rest] = m
  const name = rawName.toLowerCase()
  if (!SAFE_TAGS.has(name)) {
    return escapeHtml(raw)
  }
  if (closing) {
    return VOID_TAGS.has(name) ? '' : `</${name}>`
  }
  const attrs: Record<string, string> = Object.create(null)
  for (const a of rest.matchAll(/([a-zA-Z][\w:-]*)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    const key = a[1].toLowerCase()
    if (SAFE_ATTRS.has(key) && !(key in attrs)) {
      // Values are HTML: &amp; is "&". Decoded here, checked, and escaped once when written.
      attrs[key] = decodeEntities(a[3] ?? a[4] ?? a[5] ?? '')
    }
  }
  if (name === 'img') {
    return imageHtml(attrs.alt ?? '', attrs.src ?? '', attrs)
  }
  let out = `<${name}`
  // <a name="install"> or id="...": somewhere a #link can jump to, named like the page's other anchors.
  const anchor = (attrs.id ?? (name === 'a' ? attrs.name : undefined) ?? '').trim()
  if (anchor) {
    out += ` id="${ANCHOR_PREFIX}${escapeHtml(anchor)}"`
  }
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'id' || key === 'name') {
      continue
    }
    if (key === 'href' || key === 'src') {
      const url = safeUrl(value)
      if (url === null) {
        continue
      }
      out += key === 'href' ? ` href="${escapeHtml(url)}" data-href="${escapeHtml(url)}"` : ''
    } else {
      out += ` ${key}="${escapeHtml(value)}"`
    }
  }
  return `${out}${VOID_TAGS.has(name) ? ' /' : ''}>`
}

export const cleanHtml = (raw: string): string =>
  raw
    .split(/(<!--[\s\S]*?-->|<\/?[a-zA-Z](?:"[^"]*"|'[^']*'|[^>"'])*>)/)
    .map((part, i) => {
      if (i % 2 === 0) {
        return part.replace(/</g, '&lt;').replace(/>/g, '&gt;')
      }
      return part.startsWith('<!--') ? '' : cleanTag(part)
    })
    .join('')

const CONTAINER_TAGS = new Set([...SAFE_TAGS].filter((t) => !VOID_TAGS.has(t)))

/** How many elements a piece of raw HTML leaves open (negative when it closes more). */
export const openTags = (html: string): number => {
  let depth = 0
  const cleaned = html.includes('<!--') ? html.replace(/<!--[\s\S]*?-->/g, '') : html
  for (const m of cleaned.matchAll(/<(\/?)([a-zA-Z][\w-]*)\b(?:"[^"]*"|'[^']*'|[^>"'/]|\/(?!>))*(\/?)>/g)) {
    if (CONTAINER_TAGS.has(m[2].toLowerCase()) && !m[3]) {
      depth += m[1] ? -1 : 1
    }
  }
  return depth
}
