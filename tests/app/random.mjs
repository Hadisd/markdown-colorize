// Random selections taken out with Delete. The page must then show the old text without the selected part, look
// as a fresh drawing of the file does, and have its old file back after one undo. SEED=n tries other ones.
const FILE = `---
t: 1
---

# Alpha beta

Gamma *delta* with [epsilon zeta](u.md) and \`eta theta\` plus **iota kappa lambda**.

Mu nu
xi omicron.

- pi rho
- sigma **tau**
  - upsilon phi
- chi

## Psi omega

\`\`\`js
const one = two
let three
\`\`\`

| four | five |
| --- | --- |
| six **seven** | eight |

> nine ten
> eleven

1. twelve
2. thirteen

---

- [ ] fourteen
- [x] fifteen

Sixteen ==seventeen== ~~eighteen~~ end.
`
const ROUNDS = 48
const REDRAW_MS = 450 // the whole page is drawn again a little after a block is left
const NOT_TEXT = '.copy, .anchor, .fold, .code-head, .empty'
const LETTERS = `(() => { const doc = document.querySelector('#doc').cloneNode(true); doc.querySelectorAll('${NOT_TEXT}').forEach((el) => el.remove()); return doc.textContent.replace(/\\s+/g, '') })()`
const HTML = `[...document.querySelectorAll('#doc .blk')].map((blk) => blk.innerHTML.replace(/ (?:class|style)=""|<span class="hljs-[a-z_ ]+"><\\/span>/g, '').replace(/\\s+/g, ' ')).join('\\n')`

/** Numbers from 0 to 1 that are the same for the same seed (mulberry32). */
function randomFrom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

/** Selects a random part of the page; gives the letters before, in and after it. */
const selectSome = (start, length) => `(() => {
  const walker = document.createTreeWalker(document.querySelector('#doc'), NodeFilter.SHOW_TEXT, (node) =>
    node.data.trim() && !node.parentElement.closest('${NOT_TEXT}') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT)
  const letters = []
  while (walker.nextNode()) for (let at = 0; at < walker.currentNode.length; at++) letters.push([walker.currentNode, at])
  const from = Math.floor(${start} * letters.length)
  const to = Math.min(letters.length - 1, from + Math.floor(${length} * letters.length))
  letters[from][0].parentElement.closest('.blk').focus()
  getSelection().setBaseAndExtent(...letters[from], letters[to][0], letters[to][1] + 1)
  const text = (part) => part.map(([node, at]) => node.data[at]).join('').replace(/\\s+/g, '')
  return [text(letters.slice(0, from)), text(letters.slice(from, to + 1)), text(letters.slice(to + 1))]
})()`

export default function random(test) {
  const seed = Number(process.env.SEED ?? 1)
  for (let round = 0; round < ROUNDS; round++) {
    const next = randomFrom(seed * 1000 + round)
    test(`random selection ${seed}/${round}`, FILE, async (t) => {
      const [before, selected, after] = await t.evaluate(selectSome(next(), next() ** 3 / 2))
      const say = (what) => { throw new Error(`${what} after taking out ${JSON.stringify(selected.slice(0, 60))}`) }
      await t.press('Delete')
      await t.wait(20)
      const message = await t.evaluate(`document.querySelector('#bar span').textContent`)
      if (message.startsWith('Not changed')) return // the file must be as it was
      if (selected === '') { // spaces only, or nothing
        await t.press('Escape')
        await t.press('z', 'ctrl')
        return
      }
      const file = await t.file()
      await t.press('Escape')
      await t.wait(REDRAW_MS)
      const [letters, html] = [await t.evaluate(LETTERS), await t.evaluate(HTML)]
      if (letters !== before + after) say('the page shows another text')
      if ((await t.file()) !== file) say('leaving the block changed the file')
      await t.press('z', 'ctrl')
      if ((await t.file()) !== FILE) say('undo did not give the file back')
      await t.open(file)
      if ((await t.evaluate(HTML)) !== html) say('a fresh page looks different')
      await t.open(FILE)
    }, FILE)
  }
}
