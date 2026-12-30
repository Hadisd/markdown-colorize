// The items of a list being edited: the grip, the + and Alt with the arrows are for the one that has the cursor. It moves
// with the items under it, to any place in the list; pressing Esc first gives them the whole list (moveBlock.ts).
import type { ListItem } from './vendor/render.js'
import type { StartEdit } from './blockEditing'
import { countBefore, spanOf } from './blocks'
import { createDropLine } from './dropLine'
import { isList, isSamePlace, itemAt, itemLineAt, moveItem, newItem, type Found, type Moved, type Place } from './listText'
import { firstLine, type Dragged } from './moveBlock'
import { lists, partWith } from './partialEdit'
import { slideFrom } from './slide'
import type { View } from './view'

/** An item with the cursor: in `raw`, the Markdown of its list, which is at `from` in the file. */
type Here = { from: number; raw: string; found: Found; cursor: Cursor }
/** A place in an item that stays right when the item is indented: its line there, and how far that line's end is. */
type Cursor = { line: number; left: number }
/** An item on the page. */
type Row = { li: HTMLElement; item: ListItem; place: Place; parent: Row | null }
type Box = { row: Row; top: number; bottom: number; left: number }

const topOf = (el: Element): number => el.getBoundingClientRect().top

/** The items of the drawn list `el` and all under them, from top to bottom. Without those drawn in another way. */
function rowsOf(el: Element | null | undefined, list: ListItem[], parent: Row | null = null): Row[] {
  if (el?.children.length !== list.length) return []
  return list.flatMap((item, index) => {
    const li = el.children[index] as HTMLElement
    const row: Row = { li, item, place: { list, index }, parent }
    const nested = lists(li)
    return [row, ...item.lists().flatMap((under, i) => rowsOf(nested[i], under, row))]
  })
}

