// How the page looks: theme, width, color strength and fonts, from the toolbar and from Settings.
import { renderDiagrams } from './diagrams'
import { icon } from './icon'
import { resize } from './inView'
import { fontOf, fontStack, readOrcaTextFont, readPrefs, type Prefs } from './prefs'
import type { FocusMode } from './focusMode'
import type { Shell } from './shell'
import { mountTextSize } from './textSize'

const THEME_ICONS = {
  dark: '<circle cx="8" cy="8" r="3"/><path d="M8 1.5V3M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1.06 1.06M11.54 11.54l1.06 1.06M3.4 12.6l1.06-1.06M11.54 4.46l1.06-1.06"/>',
  light: '<path d="M13.5 9.6A5.6 5.6 0 0 1 6.4 2.5a5.6 5.6 0 1 0 7.1 7.1z"/>'
}

/** The width of the text when it is narrow. */
const NARROW = '820px'
/** The size is saved once the slider has stopped for this long. */
const SAVE_SIZE_MS = 300

export function mountAppearance(o: {
  prefs: Prefs
  /** The font of Orca's editor, as a CSS list. */
  orcaFont: string
  shell: Shell
  focusMode: FocusMode
  /** The outline may have been shown or hidden. */
  outlineShown: () => void
  /** Web images were turned on or off in Settings. */
  remoteImagesChanged: () => void
}): void {
  const { prefs, shell: { docEl, outline, outlineBtn, widthBtn, focusBtn, paletteBtn, themeBtn, sizeBtn } } = o
  let themeIcon = '' // the theme shown now
  let lastLook = ''
  let { orcaFont } = o
  let orcaTextFont = readOrcaTextFont()
  const classObserver = new MutationObserver(() => applyPrefs())
  const applyPrefs = (): void => {
    const root = document.documentElement
    root.classList.toggle('vivid', prefs.vivid)
    docEl.style.maxWidth = prefs.wide ? '' : NARROW // not a variable: with one, every block is styled again
    widthBtn.setAttribute('aria-pressed', String(!prefs.wide))
    o.focusMode.set(prefs.focus)
    focusBtn.setAttribute('aria-pressed', String(prefs.focus))
    // Orca stamps `light` or `dark` on <html>; "Auto" copies it, "Dark" and "Light" ignore it.
    const shown = prefs.mode === 'auto' ? (root.classList.contains('light') ? 'light' : 'dark') : prefs.mode
    root.classList.toggle('mode-light', shown === 'light')
    root.classList.toggle('force-dark', prefs.mode === 'dark')
    root.classList.toggle('force-light', prefs.mode === 'light')
    // Discard class mutations made by applyPrefs itself so the observer does not re-run immediately.
    classObserver.takeRecords()
    if (themeIcon !== shown) {
      themeIcon = shown
      const next = shown === 'dark' ? 'light' : 'dark'
      themeBtn.innerHTML = icon(THEME_ICONS[shown])
      themeBtn.title = `Switch to the ${next} theme`
      themeBtn.setAttribute('aria-label', `Switch to the ${next} theme`)
    }
    textSize.update()
    const textFont = fontStack(prefs.textFont, fontStack(orcaTextFont, 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'))
    for (const [el, name, value] of [
      [docEl, '--md-size', `${(prefs.fontSize * prefs.textScale) / 100}px`], // not on the root: the outline would be styled again
      [root, '--md-text-font', textFont],
      [root, '--md-code-font', fontStack(prefs.codeFont, orcaFont || 'ui-monospace, "SF Mono", Menlo, Consolas, monospace')]
    ] as const) {
      if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value)
    }
    if (docEl.getElementsByClassName('diagram').length > 0 || lastLook === '') {
      const computed = getComputedStyle(root)
      const look = [prefs.mode, prefs.vivid, shown, textFont, computed.backgroundColor, computed.color].join('|')
      if (look !== lastLook) {
        lastLook = look
        void renderDiagrams(docEl, true) // diagrams take their colors from the page, so they redraw with it
      }
    }
    outline.hidden = !prefs.outline
    o.outlineShown()
    outlineBtn.setAttribute('aria-pressed', String(prefs.outline))
    paletteBtn.setAttribute('aria-pressed', String(!prefs.vivid))
  }
  const remember = (key: string, value: string | boolean | number): void => {
    orca.settings.set(key, value).catch(() => {
      // The choice still applies for this tab; it just is not saved.
    })
  }
  outlineBtn.addEventListener('click', () => {
    prefs.outline = !prefs.outline
    remember('showOutline', prefs.outline)
    resize(docEl, applyPrefs)
  })
  themeBtn.addEventListener('click', () => {
    prefs.mode = themeIcon === 'dark' ? 'light' : 'dark'
    remember('themeMode', prefs.mode)
    applyPrefs()
  })
  let savingSize: ReturnType<typeof setTimeout> | undefined
  const setScale = (scale: number): void => {
    prefs.textScale = scale
    resize(docEl, applyPrefs)
    clearTimeout(savingSize)
    savingSize = setTimeout(() => {
      savingSize = undefined
      remember('textScale', prefs.textScale)
    }, SAVE_SIZE_MS)
  }
  const textSize = mountTextSize({ button: sizeBtn, scale: () => prefs.textScale, picked: setScale })
  widthBtn.addEventListener('click', () => {
    prefs.wide = !prefs.wide
    remember('contentWidth', prefs.wide ? 'full' : 'narrow')
    resize(docEl, applyPrefs)
  })
  focusBtn.addEventListener('click', () => {
    prefs.focus = !prefs.focus
    remember('focusMode', prefs.focus)
    applyPrefs()
  })
  paletteBtn.addEventListener('click', () => {
    prefs.vivid = !prefs.vivid
    remember('colorStyle', prefs.vivid ? 'vivid' : 'dim')
    applyPrefs()
  })
  applyPrefs()
  // Orca switching its theme (or rewriting <html>'s classes) must not undo "Auto", "Dark" or "Light".
  orca.on('theme', () => {
    applyPrefs()
    // Orca's font comes with its colors. Read after them: the page is styled once.
    const font = readOrcaTextFont()
    if (font === orcaTextFont) return
    orcaTextFont = font
    resize(docEl, applyPrefs)
  })
  classObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  try {
    orca.on('editor.typography.changed', (type) => {
      orcaFont = fontOf(type)
      resize(docEl, applyPrefs)
    })
  } catch {
    // An older Orca does not tell.
  }
  // A change made in Settings reaches every open Colorized tab.
  orca.settings.onDidChange(() => {
    void readPrefs().then((next) => {
      const remoteChanged = next.remoteImages !== prefs.remoteImages
      if (savingSize !== undefined) next.textScale = prefs.textScale // picked, but not saved yet
      Object.assign(prefs, next)
      resize(docEl, applyPrefs)
      if (remoteChanged) {
        o.remoteImagesChanged()
      }
    })
  })
}
