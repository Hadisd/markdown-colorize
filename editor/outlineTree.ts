// The outline panel: a "Sections" header, then each heading with its level (H2) as a small tag. An
// entry with entries under it has a › chevron on its left that collapses them, in the outline only;
// the page is folded with the chevrons beside its headings (fold.ts).
import { insertBlock, replaceBlocks, tidyParts } from './blocks'
import { foldLayout } from './fold'
import { icon } from './icon'
import { followScroll, jump, refolded } from './inView'
import { keepIds, type KeptAt } from './keptIds'

type OutlineHeading = { depth: number; text: string; id: string }

/** About how tall an entry is. */
const ROW_PX = 24

export function mountOutlineTree(
  nav: HTMLElement,
  options: {
    /** Where the collapsed entries of this document are kept between visits, once that is known. */
    storage: KeptAt
  }
): {
  /** Shows these headings, keeping which entries are collapsed. */
  show(toc: OutlineHeading[]): void
  /** Marks the heading you are reading (its id without the page's prefix); inside a collapsed
   *  entry, the entry that holds it is marked instead. */
  mark(id: string): void
} {
  type RowState = {
    row: HTMLElement
    /** Made when the entry has entries under it for the first time. */
    button: HTMLButtonElement | null
    link: HTMLAnchorElement
    hidden: boolean | null
    open: boolean | null
  }
  const chevron = document.createElement('button') // copied for each entry
  chevron.type = 'button'
  chevron.className = 'ofold'
  chevron.innerHTML = icon('<path d="M6 3.5 10.5 8 6 12.5"/>')
  const list = document.createElement('div') // of the entries, in parts like the blocks of the page: one out of sight costs nothing
  followScroll(nav, list)
  let toc: OutlineHeading[] = []
  let rows: RowState[] = []
  let indexById = new Map<string, number>()
  const rowId = new WeakMap<Element, string>()
  let current = ''
  let marked: HTMLElement | null = null

  const mark = (id: string): void => {
    current = id
    let at = indexById.get(id) ?? -1
    while (at > 0 && rows[at].hidden) at--
    const link = at >= 0 ? rows[at].link : null
    if (link === marked) return
    marked?.classList.remove('current')
    marked = link
    if (!link) return
    jump(link, () => link.scrollIntoView({ block: 'nearest' })) // keep the marked heading in view in a long outline
    link.classList.add('current')
  }

  const layout = (): void => {
    const { hidden, empty } = foldLayout(toc.map((h) => h.depth), toc.map((h) => collapsed.has(h.id)))
    const parts = new Set<HTMLElement>() // those with other entries to show than before
    for (let i = 0; i < rows.length; i++) {
      const item = rows[i]
      if (hidden[i] !== item.hidden) {
        item.hidden = hidden[i]
        item.row.classList.toggle('fold-hidden', hidden[i])
        parts.add(item.row.parentElement as HTMLElement)
      }
      if (!item.button) {
        if (empty[i]) continue
        item.row.prepend((item.button = chevron.cloneNode(true) as HTMLButtonElement))
      }
      item.button.hidden = empty[i]
      const open = empty[i] || !collapsed.has(toc[i].id)
      if (open !== item.open) {
        item.open = open
        item.row.classList.toggle('collapsed', !open)
        item.button.setAttribute('aria-expanded', String(open))
        item.button.setAttribute('aria-label', `${open ? 'Collapse' : 'Expand'} ${toc[i].text}`)
        item.button.title = open ? 'Collapse' : 'Expand'
      }
    }
    if (parts.size > 0) refolded(list, parts, ROW_PX)
    mark(current)
  }

  const kept = keepIds({ storage: options.storage, shown: () => toc.map((h) => h.id), apply: layout })
  const collapsed = kept.ids

  nav.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button.ofold')
    if (!button) return
    event.preventDefault()
    event.stopPropagation()
    const id = button.parentElement ? rowId.get(button.parentElement) : undefined
    if (id === undefined) return
    if (!collapsed.delete(id)) collapsed.add(id)
    kept.changed()
  })

  return {
    show(next) {
      if (next === toc) return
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
      const made: RowState[] = toc.slice(start, toc.length - end).map((h) => {
        const row = document.createElement('div')
        row.className = `orow d${h.depth}`
        const a = document.createElement('a')
        a.href = `#${h.id}`
        a.setAttribute('data-href', `#${h.id}`)
        a.className = `d${h.depth}`
        const tag = document.createElement('span')
        tag.className = 'lvl'
        tag.setAttribute('aria-hidden', 'true')
        tag.textContent = `H${h.depth}`
        a.append(tag, h.text)
        row.append(a)
        rowId.set(row, h.id)
        return { row, button: null, link: a, hidden: null, open: null }
      })
      indexById = new Map()
      for (let i = 0; i < toc.length; i++) if (!indexById.has(toc[i].id)) indexById.set(toc[i].id, i)
      if (old.length && toc.length) {
        const after = rows[old.length - end]?.row ?? null
        for (let i = start; i < old.length - end; i++) rows[i].row.remove()
        for (const { row } of made) insertBlock(list, row, after)
        tidyParts(list)
        rows.splice(start, old.length - end - start, ...made)
        layout()
        return
      }
      rows = made
      replaceBlocks(list, rows.map((r) => r.row))
      const head = document.createElement('div')
      head.className = 'outline-head'
      head.textContent = 'Sections'
      const none = document.createElement('p')
      none.className = 'outline-none'
      none.textContent = 'No headings'
      nav.replaceChildren(head, list, ...(rows.length ? [] : [none]))
      layout()
    },
    mark
  }
}
