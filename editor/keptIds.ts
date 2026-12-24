// A set of heading ids kept per document between visits: the folded sections (fold.ts) and the
// collapsed outline entries (outlineTree.ts).

type Store = { get(key: string): Promise<unknown>; set(key: string, value: { ids: string[] }): Promise<unknown> }
/** Where they are kept, once the document is known; null when nowhere. */
export type KeptAt = Promise<{ store: Store; key: string } | null>

export function keepIds(o: {
  storage: KeptAt
  /** The ids of the headings there are now: a renamed heading's old id is dropped. */
  shown: () => Iterable<string | undefined>
  /** Shows the set on the page. */
  apply: () => void
}): {
  ids: Set<string>
  /** The reader changed `ids`: shows and keeps them. */
  changed(): void
} {
  const ids = new Set<string>()
  let saved: { store: Store; key: string } | null = null
  let touched = false // changed here before the kept ids arrived: those do not override it

  const save = (): void => {
    if (!saved) return
    const shown = new Set(o.shown())
    saved.store.set(saved.key, { ids: [...ids].filter((id) => shown.has(id)) }).catch(() => {
      // It still applies in this tab; it just is not kept.
    })
  }

  void o.storage.then(async (where) => {
    if (!where) return
    try {
      const value = (await where.store.get(where.key)) as { ids?: unknown } | null | undefined
      if (!touched && Array.isArray(value?.ids)) {
        for (const id of value.ids) if (typeof id === 'string') ids.add(id)
      }
    } catch {
      // Storage unavailable: they last as long as the tab.
    }
    saved = where
    if (ids.size > 0) o.apply()
    if (touched) save() // changed before there was a place to keep it
  })

  return {
    ids,
    changed() {
      touched = true
      o.apply()
      save()
    }
  }
}
