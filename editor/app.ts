import { ANCHOR_PREFIX, countBlockWords, highlightCode, renderBlocks, type Block } from './vendor/render.js'
import KATEX_CSS from './vendor/katex-css.js'
import type { LiveEditor, LiveOptions } from './vendor/live.js'
import { renderDiagrams } from './diagrams'
import { mountFind } from './find'
import { createImageLoader, showImages } from './images'
import { PageHistory, patchBetween } from './history'
import { CSS } from './styles'
import { taskMarks, toggleTask } from './tasks'
import { mountTableEditing } from './tableEdit'
import { partAtPoint, partAtSource, sourceOffsetAt, type PartHit } from './partialEdit'
import { fitsReplacement } from './blockRanges'
import { icon } from './icon'
import { createBlockPlacer } from './placeBlocks'
import { start } from './sync'
import { documentIdentity, readLocation, trackReadingPosition } from './readingPosition'
import { mountFolding } from './fold'
import { mountOutlineTree } from './outlineTree'
import { fingerprintText, textSize } from './fingerprint'
import { sourceRange } from './format'
import { drawnSelection, selectDrawn, textOffsets } from './drawnText'
import { mountSelectionBar, type SelectionTarget } from './selectionBar'
import { mountBlockMoving, moveRange, standsAlone } from './moveBlock'

// Fonts are plugin settings (Settings → Plugins → Markdown Colorize); with no code font set there,
// code uses the font of Orca's own editor. The toolbar buttons write the same settings.
type Mode = 'auto' | 'dark' | 'light'
type Prefs = {
  outline: boolean
  vivid: boolean
  wide: boolean
  mode: Mode
  textFont: string
  codeFont: string
  fontSize: number
  remoteImages: boolean
}


