// The parts of the view: the toolbar with its buttons, the page and the outline beside it.
import { el } from './dom'
import { icon } from './icon'

export type Shell = ReturnType<typeof mountShell>

export function mountShell() {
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
  // A frame around one line of text.
  const focusBtn = el('button', { type: 'button', class: 'icon', title: 'Focus mode: dim all but the block you are reading', 'aria-label': 'Focus mode' })
  focusBtn.innerHTML = icon('<path d="M2.2 5.2v-3h3M10.8 2.2h3v3M13.8 10.8v3h-3M5.2 13.8h-3v-3M5 8h6"/>')
  // One button for the theme: it shows a sun in dark mode and a moon in light mode, the theme a
  // click switches to. "Auto" (follow Orca) stays the default in Settings until it is clicked.
  const themeBtn = el('button', { type: 'button', class: 'icon' })
  const sizeBtn = el('button', { type: 'button', class: 'icon' })
  sizeBtn.innerHTML = icon('<path d="M1 12.5 3.25 7l2.25 5.5M1.8 10.7h2.9M6.8 12.5 10.9 2.5 15 12.5M8.2 9.2h5.4"/>')
  // Fold all (chevrons pointing in) or Unfold all (pointing out), whichever the page can do next.
  const foldAllBtn = el('button', { type: 'button', class: 'icon' })
  foldAllBtn.hidden = true
  // Outline last, at the right edge, beside the outline it opens.
  bar.append(info, el('span', { class: 'grow' }), themeBtn, sizeBtn, widthBtn, focusBtn, paletteBtn, foldAllBtn, outlineBtn)
  const main = el('div', { id: 'main' })
  const scroll = el('div', { id: 'scroll' })
  const docEl = el('article', { id: 'doc' })
  const outline = el('nav', { id: 'outline', 'aria-label': 'Outline' })
  scroll.append(docEl)
  main.append(scroll, outline)
  shell.append(bar, main)
  document.body.append(shell)
  return { bar, info, main, scroll, docEl, outline, outlineBtn, widthBtn, focusBtn, paletteBtn, themeBtn, sizeBtn, foldAllBtn }
}