export function mountItemMoving({ scroll, docEl, canEdit, file, page, draw, cancelRedraw, blockAt }: View, o: {
  startEdit: StartEdit
  /** Closes whatever is being edited. */
  closeOpen: () => void
  /** The Markdown would read differently with the item there. */
  refused: () => void
}) {
  const line = createDropLine(scroll, docEl)

  /** Where the item with the cursor starts in the open text. A new one that is still empty is not in the file: the
   *  one the + was clicked for. */
  const lineInEditor = (): number | undefined => {
    const open = file.editing
    if (!open || !canEdit) return undefined
    const text = open.editor.getText()
    if (open.host === open.el ? !isList(text) : !open.host.matches('li')) return undefined
    return itemLineAt(text, open.template !== '' && file.text === file.before ? 0 : open.editor.cursor())
  }
  const here = (): Here | null => {
    const open = file.editing
    const start = lineInEditor()
    if (!open || start === undefined) return null
    const { from } = open
    const raw = file.text.slice(from, open.to + file.grown()).trimEnd()
    const found = itemAt(raw, open.editFrom + start - from)
    if (!found) return null
    const text = raw.slice(found.item.from, found.item.to)
    const at = Math.max(0, Math.min(open.editFrom + open.editor.cursor() - from - found.item.from, text.length))
    const rest = text.slice(at)
    return { from, raw, found, cursor: { line: text.slice(0, at).split('\n').length - 1, left: rest.split('\n')[0].length } }
  }
  const close = (): void => {
    o.closeOpen()
    cancelRedraw() // it would take the item out of your hand; one that is due is made when the item is left
  }
  /** Opens the item at `at` of the list at `from` in the file. */
  const open = (from: number, at: number, cursor: Cursor, initial?: { text: string; cursor?: number }): void => {
    const blk = blockAt(from)
    if (!blk) return
    const raw = file.text.slice(from, spanOf(blk).to)
    const part = partWith(blk, raw, at)
    const lines = raw.slice(at).split('\n').slice(0, cursor.line + 1)
    const offset = Math.max(0, lines.join('\n').length - cursor.left)
    o.startEdit(blk, { at: from + at + offset, part: part && { ...part, from: from + part.from, cursor: offset } }, undefined, initial)
    file.editing?.host.scrollIntoView({ block: 'nearest' })
  }

  /** Writes the list with an item moved, as one undo step. False when the rest of the file would read differently. */
  const write = ({ from, raw }: Here, { text }: Moved): boolean => {
    const next = file.text.slice(0, from) + text + file.text.slice(from + raw.length).replace(/^[ \t]+(?=\n|$)/, '')
    try {
      const rendered = page.renderPage(next)
      if (!rendered.blocks.some((b) => b.from === from && b.to === from + text.trimEnd().length)) return false
      file.change(next)
      draw(rendered)
      return true
    } catch {
      return false
    }
  }
  /** Shows the list with `moved` done, or as it was without it, and opens the item again. All items slide to their
   *  places, the moved one from `by` pixels below where it was; gives how far that is. */
  const land = (h: Here, moved: Moved | null, by: number): number => {
    const { item, items } = h.found
    const rows = rowsOf(blockAt(h.from)?.firstElementChild, items)
    const own = rows.find((row) => row.item === item)?.li
    const isOwn = ({ li }: Row): boolean => own?.contains(li) === true
    const tops = rows.map((row) => topOf(row.li) + (isOwn(row) ? by : 0))
    const isMoved = moved !== null && write(h, moved)
    if (moved && !isMoved) o.refused()
    const at = isMoved ? moved.at : item.from
    const now = rowsOf(blockAt(h.from)?.firstElementChild, isMoved ? moved.items : items)
    open(h.from, at, h.cursor)
    // Where each one now on the page was.
    const nth = now.findIndex((row) => row.item.from === at)
    if (nth < 0 || now.length !== rows.length) return 0
    const others = tops.filter((_, i) => !isOwn(rows[i]))
    const before = [...others.slice(0, nth), ...tops.filter((_, i) => isOwn(rows[i])), ...others.slice(nth)]
    const isNear = (box: DOMRect): boolean => box.bottom > -innerHeight && box.top < 2 * innerHeight
    const moves = new Map(now.map((row, i): [Row, number] => {
      const box = row.li.getBoundingClientRect() // empty for one under the item, which is open as text
      return [row, box.height > 0 && isNear(box) ? before[i] - box.top : 0]
    }))
    // Those under an item go along with it.
    for (const [row, by] of moves) if (by !== 0) slideFrom(row.li, by - (row.parent ? moves.get(row.parent)! : 0))
    return moves.get(now[nth])!
  }

  /** The item the grip and the + are for: where it is, and the middle of its first line on the screen. */
  const beside = (): { el: HTMLElement; middle: number | null } | null => {
    const start = lineInEditor()
    return start === undefined ? null : { el: file.editing!.host, middle: file.editing!.editor.lineMiddle(start) }
  }

  return {
    beside,

    /** Moves the item past the one above or below it in its list, as `onMoveItem` in src/live.ts says; gives how far it
     *  then has to slide. */
    step(direction: 'up' | 'down'): number | boolean | undefined {
      const h = here()
      const editor = file.editing?.editor
      if (!h || !editor) return undefined
      const { list, index, items } = h.found
      const up = direction === 'up'
      if (index === (up ? 0 : list.length - 1)) return list !== items
      const moved = moveItem(h.raw, h.found, { list, index: up ? index - 1 : index + 2 })
      if (!moved) {
        o.refused()
        return true
      }
      if (file.editing!.host === file.editing!.el) { // all of the list is open as text, and stays so
        const lines = moved.text.slice(moved.at).split('\n').slice(0, h.cursor.line + 1)
        const cursor = moved.at + lines.join('\n').length - h.cursor.left
        editor.replace({ from: 0, to: editor.getText().length, insert: moved.text, selFrom: cursor, selTo: cursor })
        return true
      }
      close()
      return land(h, moved, 0)
    },

    /** Opens an empty item under this one, or above it. False when no item has the cursor. */
    add(above: boolean): boolean {
      const h = here()
      if (!h) return false
      close()
      const { from, to } = h.found.item
      const text = h.raw.slice(from, to)
      const { head, gap } = newItem(h.raw, h.found, above)
      open(h.from, from, h.cursor, above ? { text: head + gap + text, cursor: head.length } : { text: text + gap + head })
      return true
    },

    /** Takes the item off the page to be dragged. Null when there is none, or the list has only this one. */
    lift(): Dragged | null {
      const h = here()
      if (!h || h.found.items.length === 1 && h.found.list === h.found.items) return null
      const middle = beside()?.middle
      close()
      const rows = rowsOf(blockAt(h.from)?.firstElementChild, h.found.items)
      const own = rows.find((row) => row.item === h.found.item)
      if (!own) return null

      // Nothing moves on the page while it is dragged over it: each item is measured once, without those under it.
      const offset = scroll.scrollTop
      const boxes = rows.map((row, i): Box => {
        const box = row.li.getBoundingClientRect()
        const next = rows[i + 1]
        return { row, top: box.top + offset, bottom: (next && row.li.contains(next.li) ? topOf(next.li) : box.bottom) + offset, left: box.left }
      })
      const rest = boxes.filter(({ row }) => !own.li.contains(row.li))
      const home = { place: own.place, left: boxes[rows.indexOf(own)].left }
      /** The places between `rest[nth - 1]` and `rest[nth]`: above that one, and at the end of each list that ends there. */
      const placesAt = (nth: number): { place: Place; left: number }[] => {
        const next = rest[nth]
        const places = next ? [{ place: next.row.place, left: next.left }] : []
        if (nth === rows.indexOf(own)) places.unshift(home)
        for (let row: Row | null = rest[nth - 1]?.row ?? null; row && !(next && row.li.contains(next.row.li)); row = row.parent) {
          places.push({ place: { list: row.place.list, index: row.place.list.length }, left: boxes[rows.indexOf(row)].left })
        }
        return places
      }
      let target = own.place
      return {
        moved: [own.li],
        offset: middle ? middle - firstLine(own.li) : 0,
        aim(x, y) {
          const nth = countBefore(rest, (box) => (box.top + box.bottom) / 2 > y + scroll.scrollTop)
          // Several lists can end at one height: moving to the side chooses between them.
          const far = ({ left }: { left: number }): number => Math.abs(left - home.left - x)
          const place = placesAt(nth).reduce((best, each) => (far(each) < far(best) ? each : best))
          target = place.place
          if (isSamePlace(own.place, target)) {
            line.hide()
            return
          }
          const [above, below] = [rest[nth - 1], rest[nth]]
          const y0 = !above ? below.top - 2 : !below || nth === rows.indexOf(own) ? above.bottom + 2 : (above.bottom + below.top) / 2
          line.showAt(y0 - scroll.scrollTop, place.left)
        },
        end(drop, by) {
          line.hide()
          const isGoing = drop && !isSamePlace(own.place, target)
          const moved = isGoing ? moveItem(h.raw, h.found, target) : null
          if (isGoing && !moved) o.refused()
          return land(h, moved, by)
        }
      }
    }
  }
}
