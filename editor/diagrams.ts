// Draws ```mermaid blocks, taking colors from the same CSS variables as the rest of the page, so
// diagrams follow Auto, Dark, Light and Dim. Mermaid is by far the largest part of the plugin, so it is
// loaded when a page has its first diagram: loaded with the rest, every file took three times as long to open.

import { el } from './dom'

let library: Promise<typeof import('./vendor/mermaid.js').default> | undefined
const loadMermaid = () => (library ??= import('./vendor/mermaid.js').then((m) => m.default, (error) => {
  library = undefined // the next draw tries again
  throw error
}))

type Rgb = [number, number, number]

let ctx: CanvasRenderingContext2D | null | undefined

/** Any CSS color (hex, hsl, oklch, color-mix) as [r, g, b], by painting one pixel. */
const toRgb = (css: string, fallback: Rgb): Rgb => {
  if (css.trim() === '') {
    return fallback
  }
  if (ctx === undefined) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    ctx = canvas.getContext('2d', { willReadFrequently: true })
  }
  if (!ctx) {
    return fallback
  }
  ctx.clearRect(0, 0, 1, 1)
  ctx.fillStyle = '#000'
  ctx.fillStyle = css
  ctx.fillRect(0, 0, 1, 1)
  const d = ctx.getImageData(0, 0, 1, 1).data
  return [d[0], d[1], d[2]]
}

