// The outline panel: a "Sections" header, then each heading with its level (H2) as a small tag. An
// entry with entries under it has a › chevron on its left that collapses them, in the outline only;
// the page is folded with the chevrons beside its headings (fold.ts).
import { foldLayout } from './fold'
import { icon } from './icon'

type OutlineHeading = { depth: number; text: string; id: string }
type Store = { get(key: string): Promise<unknown>; set(key: string, value: { ids: string[] }): Promise<unknown> }

const CHEVRON = icon('<path d="M6 3.5 10.5 8 6 12.5"/>')

export function mountOutlineTree(
  nav: HTMLElement,
  options: {
    /** Where the collapsed entries of this document are kept between visits, once that is known. */
    storage: Promise<{ store: Store; key: string } | null>
  }
): {
  /** Shows these headings, keeping which entries are collapsed. */
  show(toc: OutlineHeading[]): void
  /** Marks the heading you are reading (its id without the page's prefix); inside a collapsed
   *  entry, the entry that holds it is marked instead. */
  mark(id: string): void
} {
  const collapsed = new Set<string>()
  let toc: OutlineHeading[] = []
  let rows: HTMLElement[] = []
  let current = ''
  let saved: { store: Store; key: string } | null = null
  let touched = false // collapsed or opened here before the saved state arrived: that does not override it

  const mark = (id: string): void => {
    current = id
    let at = toc.findIndex((h) => h.id === id)
    while (at > 0 && rows[at].classList.contains('ohidden')) at--
    rows.forEach((row, i) => {
      const a = row.querySelector('a')
      const on = i === at
      if (on && a && !a.classList.contains('current')) {
        a.scrollIntoView({ block: 'nearest' }) // keep the marked heading in view in a long outline
      }
      a?.classList.toggle('current', on)
    })
  }

  const layout = (): void => {
    const { hidden, empty } = foldLayout(toc.map((h) => h.depth), toc.map((h) => collapsed.has(h.id)))
    rows.forEach((row, i) => {
      row.classList.toggle('ohidden', hidden[i])
      const button = row.querySelector<HTMLButtonElement>('button.ofold')
      if (!button) return
      const open = empty[i] || !collapsed.has(toc[i].id)
      button.hidden = empty[i]
      row.classList.toggle('collapsed', !open)
      button.setAttribute('aria-expanded', String(open))
      button.setAttribute('aria-label', `${open ? 'Collapse' : 'Expand'} ${toc[i].text}`)
      button.title = open ? 'Collapse' : 'Expand'
    })
    mark(current)
  }

  const save = (): void => {
    if (!saved) return
    const ids = [...collapsed].filter((id) => toc.some((h) => h.id === id))
    saved.store.set(saved.key, { ids }).catch(() => {
      // Still collapsed in this tab; it just is not kept.
    })
  }

  nav.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button.ofold')
    if (!button) return
    event.preventDefault()
    event.stopPropagation()
    const id = toc[rows.indexOf(button.parentElement as HTMLElement)]?.id
    if (id === undefined) return
    touched = true
    if (!collapsed.delete(id)) collapsed.add(id)
    layout()
    save()
  })

  void options.storage.then(async (where) => {
    if (!where) return
    try {
      const value = (await where.store.get(where.key)) as { ids?: unknown } | null | undefined
      if (!touched && Array.isArray(value?.ids)) {
        for (const id of value.ids) if (typeof id === 'string') collapsed.add(id)
      }
    } catch {
      // Storage unavailable: collapsed entries last as long as the tab.
    }
    saved = where
    layout()
  })

  return {
    show(next) {
      // An edit changes a heading or two: only the rows between the first and last change are made
      // again. A long outline is slow to build and lay out.
      const same = (a: OutlineHeading | undefined, b: OutlineHeading | undefined): boolean =>
        !!a && !!b && a.depth === b.depth && a.id === b.id && a.text === b.text
      const old = toc
      let start = 0
      while (start < next.length && same(old[start], next[start])) start++
      let end = 0
      while (end < Math.min(old.length, next.length) - start && same(old[old.length - 1 - end], next[next.length - 1 - end])) end++
      toc = next
      const made = toc.slice(start, toc.length - end).map((h) => {
        const row = document.createElement('div')
        row.className = `orow d${h.depth}`
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'ofold'
        button.innerHTML = CHEVRON
        const a = document.createElement('a')
        a.href = `#${h.id}`
        a.setAttribute('data-href', `#${h.id}`)
        a.className = `d${h.depth}`
        const tag = document.createElement('span')
        tag.className = 'lvl'
        tag.setAttribute('aria-hidden', 'true')
        tag.textContent = `H${h.depth}`
        a.append(tag, h.text)
        row.append(button, a)
        return row
      })
      if (old.length && toc.length) {
        const after = rows[old.length - end] ?? null
        for (const row of rows.slice(start, old.length - end)) row.remove()
        for (const row of made) nav.insertBefore(row, after)
        rows.splice(start, old.length - end - start, ...made)
        layout()
        return
      }
      rows = made
      const head = document.createElement('div')
      head.className = 'outline-head'
      head.textContent = 'Sections'
      const none = document.createElement('p')
      none.className = 'outline-none'
      none.textContent = 'No headings'
      nav.replaceChildren(head, ...(rows.length ? rows : [none]))
      layout()
    },
    mark
  }
}
