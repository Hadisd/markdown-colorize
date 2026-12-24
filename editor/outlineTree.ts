// The outline panel: a "Sections" header, then each heading with its level (H2) as a small tag. An
// entry with entries under it has a › chevron on its left that collapses them, in the outline only;
// the page is folded with the chevrons beside its headings (fold.ts).
import { foldLayout } from './fold'
import { icon } from './icon'
import { keepIds, type KeptAt } from './keptIds'

type OutlineHeading = { depth: number; text: string; id: string }

const CHEVRON = icon('<path d="M6 3.5 10.5 8 6 12.5"/>')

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
  let toc: OutlineHeading[] = []
  let rows: HTMLElement[] = []
  let current = ''
  let marked: HTMLElement | null = null

  const mark = (id: string): void => {
    current = id
    let at = toc.findIndex((h) => h.id === id)
    while (at > 0 && rows[at].classList.contains('ohidden')) at--
    const link = rows[at]?.querySelector('a') ?? null
    if (link === marked) return
    marked?.classList.remove('current')
    marked = link
    link?.scrollIntoView({ block: 'nearest' }) // keep the marked heading in view in a long outline
    link?.classList.add('current')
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

  const kept = keepIds({ storage: options.storage, shown: () => toc.map((h) => h.id), apply: layout })
  const collapsed = kept.ids

  nav.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button.ofold')
    if (!button) return
    event.preventDefault()
    event.stopPropagation()
    const id = toc[rows.indexOf(button.parentElement as HTMLElement)]?.id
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
