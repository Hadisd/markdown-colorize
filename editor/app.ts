import { ANCHOR_PREFIX, highlightCode, renderBlocks, type Block } from './vendor/render.js'
import KATEX_CSS from './vendor/katex-css.js'
import type { LiveEditor, LiveOptions } from './vendor/live.js'
import { renderDiagrams } from './diagrams'
import { mountFind } from './find'
import { createImageLoader, showImages } from './images'
import { PageHistory } from './history'
import { CSS } from './styles'
import { taskMarks, toggleTask } from './tasks'
import { mountTableEditing } from './tableEdit'
import { start } from './sync'

// Orca does not tell a plugin frame which fonts the person picked, so fonts are plugin settings
// (Settings → Plugins → Markdown Colorize). The toolbar buttons write the same settings.
type Mode = 'auto' | 'dark' | 'light'
type Prefs = {
  outline: boolean
  vivid: boolean
  wide: boolean
  mode: Mode
  textFont: string
  codeFont: string
  fontSize: number
}


const DEFAULT_PREFS: Prefs = { outline: false, vivid: true, wide: true, mode: 'auto', textFont: '', codeFont: '', fontSize: 15 }

const readPrefs = async (): Promise<Prefs> => {
  try {
    const s = await orca.settings.get()
    const size = Number(s.fontSize)
    return {
      outline: s.showOutline === true,
      vivid: s.colorStyle !== 'dim',
      wide: s.contentWidth !== 'narrow',
      mode: s.themeMode === 'dark' || s.themeMode === 'light' ? s.themeMode : 'auto',
      textFont: typeof s.textFont === 'string' ? s.textFont : '',
      codeFont: typeof s.codeFont === 'string' ? s.codeFont : '',
      fontSize: Number.isFinite(size) && size >= 11 && size <= 28 ? size : DEFAULT_PREFS.fontSize
    }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

/** "Inter" or "Inter, Helvetica" becomes a safe font-family list; anything odd is dropped. */
const fontStack = (input: string, fallback: string): string => {
  const names = input
    .split(',')
    .map((n) => n.replace(/["'`;{}()<>\\/@:]/g, '').trim())
    .filter((n) => n.length > 0 && n.length <= 64)
    .slice(0, 6)
  return names.length ? `${names.map((n) => `"${n}"`).join(', ')}, ${fallback}` : fallback
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, v)
  }
  node.textContent = text
  return node
}

/**
 * Shows the open file as colored Markdown. Click a block (a paragraph, heading, list, code block...)
 * and that block turns into an editor for its own Markdown; click away and it is drawn again.
 */
export async function mountViewer(options: {
  mdx: boolean
  editor: (parent: HTMLElement, options: LiveOptions) => LiveEditor
}): Promise<void> {
  const style = el('style')
  style.textContent = KATEX_CSS + CSS
  document.head.append(style)

  const prefs = await readPrefs()
  const shell = el('div', { id: 'shell' })
  const bar = el('div', { id: 'bar' })
  const info = el('span', {}, '')
  const outlineBtn = el('button', { type: 'button', title: 'Show or hide the headings list' }, 'Outline')
  const widthBtn = el('button', { type: 'button', title: 'Limit the text to a comfortable reading width' }, 'Narrow')
  const paletteBtn = el('button', { type: 'button', title: 'Soften the colors' }, 'Dim')
  const modeBtns = (['auto', 'dark', 'light'] as const).map((m) =>
    el('button', { type: 'button', 'data-mode': m, title: m === 'auto' ? "Follow Orca's theme" : `Always ${m}` }, m[0].toUpperCase() + m.slice(1))
  )
  const modeGroup = el('span', { class: 'seg', role: 'group', 'aria-label': 'Theme' })
  modeGroup.append(...modeBtns)
  bar.append(info, el('span', { class: 'grow' }), outlineBtn, modeGroup, widthBtn, paletteBtn)
  const main = el('div', { id: 'main' })
  const scroll = el('div', { id: 'scroll' })
  const docEl = el('article', { id: 'doc' })
  const outline = el('nav', { id: 'outline', 'aria-label': 'Outline' })
  scroll.append(docEl)
  main.append(scroll, outline)
  shell.append(bar, main)
  document.body.append(shell)
  const find = mountFind({ bar, before: outlineBtn, docEl })
  // Images come from the plugin's worker; the document's text lets it find which file this is.
  const images = createImageLoader({
    request: (name, input) =>
      orca.plugin ? orca.plugin.request(name, input as never) : Promise.reject(new Error('the plugin worker is not available')),
    text: () => doc.value
  })

  // The outline marks the heading you are reading.
  let spyFrame = 0
  const spy = (): void => {
    cancelAnimationFrame(spyFrame)
    spyFrame = requestAnimationFrame(() => {
      if (outline.hidden) {
        return
      }
      const box = scroll.getBoundingClientRect()
      const line = box.top + 24
      // At the very end the last headings can never reach the top, so any one in view counts.
      const atEnd = scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2
      // The headings the outline lists, which have a # anchor; an <h2 id="..."> written in HTML has none.
      const headings = Array.from(docEl.querySelectorAll<HTMLElement>(':is(h1, h2, h3, h4, h5, h6) > a.anchor'), (a) => a.parentElement as HTMLElement)
      let id = headings[0]?.id ?? '' // above the first heading, the first one is marked
      for (const h of headings) {
        const top = h.getBoundingClientRect().top
        if (top > line && !(atEnd && top < box.bottom)) {
          break
        }
        id = h.id
      }
      outline.querySelectorAll<HTMLElement>('a').forEach((a) => {
        const on = `${ANCHOR_PREFIX}${a.getAttribute('data-href')?.slice(1)}` === id
        if (on && !a.classList.contains('current')) {
          a.scrollIntoView({ block: 'nearest' }) // keep the marked heading in view in a long outline
        }
        a.classList.toggle('current', on)
      })
    })
  }
  scroll.addEventListener('scroll', spy, { passive: true })
  let lastLook = ''
  const applyPrefs = (): void => {
    const root = document.documentElement
    root.classList.toggle('vivid', prefs.vivid)
    root.style.setProperty('--md-width', prefs.wide ? 'none' : '820px')
    widthBtn.setAttribute('aria-pressed', String(!prefs.wide))
    // Orca stamps `light` or `dark` on <html>; "Auto" copies it, "Dark" and "Light" ignore it.
    const shown = prefs.mode === 'auto' ? (root.classList.contains('light') ? 'light' : 'dark') : prefs.mode
    root.classList.toggle('mode-light', shown === 'light')
    root.classList.toggle('force-dark', prefs.mode === 'dark')
    root.classList.toggle('force-light', prefs.mode === 'light')
    for (const b of modeBtns) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-mode') === prefs.mode))
    }
    root.style.setProperty('--md-size', `${prefs.fontSize}px`)
    root.style.setProperty(
      '--md-text-font',
      fontStack(prefs.textFont, 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif')
    )
    root.style.setProperty(
      '--md-code-font',
      fontStack(prefs.codeFont, 'ui-monospace, "SF Mono", Menlo, Consolas, monospace')
    )
    const look = [prefs.mode, prefs.vivid, shown, prefs.textFont, prefs.fontSize].join('|')
    if (look !== lastLook) {
      lastLook = look
      void renderDiagrams(docEl, true) // diagrams take their colors from the page, so they redraw with it
    }
    outline.hidden = !prefs.outline
    spy()
    outlineBtn.setAttribute('aria-pressed', String(prefs.outline))
    paletteBtn.setAttribute('aria-pressed', String(!prefs.vivid))
  }
  const remember = (key: string, value: string | boolean): void => {
    orca.settings.set(key, value).catch(() => {
      // The choice still applies for this tab; it just is not saved.
    })
  }
  outlineBtn.addEventListener('click', () => {
    prefs.outline = !prefs.outline
    remember('showOutline', prefs.outline)
    applyPrefs()
  })
  for (const b of modeBtns) {
    b.addEventListener('click', () => {
      prefs.mode = b.getAttribute('data-mode') as Mode
      remember('themeMode', prefs.mode)
      applyPrefs()
    })
  }
  widthBtn.addEventListener('click', () => {
    prefs.wide = !prefs.wide
    remember('contentWidth', prefs.wide ? 'full' : 'narrow')
    applyPrefs()
  })
  paletteBtn.addEventListener('click', () => {
    prefs.vivid = !prefs.vivid
    remember('colorStyle', prefs.vivid ? 'vivid' : 'dim')
    applyPrefs()
  })
  applyPrefs()
  // Orca switching its theme (or rewriting <html>'s classes) must not undo "Auto", "Dark" or "Light".
  orca.on('theme', () => applyPrefs())
  new MutationObserver(() => applyPrefs()).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  // A change made in Settings reaches every open Colorized tab.
  orca.settings.onDidChange(() => {
    void readPrefs().then((next) => {
      Object.assign(prefs, next)
      applyPrefs()
    })
  })

  const blockHtml = (b: Block, shift = 0): string =>
    `<div class="blk" tabindex="-1" data-from="${b.from + shift}" data-to="${b.to + shift}">${b.html}</div>`
  const ensureTabStop = (): void => {
    if (!docEl.querySelector('.blk[tabindex="0"]')) {
      docEl.querySelector<HTMLElement>('.blk')?.setAttribute('tabindex', '0')
    }
  }
  const showOutline = (toc: { depth: number; text: string; id: string }[]): void => {
    outline.replaceChildren(
      ...toc.map((h) => el('a', { href: `#${h.id}`, 'data-href': `#${h.id}`, class: `d${h.depth}` }, h.text))
    )
    spy()
  }
  const showInfo = (words: number): void => {
    info.textContent = words === 0 ? '' : `${words.toLocaleString()} words · ${Math.max(1, Math.round(words / 220))} min read`
  }
  const EMPTY = '<div class="blk blk-empty" tabindex="0" data-from="0" data-to="0"><p class="empty">This file is empty. Click to start writing.</p></div>'
  // The file's link reference definitions ([id]: url), for a block drawn again on its own.
  let definitions = ''
  // An edit changed something other blocks show (a heading id, a footnote number, a definition).
  let pageStale = false

  const draw = (text: string): void => {
    pageStale = false
    const keep = scroll.scrollTop
    if (text.trim() === '') {
      docEl.innerHTML = EMPTY
      outline.replaceChildren()
      showInfo(0)
      definitions = ''
      showImages(docEl, images)
      return
    }
    let rendered: ReturnType<typeof renderBlocks>
    try {
      rendered = renderBlocks(text, { mdx: options.mdx })
    } catch {
      // Extremely nested input can overflow the parser; show a note instead of a blank page.
      docEl.replaceChildren(el('p', { class: 'empty' }, 'This file is too complex to draw here. Open the Source view.'))
      outline.replaceChildren()
      showInfo(0)
      showImages(docEl, images)
      return
    }
    docEl.innerHTML = rendered.blocks.map((b) => blockHtml(b)).join('') // raw HTML in it is already cleaned
    definitions = rendered.definitions
    showOutline(rendered.toc)
    showInfo(rendered.words)
    ensureTabStop()
    scroll.scrollTop = keep
    void renderDiagrams(docEl)
    showImages(docEl, images)
    find.refresh()
  }

  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement
    const copy = target.closest<HTMLButtonElement>('.copy')
    if (copy) {
      const block = copy.closest('.codeblock')
      const code = block?.querySelector('[data-src]')?.getAttribute('data-src') ?? block?.querySelector('code')?.textContent ?? ''
      navigator.clipboard
        ?.writeText(code)
        .then(() => {
          copy.textContent = 'Copied'
          setTimeout(() => (copy.textContent = 'Copy'), 1200)
        })
        .catch(() => {
          copy.textContent = 'Blocked'
        })
      return
    }
    const link = target.closest<HTMLElement>('[data-href]')
    if (!link) {
      return
    }
    event.preventDefault()
    const url = link.getAttribute('data-href') ?? ''
    if (url.startsWith('#')) {
      let id = url.slice(1)
      try {
        id = decodeURIComponent(id)
      } catch {
        // a bare % (#100%): the id as written
      }
      // As on GitHub, #Install also finds #install.
      const target = document.getElementById(ANCHOR_PREFIX + id) ?? document.getElementById(ANCHOR_PREFIX + id.toLowerCase())
      target?.scrollIntoView({ block: 'start' })
    } else if (/^(https?:|mailto:)/i.test(url)) {
      void orca.shell?.openExternal(url)
    }
  })

  const doc = await start()
  const eol = doc.value.includes('\r\n') ? '\r\n' : '\n' // line endings are kept as the file had them
  const norm = (t: string): string => t.replace(/\r\n?/g, '\n')
  let current = norm(doc.value)
  const canEdit = !doc.readOnly
  docEl.classList.toggle('editable', canEdit)

  type Editing = { el: HTMLElement; editor: LiveEditor; pre: string; originalLength: number; originalHtml: string; stop: AbortController }
  let editing: Editing | null = null
  const history = new PageHistory()
  let sessionBefore = current
  // Curved arrows drawn as SVG, so they look the same with any font.
  const arrow = (d: string): string =>
    `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:block"><path d="${d}"/></svg>`
  const undoBtn = el('button', { type: 'button', class: 'icon', title: 'Undo the last edit (Ctrl/Cmd+Z)', 'aria-label': 'Undo' })
  const redoBtn = el('button', { type: 'button', class: 'icon', title: 'Redo (Ctrl/Cmd+Shift+Z)', 'aria-label': 'Redo' })
  undoBtn.innerHTML = arrow('M5.5 3 2.5 6l3 3M2.5 6H9a4.5 4.5 0 0 1 0 9H6')
  redoBtn.innerHTML = arrow('M10.5 3l3 3-3 3M13.5 6H7a4.5 4.5 0 0 0 0 9h3')
  undoBtn.hidden = redoBtn.hidden = !canEdit
  bar.insertBefore(undoBtn, outlineBtn)
  bar.insertBefore(redoBtn, outlineBtn)
  const syncHistoryButtons = (): void => {
    undoBtn.disabled = !history.canUndo
    redoBtn.disabled = !history.canRedo
  }
  syncHistoryButtons()
  let redrawTimer: ReturnType<typeof setTimeout> | undefined
  /** Redraws the whole page once nothing is being edited, when an edit left it stale. Called again
   *  whenever a block or a table is left, so a redraw put off by editing still happens. */
  const scheduleRedraw = (): void => {
    clearTimeout(redrawTimer)
    if (!pageStale) {
      return
    }
    redrawTimer = setTimeout(() => {
      // A table cell being typed in would be wiped out; leaving it calls this again.
      if (!editing && !tables.busy()) {
        draw(current)
      }
    }, 400)
  }

  /** The outline, word count and link definitions, from the whole file; true when the definitions changed. */
  const refreshMeta = (): boolean => {
    try {
      const page = renderBlocks(current, { mdx: options.mdx, metaOnly: true })
      showOutline(page.toc)
      showInfo(page.words)
      const changed = page.definitions !== definitions
      definitions = page.definitions
      return changed
    } catch {
      return false // nothing to update
    }
  }

  /** Where in a block's Markdown a click landed: lines up the text before the click with the source, skipping symbols. */
  const sourceOffsetAt = (blk: HTMLElement, x: number, y: number, raw: string): number => {
    if (blk.querySelector('.codeblock, .table-wrap, .diagram, .katex-display, .math-block, .callout')) {
      return raw.length
    }
    try {
      const probe = document as unknown as { caretRangeFromPoint?: (x: number, y: number) => Range | null }
      const caret = probe.caretRangeFromPoint?.(x, y)
      if (!caret || !blk.contains(caret.startContainer)) {
        return raw.length
      }
      const before = document.createRange()
      before.setStart(blk, 0)
      before.setEnd(caret.startContainer, caret.startOffset)
      let i = 0
      for (const ch of before.toString().replace(/\s+/g, ' ')) {
        if (ch === ' ') {
          continue
        }
        const next = raw.indexOf(ch, i)
        if (next < 0 || next - i > 120) {
          return raw.length // symbols and text did not line up; the end is a safe place
        }
        i = next + 1
      }
      return Math.min(raw.length, i)
    } catch {
      return raw.length
    }
  }

  const save = (): void => {
    doc.change(eol === '\n' ? current : current.replace(/\n/g, '\r\n'))
  }

  const escapeText = (t: string): string => t.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'))

  const endEdit = (focusResult = false): void => {
    if (!editing) {
      return
    }
    const { el: box, editor, pre, originalLength, originalHtml, stop } = editing
    const text = editor.getText()
    editing = null
    stop.abort() // the block's focusout listener
    editor.destroy()
    history.record(sessionBefore, current) // one undo step per editing session
    syncHistoryButtons()
    // Blocks after this one moved by however much the text grew or shrank.
    const delta = text.length - originalLength
    let next = box.nextElementSibling as HTMLElement | null
    while (next) {
      if (next.dataset.from !== undefined) {
        next.dataset.from = String(Number(next.dataset.from) + delta)
        next.dataset.to = String(Number(next.dataset.to) + delta)
      }
      next = next.nextElementSibling as HTMLElement | null
    }
    // Only looked at, not changed (a click through, or arrowing past): nothing else on the page moved.
    const changed = sessionBefore !== current
    // The whole file first: the outline, the word count, and the link definitions this block may use.
    // A definition added, changed or removed is used by other blocks too, so the page is redrawn.
    let wholePage = changed && refreshMeta()
    // Removing a heading or note changes other blocks' ids and numbers too.
    wholePage ||= changed && /<h[1-6]\b|fn-ref|fn-def/.test(originalHtml)
    if (!changed && originalHtml !== '') {
      box.classList.remove('editing')
      box.innerHTML = originalHtml // as the page drew it, heading ids and all
    } else if (text.trim() === '') {
      box.remove()
    } else {
      let pieces: Block[] = []
      try {
        pieces = renderBlocks(text, { mdx: options.mdx, definitions }).blocks
      } catch {
        pieces = []
      }
      // Heading ids and footnote numbers depend on the whole page, so such blocks trigger a redraw.
      wholePage ||= changed && (pieces.some((b) => /<h[1-6]\b|fn-ref|fn-def/.test(b.html)) || /\[\^[^\]\s]+\]/.test(text))
      box.outerHTML = pieces.length
        ? pieces.map((b) => blockHtml(b, pre.length)).join('')
        : `<div class="blk" tabindex="-1" data-from="${pre.length}" data-to="${pre.length + text.length}"><p>${escapeText(text)}</p></div>`
    }
    if (!docEl.querySelector('.blk')) {
      docEl.innerHTML = EMPTY
    }
    void renderDiagrams(docEl)
    showImages(docEl, images)
    find.refresh()
    ensureTabStop()
    if (focusResult) {
      docEl.querySelector<HTMLElement>(`.blk[data-from="${pre.length}"]`)?.focus() // Esc keeps you in the keyboard flow
    }
    // Redraw the whole page once typing has stopped. The need is remembered, so moving on to another
    // block (which cancels the timer) does not lose it: the next block to close schedules it again.
    pageStale ||= wholePage
    scheduleRedraw()
  }

  const startEdit = (blk: HTMLElement | null, x: number, y: number, place?: 'start' | 'end'): void => {
    if (!canEdit) {
      return
    }
    tables.finish()
    endEdit()
    clearTimeout(redrawTimer)
    let box: HTMLElement
    let from: number
    let to: number
    let prefix = ''
    const existing = blk !== null && !blk.classList.contains('blk-empty')
    if (blk && existing) {
      box = blk
      from = Number(blk.dataset.from)
      to = Number(blk.dataset.to)
    } else {
      // A new block at the end of the file (or the first block of an empty one).
      blk?.remove()
      from = to = current.length
      prefix = current === '' || current.endsWith('\n\n') ? '' : current.endsWith('\n') ? '\n' : '\n\n'
      box = document.createElement('div')
      box.className = 'blk'
      docEl.append(box)
    }
    if (!(from >= 0 && to >= from && to <= current.length)) {
      return
    }
    const raw = current.slice(from, to)
    sessionBefore = current
    const cursor = place === 'start' ? 0 : place === 'end' || !blk || !existing ? raw.length : sourceOffsetAt(blk, x, y, raw)
    const pre = current.slice(0, from) + prefix
    const post = current.slice(to)
    const originalHtml = existing ? box.innerHTML : ''
    box.classList.add('editing')
    box.replaceChildren()
    const editor = options.editor(box, {
      doc: raw,
      highlight: highlightCode,
      onChange: (text) => {
        current = pre + text + post
        save()
        showInfo((current.match(/[\p{L}\p{N}'’-]+/gu) ?? []).length)
      },
      onOpenLink: (url) => {
        if (/^(https?:|mailto:)/i.test(url)) {
          void orca.shell?.openExternal(url) // needs the click that got us here
        }
      },
      onExit: () => endEdit(true),
      onBoundary: (direction) => {
        // Arrow past the first or last line: carry on into the neighboring block.
        const box = editing?.el
        let target = box ? (direction === 'down' ? box.nextElementSibling : box.previousElementSibling) : null
        while (target && !target.classList.contains('blk')) {
          target = direction === 'down' ? target.nextElementSibling : target.previousElementSibling
        }
        if (target instanceof HTMLElement && !target.classList.contains('blk-empty')) {
          endEdit()
          startEdit(target, 0, 0, direction === 'down' ? 'start' : 'end')
        }
      }
    })
    const stop = new AbortController()
    editing = { el: box, editor, pre, originalLength: to - from, originalHtml, stop }
    box.addEventListener('focusout', (event) => {
      const moved = event.relatedTarget as Node | null
      // Leaving the window is not leaving the block; stay in it until focus really moves.
      if (editing && editing.el === box && !(moved && box.contains(moved)) && (moved !== null || document.hasFocus())) {
        endEdit()
      }
    }, { signal: stop.signal })
    editor.setCursor(cursor)
    editor.focus()
  }

  type Near = { blk: HTMLElement; caretX: number; place?: 'start' | 'end' }
  /** A press beside or between blocks (their margins belong to the page, not to a block) is for the
   *  nearest block: its start from above, its end from below, the line at that height from the side.
   *  Below the last block there is none, and a press there starts a new block at the end of the file. */
  const blockNear = (x: number, y: number): Near | null => {
    const blocks = Array.from(docEl.querySelectorAll<HTMLElement>('.blk'))
    const last = blocks[blocks.length - 1]
    if (!last || y > last.getBoundingClientRect().bottom) {
      return null
    }
    let near: Near | null = null
    let distance = Infinity
    for (const blk of blocks) {
      const box = blk.getBoundingClientRect()
      const d = y < box.top ? box.top - y : y > box.bottom ? y - box.bottom : 0
      if (d < distance) {
        distance = d
        const place = y < box.top ? 'start' : y > box.bottom ? 'end' : undefined
        near = { blk, caretX: Math.min(Math.max(x, box.left + 1), box.right - 1), place }
      }
    }
    return near
  }

  // Which block was pressed is decided on mouse down, before another block finishes editing and
  // the page shifts under the pointer.
  let pressed: { blk: HTMLElement | null; place?: 'start' | 'end'; caretX: number; interactive: boolean; x: number; y: number } | null = null
  scroll.addEventListener(
    'mousedown',
    (event) => {
      const target = event.target as HTMLElement
      if (event.button !== 0 || (editing && editing.el.contains(target))) {
        pressed = null
        return
      }
      const blk = target.closest<HTMLElement>('.blk')
      const near = !blk && (target === scroll || target === docEl) ? blockNear(event.clientX, event.clientY) : null
      pressed = {
        blk: blk ?? near?.blk ?? null,
        place: near?.place,
        caretX: near?.caretX ?? event.clientX,
        interactive: !!target.closest('a, button, [data-href], .copy, .anchor, summary, input, select, textarea, [contenteditable]'),
        x: event.clientX,
        y: event.clientY
      }
    },
    true
  )
  scroll.addEventListener('mouseup', (event) => {
    const p = pressed
    pressed = null
    if (!p || !canEdit || p.interactive) {
      return
    }
    if (Math.abs(event.clientX - p.x) > 4 || Math.abs(event.clientY - p.y) > 4) {
      return // a drag to select text
    }
    if (!window.getSelection()?.isCollapsed) {
      return
    }
    const target = event.target as HTMLElement
    if (!p.blk) {
      // The empty space below the text: start a new block at the end of the file.
      if (target === scroll || target === docEl) {
        startEdit(null, p.x, p.y)
      }
      return
    }
    const cell = target.closest<HTMLElement>('td, th')
    if (cell && p.blk.contains(cell) && tables.start(cell)) {
      return // a table cell is edited in place
    }
    if (p.blk.isConnected) {
      startEdit(p.blk, p.caretX, p.y, p.place)
    }
  })
  docEl.addEventListener('contextmenu', (event) => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>('td, th')
    if (cell && !editing && tables.menu(cell, event.clientX, event.clientY)) {
      event.preventDefault()
    }
  })

  // ---- tables: a click on a cell edits that cell in place (see tableEdit.ts)
  const tables = mountTableEditing({
    docEl,
    canEdit: () => canEdit && !editing,
    text: () => current,
    write: (next) => {
      current = next
      save()
    },
    record: (before, after) => {
      history.record(before, after)
      syncHistoryButtons()
    },
    render: (markdown) => renderBlocks(markdown, { mdx: options.mdx, definitions }).blocks.map((b) => b.html).join(''),
    rendered: () => {
      refreshMeta()
      scheduleRedraw() // waits while a cell is being typed in; runs once the table is left
      showImages(docEl, images)
      find.refresh()
    },
    editMarkdown: (blk) => startEdit(blk, 0, 0, 'start')
  })

  // ---- task boxes: a click ticks or clears the box in the file, without opening the block's editor
  // (mousedown above counts a button as interactive). One click is one undo step.
  docEl.addEventListener('click', (event) => {
    const box = (event.target as HTMLElement).closest<HTMLButtonElement>('button.task')
    const blk = box?.closest<HTMLElement>('.blk')
    if (!box || !blk || !canEdit || editing?.el === blk) {
      return
    }
    event.preventDefault()
    endEdit() // another block being edited: finish it first, so this block's place in the file is current
    const from = Number(blk.dataset.from)
    const to = Number(blk.dataset.to)
    const boxes = Array.from(blk.querySelectorAll('button.task'))
    const marks = from >= 0 && to <= current.length ? taskMarks(current.slice(from, to)) : []
    const at = from + (marks[boxes.indexOf(box)] ?? -1)
    const next = marks.length === boxes.length ? toggleTask(current, at) : null
    if (next === null) {
      startEdit(blk, 0, 0, 'start') // the boxes and the Markdown do not line up: edit it by hand
      return
    }
    if ((current[at] !== ' ') !== box.classList.contains('done')) {
      draw(current) // the page is behind the file; show it as it is rather than guess
      return
    }
    history.record(current, next)
    syncHistoryButtons()
    current = next
    save()
    const done = next[at] !== ' '
    box.classList.toggle('done', done)
    box.classList.toggle('todo', !done)
    box.setAttribute('aria-pressed', String(done))
    box.setAttribute('aria-label', done ? 'Done' : 'To do')
  })

  // ---- undo and redo for the whole page (a block's own editor keeps history only while it is open)
  const stepHistory = (kind: 'undo' | 'redo'): void => {
    if (editing) {
      return
    }
    tables.finish()
    const result = kind === 'undo' ? history.undo(current) : history.redo(current)
    syncHistoryButtons()
    if (!result) {
      return
    }
    clearTimeout(redrawTimer)
    current = result.text
    save()
    draw(current)
    const touched = Array.from(docEl.querySelectorAll<HTMLElement>('.blk')).find(
      (b) => Number(b.dataset.from) <= result.at && result.at <= Number(b.dataset.to)
    )
    touched?.scrollIntoView({ block: 'nearest' })
  }
  undoBtn.addEventListener('click', () => stepHistory('undo'))
  redoBtn.addEventListener('click', () => stepHistory('redo'))
  document.addEventListener('keydown', (event) => {
    if (!canEdit || !(event.ctrlKey || event.metaKey) || event.altKey) {
      return
    }
    const target = event.target as HTMLElement
    if (editing || target.closest('input, textarea, .cm-editor, [contenteditable]')) {
      return // those have their own undo
    }
    const key = event.key.toLowerCase()
    if (key === 'z' || key === 'y') {
      event.preventDefault()
      stepHistory(key === 'y' || event.shiftKey ? 'redo' : 'undo')
    }
  })

  // ---- keyboard: Tab reaches the page, arrows move between blocks, Enter edits the one in focus
  const blocksList = (): HTMLElement[] => Array.from(docEl.querySelectorAll<HTMLElement>('.blk'))
  docEl.addEventListener('focusin', (event) => {
    const t = event.target as HTMLElement
    if (t.classList?.contains('blk')) {
      docEl.querySelectorAll('.blk[tabindex="0"]').forEach((b) => b.setAttribute('tabindex', '-1'))
      t.setAttribute('tabindex', '0')
    }
  })
  docEl.addEventListener('keydown', (event) => {
    const blk = event.target as HTMLElement
    if (!blk.classList?.contains('blk') || event.ctrlKey || event.metaKey || event.altKey) {
      return // keys typed inside an editor or a link are not ours
    }
    const list = blocksList()
    const at = list.indexOf(blk)
    const go = (to: HTMLElement | undefined): void => {
      if (to) {
        event.preventDefault()
        to.focus()
        to.scrollIntoView({ block: 'nearest' })
      }
    }
    if (event.key === 'ArrowDown') {
      go(list[at + 1])
    } else if (event.key === 'ArrowUp') {
      go(list[at - 1])
    } else if (event.key === 'Home') {
      go(list[0])
    } else if (event.key === 'End') {
      go(list[list.length - 1])
    } else if ((event.key === 'Enter' || event.key === 'F2') && canEdit) {
      event.preventDefault()
      startEdit(blk, 0, 0, 'start')
    }
  })

  draw(current)
  doc.onReplace((text) => {
    // The file changed somewhere else (an agent, another editor); your typing is already merged in.
    clearTimeout(redrawTimer)
    if (editing) {
      editing.stop.abort()
      editing.editor.destroy()
      editing = null
    }
    tables.drop()
    current = norm(text)
    history.clear() // steps made before another tool changed the file may no longer fit it
    syncHistoryButtons()
    draw(current)
  })
}