const hex = ([r, g, b]: Rgb): string => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`
const mix = (a: Rgb, b: Rgb, t: number): string =>
  hex([0, 1, 2].map((i) => Math.round(a[i] * t + b[i] * (1 - t))) as Rgb)

const luminance = ([r, g, b]: Rgb): number => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255

const themeVariables = (): Record<string, unknown> => {
  const style = getComputedStyle(document.documentElement)
  const color = (name: string, fallback: Rgb): Rgb => toRgb(style.getPropertyValue(name), fallback)
  const bg = color('--bg', [22, 24, 35])
  const fg = color('--fg', [180, 188, 194])
  const pink = color('--pink', [246, 138, 155])
  const orange = color('--orange', [251, 164, 111])
  const yellow = color('--yellow', [207, 202, 124])
  const green = color('--green', [200, 238, 152])
  const cyan = color('--cyan', [166, 219, 230])
  const blue = color('--blue', [170, 184, 242])
  const lav = color('--lav', [203, 174, 227])
  const mint = color('--mint', [179, 228, 203])
  const text = hex(fg)
  const tint = (c: Rgb, t = 0.2): string => mix(c, bg, t)
  return {
    darkMode: luminance(bg) < 0.5,
    background: hex(bg),
    fontFamily: getComputedStyle(document.body).fontFamily,
    textColor: text,
    primaryColor: tint(lav, 0.22), primaryTextColor: text, primaryBorderColor: hex(lav),
    secondaryColor: tint(cyan), secondaryTextColor: text, secondaryBorderColor: hex(cyan),
    tertiaryColor: tint(pink), tertiaryTextColor: text, tertiaryBorderColor: hex(pink),
    lineColor: mix(fg, bg, 0.6), nodeBorder: hex(lav), mainBkg: tint(lav, 0.22),
    clusterBkg: mix(fg, bg, 0.06), clusterBorder: mix(fg, bg, 0.25),
    titleColor: text, edgeLabelBackground: hex(bg),
    noteBkgColor: tint(yellow), noteTextColor: text, noteBorderColor: hex(yellow),
    actorBkg: tint(lav, 0.22), actorBorder: hex(lav), actorTextColor: text, actorLineColor: mix(fg, bg, 0.45),
    signalColor: text, signalTextColor: text,
    labelBoxBkgColor: tint(cyan), labelBoxBorderColor: hex(cyan), labelTextColor: text, loopTextColor: text,
    activationBkgColor: tint(lav, 0.35), activationBorderColor: hex(lav), sequenceNumberColor: hex(bg),
    pie1: hex(pink), pie2: hex(orange), pie3: hex(yellow), pie4: hex(green),
    pie5: hex(cyan), pie6: hex(blue), pie7: hex(lav), pie8: hex(mint),
    pieStrokeColor: hex(bg), pieTitleTextColor: text, pieLegendTextColor: text, pieSectionTextColor: hex(bg),
    pieOuterStrokeColor: mix(fg, bg, 0.25)
  }
}

const errorNote = (what: string, error: unknown): HTMLElement =>
  el('div', { class: 'diagram-error' }, `${what}: ${String(error instanceof Error ? error.message : error).split('\n')[0]}`)

/** How far `block` is out of view. Its part tells: what a part out of sight holds is not laid out. */
const distance = (block: Element): number => {
  const { top, bottom } = (block.closest('.part') ?? block).getBoundingClientRect()
  return Math.max(0, top - innerHeight, -bottom)
}
/** Takes the block nearest to the view out of `blocks`. */
const takeNearest = (blocks: HTMLElement[]): HTMLElement => {
  const all = blocks.map(distance)
  return blocks.splice(all.indexOf(Math.min(...all)), 1)[0]
}

const MAX_DRAWN = 200
let run = 0
// Drawn SVG by diagram source. Clicking a block redraws the page around it; without this every
// diagram would go through Mermaid again on each click, which is what made editing feel slow.
const drawn = new Map<string, string>()

/**
 * Draws the diagrams under `root` that are not drawn yet; a newer call cancels an older one that is
 * still going. `restyle` (the colors or fonts changed) throws away every drawing and starts again.
 */
export async function renderDiagrams(root: HTMLElement, restyle = false): Promise<void> {
  if (restyle) {
    drawn.clear()
  }
  const all = Array.from(root.querySelectorAll<HTMLElement>('.diagram[data-src]'))
  if (restyle) {
    // Old drawings stay on screen until redrawn, but are marked stale, so a later call that
    // cancels this one still redraws them.
    all.forEach((b) => b.classList.add('stale'))
  }
  const fresh = (b: HTMLElement): boolean => b.classList.contains('drawn') && !b.classList.contains('stale')
  const mine = ++run
  // Ones drawn before, under these colors, come straight from the cache.
  const blocks: HTMLElement[] = []
  for (const block of all) {
    const src = block.getAttribute('data-src') ?? ''
    const svg = drawn.get(src)
    if (svg !== undefined && !fresh(block)) {
      drawn.delete(src)
      drawn.set(src, svg) // promote in LRU
      block.innerHTML = svg
      block.classList.add('drawn')
      block.classList.remove('failed', 'stale')
    } else if (!fresh(block)) {
      blocks.push(block)
    }
  }
  if (blocks.length === 0) {
    return
  }
  try {
    const mermaid = await loadMermaid()
    if (mine !== run) {
      return
    }
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      themeVariables: themeVariables(),
      flowchart: { htmlLabels: true }
    })
    let n = 0
    while (blocks.length > 0) {
      const block = takeNearest(blocks) // what the reader looks at comes first
      const source = block.getAttribute('data-src') ?? ''
      const id = `mmd-${mine}-${n++}`
      try {
        const { svg } = await mermaid.render(id, source)
        if (mine !== run) {
          return
        }
        drawn.delete(source)
        if (drawn.size >= MAX_DRAWN) {
          drawn.delete(drawn.keys().next().value!) // evict oldest rather than wiping the whole cache
        }
        drawn.set(source, svg)
        block.innerHTML = svg
        block.classList.add('drawn')
        block.classList.remove('failed', 'stale')
      } catch (error) {
        document.getElementById(`d${id}`)?.remove() // Mermaid can leave its error drawing in <body>
        if (mine !== run) {
          return
        }
        const pre = el('pre')
        pre.append(el('code', { class: 'hljs' }, source))
        block.replaceChildren(errorNote('Diagram error', error), pre)
        block.classList.add('failed')
        block.classList.remove('stale')
      }
      await new Promise((goOn) => setTimeout(goOn)) // the page can scroll between two
      if (mine !== run) {
        return
      }
    }
  } catch (error) {
    if (mine !== run) {
      return
    }
    // The library would not load or start: say so above the source, which stays visible.
    for (const block of blocks) {
      if (!block.querySelector('.diagram-error')) {
        block.prepend(errorNote('Diagrams are unavailable', error))
      }
    }
  }
}
