// Fonts are plugin settings (Settings → Plugins → Markdown Colorize); with none set there, text uses the
// font of Orca's own text and code that of its editor. The toolbar buttons write the same settings.

type Mode = 'auto' | 'dark' | 'light'
export type Prefs = {
  outline: boolean
  vivid: boolean
  wide: boolean
  /** All but the block being read is dim. */
  focus: boolean
  mode: Mode
  textFont: string
  codeFont: string
  fontSize: number
  /** Percent of `fontSize`, from the toolbar's slider. */
  textScale: number
  remoteImages: boolean
}

export const MIN_SCALE = 50
export const MAX_SCALE = 200
const DEFAULT_PREFS: Prefs = { outline: false, vivid: true, wide: true, focus: false, mode: 'auto', textFont: '', codeFont: '', fontSize: 15, textScale: 100, remoteImages: true }

export const readPrefs = async (): Promise<Prefs> => {
  try {
    const s = await orca.settings.get()
    const size = Number(s.fontSize)
    const scale = Number(s.textScale)
    return {
      outline: s.showOutline === true,
      vivid: s.colorStyle !== 'dim',
      wide: s.contentWidth !== 'narrow',
      focus: s.focusMode === true,
      mode: s.themeMode === 'dark' || s.themeMode === 'light' ? s.themeMode : 'auto',
      textFont: typeof s.textFont === 'string' ? s.textFont : '',
      codeFont: typeof s.codeFont === 'string' ? s.codeFont : '',
      fontSize: Number.isFinite(size) && size >= 11 && size <= 28 ? size : DEFAULT_PREFS.fontSize,
      textScale: scale >= MIN_SCALE && scale <= MAX_SCALE ? scale : DEFAULT_PREFS.textScale,
      remoteImages: s.remoteImages !== false
    }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

export const fontOf = (typography: unknown): string => {
  const list = (typography as { cssFontFamily?: unknown } | null | undefined)?.cssFontFamily
  return typeof list === 'string' ? list : ''
}

/** The font of Orca's editor, as a CSS list; '' (the system's code font it is then) from an older Orca,
 *  which does not tell. Known before the page is drawn: a font that comes later lays it all out again. */
export const readOrcaFont = async (): Promise<string> => {
  try {
    return orca.host.has('editor.readTypography') ? fontOf(await orca.host.call('editor.readTypography')) : ''
  } catch {
    return ''
  }
}

/** The font of Orca's own text; '' from an Orca that does not tell. Only the first of its list: the others are
 *  what Orca falls back to, and would hide the system's font on a page that cannot have the first. */
export const readOrcaTextFont = (): string =>
  getComputedStyle(document.documentElement).getPropertyValue('--orca-font-sans').split(',')[0]

/** "Inter" or "Inter, Helvetica" becomes a safe font-family list; anything odd is dropped. */
export const fontStack = (input: string, fallback: string): string => {
  const names = input
    .split(',')
    .map((n) => n.replace(/["'`;{}()<>\\/@:]/g, '').trim())
    .filter((n) => n.length > 0 && n.length <= 64)
    .slice(0, 6)
  return names.length ? `${names.map((n) => `"${n}"`).join(', ')}, ${fallback}` : fallback
}