const DEFAULT_PREFS: Prefs = { outline: false, vivid: true, wide: true, mode: 'auto', textFont: '', codeFont: '', fontSize: 15, remoteImages: true }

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
      fontSize: Number.isFinite(size) && size >= 11 && size <= 28 ? size : DEFAULT_PREFS.fontSize,
      remoteImages: s.remoteImages !== false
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
  const outlineBtn = el('button', { type: 'button', class: 'icon', title: 'Show or hide the outline', 'aria-label': 'Outline' })
  // A heading with two indented ones under it.
  outlineBtn.innerHTML = icon('<path d="M2.5 3.5h.01M5.5 3.5h8M5 8h.01M8 8h5.5M5 12.5h.01M8 12.5h5.5"/>')
  // Narrow: a short column of text between the page's edges. Dim: a half-filled drop, for color strength.
  const widthBtn = el('button', { type: 'button', class: 'icon', title: 'Narrow: limit the text to a comfortable reading width', 'aria-label': 'Narrow' })
  widthBtn.innerHTML = icon('<path d="M2 2.5v11M14 2.5v11M5.5 5h5M5.5 8h5M5.5 11h5"/>')
  const paletteBtn = el('button', { type: 'button', class: 'icon', title: 'Dim: soften the colors', 'aria-label': 'Dim' })
  paletteBtn.innerHTML = icon('<path d="M8 1.9S3.6 6.7 3.6 9.8a4.4 4.4 0 0 0 8.8 0C12.4 6.7 8 1.9 8 1.9z"/><path d="M8 14.2a4.4 4.4 0 0 0 4.4-4.4C12.4 6.7 8 1.9 8 1.9z" fill="currentColor"/>')
  // One button for the theme: it shows a sun in dark mode and a moon in light mode, the theme a
  // click switches to. "Auto" (follow Orca) stays the default in Settings until it is clicked.
  const themeBtn = el('button', { type: 'button', class: 'icon' })
  const THEME_ICONS = {
    dark: '<circle cx="8" cy="8" r="3"/><path d="M8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.06 1.06M11.54 11.54l1.06 1.06M3.4 12.6l1.06-1.06M11.54 4.46l1.06-1.06"/>',
    light: '<path d="M13.5 9.6A5.6 5.6 0 0 1 6.4 2.5a5.6 5.6 0 1 0 7.1 7.1z"/>'
  }
  let themeIcon = ''
  // Fold all (chevrons pointing in) or Unfold all (pointing out), whichever the page can do next.
  const foldAllBtn = el('button', { type: 'button', class: 'icon' })
  foldAllBtn.hidden = true
  const FOLD_ICONS = {
    fold: icon('<path d="M4.5 2.5 8 6l3.5-3.5M4.5 13.5 8 10l3.5 3.5"/>'),
    unfold: icon('<path d="M4.5 6 8 2.5 11.5 6M4.5 10 8 13.5l3.5-3.5"/>')
  }
  let foldAllNext: 'fold' | 'unfold' | '' = ''
  // Outline last, at the right edge, beside the outline it opens.
  bar.append(info, el('span', { class: 'grow' }), themeBtn, widthBtn, paletteBtn, foldAllBtn, outlineBtn)
  const main = el('div', { id: 'main' })
  const scroll = el('div', { id: 'scroll' })
  const docEl = el('article', { id: 'doc' })
  const outline = el('nav', { id: 'outline', 'aria-label': 'Outline' })
  scroll.append(docEl)
  main.append(scroll, outline)
  shell.append(bar, main)
  document.body.append(shell)
  // Folds and collapsed outline entries are kept per document, under the same identity as the
  // reading position, once the file is found (`located` below).
  let identify: (id: Promise<string>) => void = () => {}
  const identity = new Promise<string>((resolve) => (identify = resolve))
  const keptAs = (kind: string) => identity.then((id) => ({ store: orca.storage, key: `${kind}:v1:${id}` }))
  const tree = mountOutlineTree(outline, { storage: keptAs('outline') })
  const folds = mountFolding({
    docEl,
    storage: keptAs('folds'),
    onChange: ({ folded, foldable }) => {
      foldAllBtn.hidden = !foldable && !folded
      const next = folded ? 'unfold' : 'fold'
      if (next === foldAllNext) return
      foldAllNext = next
      foldAllBtn.innerHTML = FOLD_ICONS[next]
      foldAllBtn.title = next === 'fold' ? 'Fold all sections' : 'Unfold all sections'
      foldAllBtn.setAttribute('aria-label', foldAllBtn.title)
    }
  })
  foldAllBtn.addEventListener('click', () => {
    // Keep the place you are reading: the block at the top, or after Fold all the heading it is under.
    const top = scroll.getBoundingClientRect().top
    const list = Array.from(docEl.querySelectorAll<HTMLElement>('.blk:not(.fold-hidden)'))
    const anchor = list.find((b) => b.getBoundingClientRect().bottom > top)
    const offset = anchor ? anchor.getBoundingClientRect().top - top : 0
    folds.setAll(foldAllNext === 'fold')
    let target: Element | null = anchor ?? null
    while (target && (!target.classList.contains('blk') || target.classList.contains('fold-hidden'))) target = target.previousElementSibling
    if (target) {
      const moved = target === anchor ? offset : 0
      scroll.scrollTop += target.getBoundingClientRect().top - top - moved
    }
  })
  const find = mountFind({ bar, before: themeBtn, docEl, reveal: (node) => folds.reveal(node) })
  // Images come from the plugin's worker; the document's text lets it find which file this is.
  const images = createImageLoader({
    request: (name, input) =>
      orca.plugin ? orca.plugin.request(name, input as never) : Promise.reject(new Error('the plugin worker is not available')),
    text: () => doc.value
  })

  // The outline marks the heading you are reading.
  let spyFrame = 0
  // The entry just clicked stays marked until the page scrolls: near the end of a file, or in one
  // that fits the screen, its heading cannot reach the top.
  let picked: { id: string; top: number; onTheWay: boolean } | null = null
  const spy = (): void => {
    cancelAnimationFrame(spyFrame)
    spyFrame = requestAnimationFrame(() => {
      if (outline.hidden) {
        return
      }
      const arrived = picked !== null && Math.abs(scroll.scrollTop - picked.top) < 1
      if (picked && arrived) picked.onTheWay = false
      if (picked && (arrived || picked.onTheWay) && document.getElementById(ANCHOR_PREFIX + picked.id)) {
        tree.mark(picked.id)
        return
      }
      picked = null
      const box = scroll.getBoundingClientRect()
      const line = box.top + 24
      // At the very end the last headings can never reach the top, so any one in view counts.
      const atEnd = scroll.scrollTop > 0 && scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2
      // The headings the outline lists, which have a # anchor; an <h2 id="..."> written in HTML has none.
      const headings = Array.from(docEl.querySelectorAll<HTMLElement>(':is(h1, h2, h3, h4, h5, h6) > a.anchor'), (a) => a.parentElement as HTMLElement)
        .filter((h) => !h.closest('.fold-hidden')) // a folded section's headings have no place on screen
      let id = headings[0]?.id ?? '' // above the first heading, the first one is marked
      for (const h of headings) {
        const top = h.getBoundingClientRect().top
        if (top > line && !(atEnd && top < box.bottom)) {
          break
        }
        id = h.id
      }
      tree.mark(id.slice(ANCHOR_PREFIX.length))
    })
  }
  scroll.addEventListener('scroll', spy, { passive: true })
  scroll.addEventListener('scrollend', () => {
    if (picked) picked.onTheWay = false // stopped short, by the wheel or a key
    spy()
  })
  let lastLook = ''
  let orcaFont = '' // the font of Orca's editor, as a CSS list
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
    if (themeIcon !== shown) {
      themeIcon = shown
      const next = shown === 'dark' ? 'light' : 'dark'
      themeBtn.innerHTML = icon(THEME_ICONS[shown])
      themeBtn.title = `Switch to the ${next} theme`
      themeBtn.setAttribute('aria-label', `Switch to the ${next} theme`)
    }
    root.style.setProperty('--md-size', `${prefs.fontSize}px`)
    root.style.setProperty(
      '--md-text-font',
      fontStack(prefs.textFont, 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif')
    )
    root.style.setProperty(
      '--md-code-font',
      fontStack(prefs.codeFont, orcaFont || 'ui-monospace, "SF Mono", Menlo, Consolas, monospace')
    )
    const computed = getComputedStyle(root)
    const look = [prefs.mode, prefs.vivid, shown, prefs.textFont, prefs.fontSize, computed.backgroundColor, computed.color].join('|')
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
  themeBtn.addEventListener('click', () => {
    prefs.mode = themeIcon === 'dark' ? 'light' : 'dark'
    remember('themeMode', prefs.mode)
    applyPrefs()
  })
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
  const useOrcaFont = (type: { cssFontFamily?: unknown }): void => {
    orcaFont = typeof type?.cssFontFamily === 'string' ? type.cssFontFamily : ''
    applyPrefs()
  }
  void (async () => {
    try {
      orca.on('editor.typography.changed', useOrcaFont)
      useOrcaFont(await orca.host.call('editor.readTypography'))
    } catch {
      // An older Orca does not tell: the system's code font it is.
    }
  })()
  // A change made in Settings reaches every open Colorized tab.
  orca.settings.onDidChange(() => {
    void readPrefs().then((next) => {
      const remoteChanged = next.remoteImages !== prefs.remoteImages
      Object.assign(prefs, next)
      applyPrefs()
      if (remoteChanged) {
        images.resetRemote()
        showImages(docEl, images, true)
      }
    })
  })

  const blockHtml = (b: Block, shift = 0): string =>
    `<div class="blk" tabindex="-1" data-from="${b.from + shift}" data-to="${b.to + shift}">${b.html}</div>`
  const ensureTabStop = (): void => {
    if (!docEl.querySelector('.blk[tabindex="0"]')) {
      docEl.querySelector<HTMLElement>('.blk:not(.fold-hidden)')?.setAttribute('tabindex', '0')
    }
  }
  let shownToc = ''
  const showOutline = (toc: { depth: number; text: string; id: string }[]): void => {
    // Most edits leave the headings as they were: keep the links (a long outline has many).
    const key = toc.map((h) => `${h.depth}\u0001${h.id}\u0001${h.text}`).join('\u0002')
    if (key === shownToc) {
      return
    }
    shownToc = key
    tree.show(toc)
    spy()
  }
  let shownWords = 0
  const showInfo = (words: number): void => {
    if (shownWords === words) return
    shownWords = words
    info.textContent = words === 0 ? '' : `${words.toLocaleString()} words · ${Math.max(1, Math.round(words / 220))} min read`
  }
  let sayTimer: ReturnType<typeof setTimeout> | undefined
  /** A short message in place of the word count. */
  const say = (message: string): void => {
    clearTimeout(sayTimer)
    info.textContent = message
    sayTimer = setTimeout(() => {
      const words = shownWords
      shownWords = -1
      showInfo(words)
    }, 4000)
  }
  const EMPTY = '<div class="blk blk-empty" tabindex="0" data-from="0" data-to="0"><p class="empty">This file is empty. Click to start writing.</p></div>'
  // The file's link reference definitions ([id]: url), for a block drawn again on its own.
  let definitions = ''
  // An edit changed something other blocks show (a heading id, a footnote number, a definition).
  let pageStale = false

  // Blocks already on the page are kept by a redraw when their HTML is the same (see placeBlocks).
  // Code that changes a block's content in place says so first, so it is drawn again instead.
  const drawn = createBlockPlacer(docEl, (b) => blockHtml(b))
  const changedInPlace = drawn.changedInPlace
  const placeBlocks = drawn.place

  /** Shows the whole page; `page` is `text` already rendered, if it is. */
  const draw = (text: string, page?: ReturnType<typeof renderBlocks>): void => {
    pageStale = false
    const keep = scroll.scrollTop
    if (text.trim() === '') {
      docEl.innerHTML = EMPTY
      folds.refresh()
      showOutline([])
      showInfo(0)
      definitions = ''
      showImages(docEl, images)
      return
    }
    let rendered: ReturnType<typeof renderBlocks>
    try {
      rendered = page ?? renderBlocks(text, { mdx: options.mdx })
    } catch {
      // Extremely nested input can overflow the parser; show a note instead of a blank page.
      docEl.replaceChildren(el('p', { class: 'empty' }, 'This file is too complex to draw here. Open the Source view.'))
      showOutline([])
      showInfo(0)
      showImages(docEl, images)
      return
    }
    placeBlocks(rendered.blocks) // raw HTML in it is already cleaned
    folds.refresh() // before the scroll position is put back: folded sections take no room
    definitions = rendered.definitions
    showOutline(rendered.toc)
    showInfo(rendered.words)
    ensureTabStop()
    scroll.scrollTop = keep
    void renderDiagrams(docEl)
    showImages(docEl, images, true) // kept blocks' images are checked again too
    find.refresh()
  }

  // ---- a press while something is being edited. Closing a block or a table cell moves the page, so
  // it waits for the release: closed on the press, the button or link under the pointer would slide
  // away before the release, and the click would be lost.
  let pressedOn: HTMLElement | null = null
  let waiting: (() => void) | null = null
  /** Runs `change` and scrolls so that `node` stays where it is on screen. */
  const holdStill = (node: HTMLElement | null, change: () => void): void => {
    const top = node && docEl.contains(node) ? node.getBoundingClientRect().top : null
    change()
    if (node?.isConnected && top !== null) scroll.scrollTop += node.getBoundingClientRect().top - top
  }
  const whenReleased = (close: () => void): void => {
    if (pressedOn) waiting = close
    else close()
  }
  const release = (): void => {
    const [node, close] = [pressedOn, waiting]
    pressedOn = waiting = null
    if (close) holdStill(node, close)
  }
  main.addEventListener('pointerdown', (event) => {
    if (event.button === 0) pressedOn = event.target as HTMLElement
  }, true)
  // After the mouseup and click handlers, which run in the same task.
  for (const name of ['pointerup', 'pointercancel']) window.addEventListener(name, () => setTimeout(release), true)

  /** Scrolls to the heading or note `id` names. */
  const goTo = (id: string): void => {
    try {
      id = decodeURIComponent(id)
    } catch {
      // a bare % (#100%): the id as written
    }
    release() // the block being edited closes first: that can move the heading
    // As on GitHub, #Install also finds #install.
    const target = document.getElementById(ANCHOR_PREFIX + id) ?? document.getElementById(ANCHOR_PREFIX + id.toLowerCase())
    if (!target) return
    folds.reveal(target)
    // Jump there to learn how far it can scroll, then go back and glide.
    const from = scroll.scrollTop
    target.scrollIntoView({ block: 'start' })
    const top = scroll.scrollTop
    scroll.scrollTop = from
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    scroll.scrollTo({ top, behavior: still ? 'auto' : 'smooth' })
    picked = { id: target.id.slice(ANCHOR_PREFIX.length), top, onTheWay: top !== from }
    spy()
  }
  /** Opens a link: a place on this page, a web or mail address, or another file, in an Orca tab. */
  const follow = (url: string): void => {
    if (url.startsWith('#')) {
      goTo(url.slice(1))
    } else if (/^(https?:|mailto:)/i.test(url)) {
      void orca.shell?.openExternal(url) // needs the click that got us here
    } else if (url && !/^[a-z][a-z0-9+.-]+:/i.test(url)) {
      const name = url.split(/[?#]/)[0]
      void located
        .then((where) => orca.plugin.request('colorize.open', { href: url, ...where }))
        .then((answer) => {
          const status = (answer as { status?: unknown } | null)?.status
          if (status === 'same') goTo(url.split('#')[1] ?? '')
          else if (status === 'missing') say(`Not found: ${name}`)
          else if (status !== 'opened') say(`Orca could not open ${name}`)
        })
        .catch(() => say(`Orca could not open ${name}`))
    }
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
    follow(link.getAttribute('data-href') ?? '')
  })

  const doc = await start()
  // Which file this is, asked once: the reading position and the folds are kept under it.
  const firstText = doc.value
  const located = Promise.resolve()
    .then(() => orca.plugin.request('colorize.locate', { ...fingerprintText(firstText), ...textSize(firstText) }))
    .then(readLocation, () => readLocation(null))
  identify(located.then(({ files, root }) => documentIdentity(firstText, files, root)))
  const eol = doc.value.includes('\r\n') ? '\r\n' : '\n' // line endings are kept as the file had them
  const norm = (t: string): string => t.replace(/\r\n?/g, '\n')
  let current = norm(doc.value)
  const canEdit = !doc.readOnly
  docEl.classList.toggle('editable', canEdit)

  type Editing = {
    el: HTMLElement
    host: HTMLElement
    editor: LiveEditor
    from: number
    to: number
    editFrom: number
    originalLength: number
    originalHtml: string
    hadNote: boolean
    restore?: () => void
    stop: AbortController
  }
  let editing: Editing | null = null
  const history = new PageHistory()
  let sessionBefore = current
  // Curved arrows.
  const undoBtn = el('button', { type: 'button', class: 'icon', title: 'Undo the last edit (Ctrl/Cmd+Z)', 'aria-label': 'Undo' })
  const redoBtn = el('button', { type: 'button', class: 'icon', title: 'Redo (Ctrl/Cmd+Shift+Z)', 'aria-label': 'Redo' })
  undoBtn.innerHTML = icon('<path d="M5.5 3 2.5 6l3 3M2.5 6H9a4.5 4.5 0 0 1 0 9H6"/>')
  redoBtn.innerHTML = icon('<path d="M10.5 3l3 3-3 3M13.5 6H7a4.5 4.5 0 0 0 0 9h3"/>')
  undoBtn.hidden = redoBtn.hidden = !canEdit
  bar.insertBefore(undoBtn, themeBtn)
  bar.insertBefore(redoBtn, themeBtn)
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

  /** The outline, word count, link definitions and source ranges from the whole file. */
  const refreshMeta = () => {
    try {
      const page = renderBlocks(current, { mdx: options.mdx, metaOnly: true })
      showOutline(page.toc)
      showInfo(page.words)
      const changed = page.definitions !== definitions
      definitions = page.definitions
      return { blocks: page.blocks, toc: page.toc, definitionsChanged: changed }
    } catch {
      return null
    }
  }

  const save = (): void => {
    doc.change(eol === '\n' ? current : current.replace(/\n/g, '\r\n'))
  }

  const escapeText = (t: string): string => t.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'))

  const headingIdsMatch = (toc: { id: string }[]): boolean => {
    const shown = docEl.querySelectorAll(':is(h1, h2, h3, h4, h5, h6) > a.anchor')
    return shown.length === toc.length && toc.every((h, i) => shown[i].parentElement?.id === ANCHOR_PREFIX + h.id)
  }

  const blockAt = (at: number, includeEnd = false): HTMLElement | undefined =>
    Array.from(docEl.querySelectorAll<HTMLElement>('.blk')).find((b) => {
      const to = Number(b.dataset.to)
      return Number(b.dataset.from) <= at && (at < to || (includeEnd && at === to))
    })

  const endEdit = (focusResult = false): void => {
    if (!editing) {
      return
    }
    const { el: box, editor, from, to, editFrom, originalLength, originalHtml, hadNote, restore, stop } = editing
    const wasFolded = folds.isFolded(box) // a folded heading stays folded when its text changes
    const delta = editor.getText().length - originalLength
    const text = current.slice(from, to + delta)
    editing = null
    stop.abort() // the block's focusout listener
    editor.destroy()
    history.record(sessionBefore, current) // one undo step per editing session
    syncHistoryButtons()
    // Blocks after this one moved by however much the text grew or shrank.
    if (delta !== 0) {
      let next = box.nextElementSibling as HTMLElement | null
      while (next) {
        if (next.dataset.from !== undefined) {
          next.dataset.from = String(Number(next.dataset.from) + delta)
          next.dataset.to = String(Number(next.dataset.to) + delta)
        }
        next = next.nextElementSibling as HTMLElement | null
      }
    }
    // Only looked at, not changed (a click through, or arrowing past): nothing else on the page moved.
    const changed = sessionBefore !== current
    // The whole file first: the outline, the word count, and the link definitions this block may use.
    // A definition added, changed or removed is used by other blocks too, so the page is redrawn.
    const page = changed ? refreshMeta() : null
    // Removing a note changes other notes' numbers too.
    let wholePage = (page?.definitionsChanged ?? false) || (changed && hadNote)
    if (!changed && (restore || originalHtml !== '')) {
      box.classList.remove('editing', 'editing-part')
      if (restore) restore()
      else box.innerHTML = originalHtml // as the page drew it, heading ids and all
    } else {
      let pieces: Block[] = []
      try {
        if (text.trim() !== '') pieces = renderBlocks(text, { mdx: options.mdx, definitions }).blocks
      } catch {
        pieces = []
      }
      // A fence or list can now swallow a neighboring block. The old DOM must be replaced
      // before another click uses its bounds.
      if (changed && (!page || !fitsReplacement(page.blocks, from, to + delta, pieces))) {
        clearTimeout(redrawTimer)
        draw(current)
        if (wasFolded) folds.fold(blockAt(editFrom))
        if (focusResult) blockAt(editFrom, true)?.focus()
        return
      }
      // Footnote numbers depend on the whole page, so such blocks trigger a redraw.
      wholePage ||= changed && (pieces.some((b) => /fn-ref|fn-def/.test(b.html)) || /\[\^[^\]\s]+\]/.test(text))
      if (text.trim() === '') box.remove()
      else {
        box.outerHTML = pieces.length
          ? pieces.map((b) => blockHtml(b, from)).join('')
          : `<div class="blk" tabindex="-1" data-from="${from}" data-to="${from + text.length}"><p>${escapeText(text)}</p></div>`
      }
      // Heading ids are numbered across the page ("a", "a-1"). The block was drawn on its own, so
      // redraw only if some id on the page is no longer the one the whole file gives it.
      wholePage ||= changed && page !== null && !headingIdsMatch(page.toc)
    }
    if (!docEl.querySelector('.blk')) {
      docEl.innerHTML = EMPTY
    }
    if (wasFolded) folds.fold(blockAt(editFrom))
    void renderDiagrams(docEl)
    showImages(docEl, images)
    find.refresh()
    ensureTabStop()
    if (focusResult) {
      docEl.querySelector<HTMLElement>(`.blk[data-from="${from}"]`)?.focus() // Esc keeps you in the keyboard flow
    }
    // Redraw the whole page once typing has stopped. The need is remembered, so moving on to another
    // block (which cancels the timer) does not lose it: the next block to close schedules it again.
    pageStale ||= wholePage
    scheduleRedraw()
  }

  /** For a click, where on screen the block's top was and, when known, the middle of the clicked line. */
  type ClickLocation = { at: number; part?: PartHit; top?: number; line?: number }
  const startEdit = (blk: HTMLElement | null, location: 'start' | 'end' | ClickLocation = 'end'): void => {
    if (!canEdit) {
      return
    }
    tables.finish()
    endEdit()
    if (blk && !blk.isConnected) {
      const at = typeof location === 'string' ? Number(blk.dataset[location === 'start' ? 'from' : 'to']) : location.at
      const includeEnd = typeof location === 'string' ? location === 'end' : !location.part
      blk = blockAt(at, includeEnd) ?? null
      if (!blk) return
    }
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
    const blockText = current.slice(from, to)
    const hit = typeof location === 'string' ? undefined : location.part
    const part = blk && hit ? partAtSource(blk, blockText, { ...hit, from: hit.from - from }) : undefined
    const raw = part ? blockText.slice(part.from, part.to) : blockText
    sessionBefore = current
    const untouched = current
    const cursor = part?.cursor ?? (location === 'start' ? 0 : location === 'end' || hit ? raw.length : location.at - from)
    const pre = current.slice(0, from + (part?.from ?? 0)) + prefix
    const post = current.slice(part ? from + part.to : to)
    const words = countBlockWords(pre, post)
    const originalHtml = existing && !part ? box.innerHTML : ''
    const hadNote = box.querySelector('.fn-ref, .fn-def') !== null
    changedInPlace(box)
    box.classList.add('editing')
    const mounted = part?.mount()
    const host = mounted?.host ?? box
    if (mounted) box.classList.add('editing-part')
    else box.replaceChildren()
    const editor = options.editor(host, {
      doc: raw,
      codeLang: part?.codeLang,
      codeIndent: part?.codeIndent,
      highlight: highlightCode,
      onChange: (text) => {
        // A new block left empty adds nothing, not even the blank line that would separate it.
        current = !existing && text.trim() === '' ? untouched : pre + text + post
        save()
        showInfo(words(text))
      },
      onOpenLink: follow,
      onExit: () => endEdit(true),
      onHistory: (kind) => {
        // Nothing was typed in this block: undo what was done on the page before it was opened.
        if (kind === 'undo' ? !history.canUndo : !history.canRedo) return
        endEdit()
        stepHistory(kind)
      },
      onBoundary: !part
        ? (direction) => {
            // Arrow past the first or last line: carry on into the neighboring block.
            const box = editing?.el
            const target = box ? neighbor(box, direction) : null
            if (target) {
              endEdit()
              startEdit(target, direction === 'down' ? 'start' : 'end')
            }
          }
        : hit?.kind === 'code'
          ? leaveCodeLine
          : undefined
    })
    const stop = new AbortController()
    editing = {
      el: box, host, editor, from: from + prefix.length, to: to + prefix.length,
      editFrom: pre.length, originalLength: raw.length, originalHtml, hadNote, restore: mounted?.restore, stop
    }
    host.addEventListener('focusout', (event) => {
      const moved = event.relatedTarget as Node | null
      // Leaving the window is not leaving the block; stay in it until focus really moves.
      if (editing?.host === host && !(moved && host.contains(moved)) && (moved !== null || document.hasFocus())) {
        whenReleased(() => {
          if (editing?.host === host) endEdit()
        })
      }
    }, { signal: stop.signal })
    editor.setCursor(cursor)
    editor.focus()
    if (typeof location !== 'string' && location.top !== undefined) {
      // Opened by a click: the line clicked stays under the pointer, or at least the block stays put.
      const line = location.line === undefined ? null : editor.cursorLine()
      scroll.scrollTop += line === null ? box.getBoundingClientRect().top - location.top : line - location.line!
    }
  }

  /** The block above or below `box` that the arrow keys can move into, if any. */
  const neighbor = (box: HTMLElement, direction: 'up' | 'down'): HTMLElement | null => {
    let target = direction === 'down' ? box.nextElementSibling : box.previousElementSibling
    while (target && (!target.classList.contains('blk') || target.classList.contains('fold-hidden'))) {
      target = direction === 'down' ? target.nextElementSibling : target.previousElementSibling
    }
    return target instanceof HTMLElement && !target.classList.contains('blk-empty') ? target : null
  }

  /** Arrow past a code line being edited: the line above or below in the same code block, at the
   *  same column; past the first or last line, the neighboring block, as when editing a whole block. */
  const leaveCodeLine = (direction: 'up' | 'down', column: number): void => {
    const e = editing
    if (!e) {
      return
    }
    const lineFrom = e.editFrom
    const lineTo = lineFrom + e.editor.getText().length
    const blockFrom = e.from
    endEdit()
    const home = blockAt(blockFrom)
    if (!home) {
      return
    }
    const homeFrom = Number(home.dataset.from)
    const homeText = current.slice(homeFrom, Number(home.dataset.to))
    const codeLine = (at: number): ClickLocation | null => {
      const hit: PartHit = { kind: 'code', from: at, cursor: column }
      return partAtSource(home, homeText, { ...hit, from: at - homeFrom }) ? { at, part: hit } : null
    }
    const at = direction === 'down' ? (current[lineTo] === '\n' ? lineTo + 1 : -1) : lineFrom > 0 ? current.lastIndexOf('\n', lineFrom - 2) + 1 : -1
    const next = at >= 0 && blockAt(at) === home ? codeLine(at) : null
    if (next) {
      startEdit(home, next)
      return
    }
    const target = neighbor(home, direction)
    if (target) {
      startEdit(target, direction === 'down' ? 'start' : 'end')
      return
    }
    const same = codeLine(lineFrom) // nowhere to go: stay on this line
    if (same) {
      startEdit(home, same)
    }
  }

  type Near = { blk: HTMLElement; caretX: number; place?: 'start' | 'end' }
  /** A press beside or between blocks (their margins belong to the page, not to a block) is for the
   *  nearest block: its start from above, its end from below, the line at that height from the side.
   *  Below the last block there is none, and a press there starts a new block at the end of the file. */
  const blockNear = (x: number, y: number): Near | null => {
    const blocks = Array.from(docEl.querySelectorAll<HTMLElement>('.blk:not(.fold-hidden)'))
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

  // Store source positions before focusout can close the editor and move the clicked row.
  const locateClick = (blk: HTMLElement, target: HTMLElement, x: number, y: number, place?: 'start' | 'end'): ClickLocation => {
    const { from, to } = tables.sourceRange(blk)
    const { top } = blk.getBoundingClientRect()
    const snapshot = editing ? sessionBefore : current
    const raw = snapshot.slice(from, to)
    const hit = place === undefined ? partAtPoint(blk, target, raw, x, y) : undefined
    const resize = editing && { from: editing.editFrom, old: editing.originalLength, next: editing.editor.getText().length }
    const rebase = (at: number): number => {
      if (!resize || at < resize.from) return at
      if (at >= resize.from + resize.old) return at + resize.next - resize.old
      return resize.from + Math.min(at - resize.from, resize.next)
    }
    if (hit) {
      const at = rebase(from + hit.from)
      return { at, top, part: { ...hit, from: at, cursor: rebase(from + hit.from + hit.cursor) - at } }
    }
    if (place) return { top, at: rebase(from + (place === 'start' ? 0 : raw.length)) }
    const offset = sourceOffsetAt(blk, raw, x, y)
    const line = offset === undefined ? undefined : document.caretRangeFromPoint?.(x, y)?.getBoundingClientRect()
    return {
      top,
      at: rebase(from + (offset ?? raw.length)),
      line: line?.height ? line.top + line.height / 2 : undefined
    }
  }

  let pressed: { blk: HTMLElement | null; location?: ClickLocation; x: number; y: number } | null = null
  scroll.addEventListener(
    'mousedown',
    (event) => {
      const target = event.target as HTMLElement
      if (event.button !== 0 || !canEdit || editing?.host.contains(target) ||
          target.closest('a, button, [data-href], .copy, .anchor, summary, input, select, textarea, [contenteditable]')) {
        pressed = null
        return
      }
      const blk = target.closest<HTMLElement>('.blk')
      if (!blk && (editing || tables.busy())) {
        pressed = null // a click on empty space only leaves what is being edited
        return
      }
      const near = !blk && (target === scroll || target === docEl) ? blockNear(event.clientX, event.clientY) : null
      const block = blk ?? near?.blk ?? null
      pressed = {
        blk: block,
        location: block ? locateClick(block, target, near?.caretX ?? event.clientX, event.clientY, near?.place) : undefined,
        x: event.clientX,
        y: event.clientY
      }
    },
    true
  )
  scroll.addEventListener('mouseup', (event) => {
    const p = pressed
    pressed = null
    if (!p || !canEdit) {
      return
    }
    const target = event.target as HTMLElement
    let cell = target.closest<HTMLElement>('td, th')
    const nth = cell && p.blk ? Array.from(p.blk.querySelectorAll('td, th')).indexOf(cell) : -1
    release()
    if (p.blk && !p.blk.isConnected && p.location) {
      // Closing the other block drew this one again.
      p.blk = blockAt(p.location.at, true) ?? p.blk
      cell = p.blk.querySelectorAll<HTMLElement>('td, th')[nth] ?? null
    }
    if (Math.abs(event.clientX - p.x) > 4 || Math.abs(event.clientY - p.y) > 4) {
      return // a drag to select text
    }
    if (!window.getSelection()?.isCollapsed) {
      return
    }
    if (!p.blk) {
      // The empty space below the text: start a new block at the end of the file.
      if (target === scroll || target === docEl) {
        startEdit(null)
      }
      return
    }
    if (cell && p.blk.contains(cell) && tables.start(cell)) {
      changedInPlace(p.blk)
      return // a table cell is edited in place
    }
    startEdit(p.blk, p.location)
  })
  docEl.addEventListener('contextmenu', (event) => {
    const cell = (event.target as HTMLElement).closest<HTMLElement>('td, th')
    if (cell && !editing && tables.menu(cell, event.clientX, event.clientY)) {
      changedInPlace(cell.closest('.blk'))
      event.preventDefault()
    }
  })

  // ---- tables: a click on a cell edits that cell in place (see tableEdit.ts)
  const tables = mountTableEditing({
    docEl,
    canEdit: () => canEdit && !editing,
    whenReleased,
    text: () => current,
    write: (next) => {
      current = next
      save()
    },
    record: (before, after) => {
      history.record(before, after)
      syncHistoryButtons()
      if (before !== after) {
        const patch = patchBetween(before, after)
        if (patch.removed.includes('[^') || patch.inserted.includes('[^')) {
          pageStale = true
        }
      }
    },
    render: (markdown) => {
      if (/\[\^[^\]\s]+\]/.test(markdown)) {
        pageStale = true
      }
      return renderBlocks(markdown, { mdx: options.mdx, definitions }).blocks.map((b) => b.html).join('')
    },
    rendered: () => {
      if (refreshMeta()?.definitionsChanged) {
        pageStale = true
      }
      scheduleRedraw() // waits while a cell is being typed in; runs once the table is left
      showImages(docEl, images)
      find.refresh()
    },
    editMarkdown: (blk) => startEdit(blk, 'start'),
    undoPage: () => stepHistory('undo')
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
    const boxIndex = Array.from(blk.querySelectorAll('button.task')).indexOf(box)
    const oldFrom = tables.sourceRange(blk).from
    const delta = editing ? editing.editor.getText().length - editing.originalLength : 0
    const expectedFrom = editing && oldFrom > editing.from ? oldFrom + delta : oldFrom
    holdStill(box, () => {
      tables.finish()
      endEdit() // another block being edited: finish it first, so this block's place in the file is current
    })
    const liveBlk = blk.isConnected ? blk : blockAt(expectedFrom, true)
    const liveBox = blk.isConnected ? box : liveBlk?.querySelectorAll<HTMLButtonElement>('button.task')[boxIndex]
    if (!liveBlk || !liveBox) {
      return
    }
    const from = Number(liveBlk.dataset.from)
    const to = Number(liveBlk.dataset.to)
    const boxes = Array.from(liveBlk.querySelectorAll('button.task'))
    const marks = from >= 0 && to <= current.length ? taskMarks(current.slice(from, to)) : []
    const at = from + (marks[boxes.indexOf(liveBox)] ?? -1)
    const next = marks.length === boxes.length ? toggleTask(current, at) : null
    if (next === null) {
      startEdit(liveBlk, 'start') // the boxes and the Markdown do not line up: edit it by hand
      return
    }
    if ((current[at] !== ' ') !== liveBox.classList.contains('done')) {
      draw(current) // the page is behind the file; show it as it is rather than guess
      return
    }
    history.record(current, next)
    syncHistoryButtons()
    current = next
    save()
    changedInPlace(liveBlk)
    const done = next[at] !== ' '
    liveBox.classList.toggle('done', done)
    liveBox.classList.toggle('todo', !done)
    liveBox.setAttribute('aria-pressed', String(done))
    liveBox.setAttribute('aria-label', done ? 'Done' : 'To do')
  })

  // ---- moving a block by the grip on its left (see moveBlock.ts). One move is one undo step.
  const hasFrontMatter = (): boolean => /^---[ \t]*\n[\s\S]*?\n---[ \t]*(?:\n|$)/.test(current)
  const moving = mountBlockMoving({
    scroll,
    docEl,
    active: () => {
      if (!canEdit) return null
      const blk = editing?.el ?? docEl.querySelector('.cell-editing')?.closest<HTMLElement>('.blk') ??
        (document.activeElement?.matches('#doc > .blk') ? document.activeElement as HTMLElement : null)
      return blk && !blk.classList.contains('blk-empty') && !(blk.dataset.from === '0' && hasFrontMatter()) ? blk : null
    },
    topIsFixed: hasFrontMatter,
    begin: (blk) => {
      const range = editing?.el === blk
        ? { from: editing.from, to: editing.to + editing.editor.getText().length - editing.originalLength }
        : tables.sourceRange(blk)
      tables.finish()
      endEdit()
      clearTimeout(redrawTimer) // a redraw now would take the block out of your hand
      if (pageStale) draw(current)
      return range
    },
    drop: (range, at) => {
      const moved = moveRange(current, range.from, range.to, Math.min(at, current.length))
      if (!moved) return null
      let page: ReturnType<typeof renderBlocks>
      try {
        page = renderBlocks(moved.text, { mdx: options.mdx })
      } catch {
        return null
      }
      if (!standsAlone(moved.text, page.blocks, moved)) {
        say('Not moved: the Markdown would read differently there')
        return null
      }
      history.record(current, moved.text)
      syncHistoryButtons()
      current = moved.text
      save()
      draw(current, page)
      const blk = blockAt(moved.from)
      folds.reveal(blk) // dropped at the end of a folded section
      blk?.focus({ preventScroll: true })
      return blk ?? null
    }
  })

  // ---- the format bar above selected text (see selectionBar.ts)
  const formatTarget = (): SelectionTarget | null => {
    const selection = getSelection()
    if (!canEdit || !selection || selection.isCollapsed || selection.rangeCount === 0) return null
    const range = selection.getRangeAt(0)
    if (editing) {
      const { editor, host } = editing
      const selected = host.contains(range.commonAncestorContainer) ? editor.selection() : null
      const text = editor.getText()
      // Nothing is formatted in code, formulas, HTML and front matter.
      if (!selected || /^\s*(?:```|~~~|\$\$|<|---[ \t]*\n)/.test(text)) return null
      return { text, ...selected, apply: (edit) => editor.replace(edit) }
    }
    const cell = docEl.querySelector<HTMLElement>('.cell-editing')
    if (cell) {
      const at = cell.contains(range.commonAncestorContainer) ? textOffsets(cell, range) : null
      return at && {
        text: at.text,
        from: at.from,
        to: at.to,
        apply: (edit) => {
          selectDrawn(cell, edit.from, edit.to)
          document.execCommand('insertText', false, edit.insert) // typed, so the browser's undo knows it
          selectDrawn(cell, edit.selFrom, edit.selTo)
        }
      }
    }
    const drawnAt = drawnSelection(range)
    if (!drawnAt) return null
    const { blk, text: shown } = drawnAt
    const from = Number(blk.dataset.from)
    const text = current.slice(from, Number(blk.dataset.to))
    const at = /^\s*</.test(text) ? null : sourceRange(text, shown.slice(0, drawnAt.from), shown.slice(drawnAt.from, drawnAt.to))
    return at && {
      text,
      ...at,
      apply: (edit, kind) => {
        if (kind === 'link' && edit.selFrom === edit.selTo) {
          // The address is still to be typed: open the block with the cursor there.
          startEdit(blk, 'start')
          editing?.editor.replace(edit)
          return
        }
        const next = current.slice(0, from + edit.from) + edit.insert + current.slice(from + edit.to)
        history.record(current, next)
        syncHistoryButtons()
        current = next
        save()
        draw(current)
        const now = blockAt(from)
        if (now) selectDrawn(now, drawnAt.from, drawnAt.to) // the same words, for another format
      }
    }
  }
  mountSelectionBar({ scroll, target: formatTarget })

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
    folds.reveal(touched)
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
  const blocksList = (): HTMLElement[] => Array.from(docEl.querySelectorAll<HTMLElement>('.blk:not(.fold-hidden)'))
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
      startEdit(blk, 'start')
    } else if (event.key === 'Escape') {
      blk.blur() // the first Esc left the editor; this one leaves the block
    }
  })

  draw(current)
  trackReadingPosition({
    scroll,
    content: docEl,
    text: () => doc.value,
    store: orca.storage,
    locate: () => located
  })
  doc.onReplace((text) => {
    // The file changed somewhere else (an agent, another editor); your typing is already merged in.
    clearTimeout(redrawTimer)
    pressed = null
    moving.cancel()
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
