// The bar above selected text: bold, italic, strikethrough, highlight, code and link. It works on the
// drawn page, in a block being edited and in a table cell; what the selection is comes from `target`.
import { formatRange, formatsAt, type Format, type FormatEdit } from './format'
import { icon } from './icon'

export type SelectionTarget = {
  /** Markdown, and the selected part of it. */
  text: string
  from: number
  to: number
  apply: (edit: FormatEdit, kind: Format) => void
}

const BUTTONS: { kind: Format; label: string; html: string }[] = [
  { kind: 'bold', label: 'Bold (Ctrl/Cmd+B)', html: '<b>B</b>' },
  { kind: 'italic', label: 'Italic (Ctrl/Cmd+I)', html: '<i>I</i>' },
  { kind: 'strike', label: 'Strikethrough', html: '<s>S</s>' },
  { kind: 'mark', label: 'Highlight', html: icon('<path d="M9.5 2.5l4 4-6 6h-4v-4zM2.5 14.5h11M7.5 4.5l4 4"/>') },
  { kind: 'code', label: 'Code', html: icon('<path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5"/>') },
  { kind: 'link', label: 'Link', html: icon('<path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.3-2.3a2.6 2.6 0 0 0-3.7-3.7l-.9.9M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.2 9.1a2.6 2.6 0 0 0 3.7 3.7l.9-.9"/>') }
]

export function mountSelectionBar(o: { scroll: HTMLElement; target: () => SelectionTarget | null }): void {
  const { scroll } = o
  const bar = document.createElement('div')
  bar.id = 'format-bar'
  bar.setAttribute('role', 'toolbar')
  bar.setAttribute('aria-label', 'Format the selected text')
  bar.hidden = true
  const buttons = BUTTONS.map(({ kind, label, html }) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.tabIndex = -1
    b.title = label
    b.setAttribute('aria-label', label)
    b.innerHTML = html
    b.addEventListener('click', () => run(kind))
    bar.append(b)
    return b
  })
  scroll.append(bar)

  let selecting = false // the mouse button is down: wait until the selection is made
  let frame = 0
  const update = (): void => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      const target = selecting ? null : o.target()
      const on = target && formatsAt(target.text, target.from, target.to)
      const box = on ? getSelection()!.getRangeAt(0).getBoundingClientRect() : null
      bar.hidden = !box?.width
      if (!on || !box?.width) return
      BUTTONS.forEach(({ kind }, i) => buttons[i].setAttribute('aria-pressed', String(on.has(kind))))
      const view = scroll.getBoundingClientRect()
      const { offsetWidth: width, offsetHeight: height } = bar
      const left = Math.max(6, Math.min(box.left + box.width / 2 - view.left - width / 2, scroll.clientWidth - width - 6))
      // Above the text; under it when there is no room, and in view beside a selection taller than the page.
      const above = box.top - view.top - height - 7
      const top = above >= 4 ? above : Math.min(box.bottom - view.top + 7, scroll.clientHeight - height - 6)
      bar.style.left = `${left}px`
      bar.style.top = `${top + scroll.scrollTop}px`
    })
  }
  const run = (kind: Format): void => {
    const target = o.target()
    const edit = target && formatRange(target.text, target.from, target.to, kind)
    if (edit) target.apply(edit, kind)
    update()
  }

  bar.addEventListener('mousedown', (event) => event.preventDefault()) // keeps the selection
  document.addEventListener('selectionchange', update)
  window.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || bar.contains(event.target as Node)) return
    selecting = true
    update()
  }, true)
  for (const name of ['pointerup', 'pointercancel']) {
    window.addEventListener(name, () => setTimeout(() => {
      selecting = false
      update()
    }), true)
  }
  document.addEventListener('keydown', (event) => {
    // The block editor has its own keys for these.
    if (bar.hidden || (event.target as HTMLElement).closest?.('.cm-editor, input')) return
    const kind = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey
      ? ({ b: 'bold', i: 'italic' } as const)[event.key.toLowerCase()] : undefined
    if (!kind) return
    event.preventDefault()
    run(kind)
  })
}
