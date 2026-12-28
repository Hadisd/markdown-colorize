// Real-layout regression tests. Run `npm run test:browser`, then open the printed URL.
import { setSpan } from '../editor/blocks'
import { positionKey, trackReadingPosition, type ReadingPosition } from '../editor/readingPosition'

const pause = (ms = 80) => new Promise((resolve) => setTimeout(resolve, ms))
const assert = (ok: boolean, message: string) => { if (!ok) throw new Error(message) }
const until = async (condition: () => boolean, message: string) => {
  const deadline = Date.now() + 5000
  while (!condition() && Date.now() < deadline) await pause(50)
  assert(condition(), message)
}
const values = new Map<string, ReadingPosition>()
const store = {
  get: async (key: string) => values.get(key),
  set: async (key: string, value: ReadingPosition) => { values.set(key, value) }
}
function mount(file: string, options: { delay?: number; broken?: boolean; short?: boolean } = {}) {
  const scroll = document.createElement('div')
  scroll.style.cssText = 'height:300px;width:600px;overflow:auto;overflow-anchor:none'
  const content = document.createElement('article')
  const part = document.createElement('div')
  part.className = 'part'
  content.append(part)
  scroll.append(content)
  for (let i = 0; i < 60; i++) {
    const block = document.createElement('div')
    block.className = 'blk'
    setSpan(block, i * 100, i * 100 + 98)
    block.style.height = options.short ? '10px' : '80px'
    block.textContent = `Paragraph ${i}`
    part.append(block)
  }
  document.body.append(scroll)
  // Distinct files intentionally have identical content: path identity must isolate them.
  const tracker = trackReadingPosition({ scroll, content, text: () => '# shared fixture', store: options.broken ? {
    get: async () => { throw new Error('unavailable') }, set: async () => { throw new Error('unavailable') }
  } : store, locate: async () => {
    await pause(options.delay ?? 0)
    return { files: [`/docs/${file}.md`], root: '/docs' }
  } })
  const move = async (top: number) => {
    scroll.dispatchEvent(new Event('wheel', { bubbles: true }))
    scroll.scrollTop = top
    await pause()
  }
  const offset = (index: number) => part.children[index].getBoundingClientRect().top - scroll.getBoundingClientRect().top
  return { scroll, content: part, move, offset, close() { tracker.dispose(); scroll.remove() } }
}

async function run() {
  const a = mount('a')
  await pause()
  await a.move(1637)
  const offset = a.offset(20)
  a.close()
  await pause()
  const b = mount('b')
  await pause()
  assert(b.scroll.scrollTop === 0, 'a different document must start at the top')
  await b.move(720)
  b.close()
  await pause()
  const again = mount('a')
  await pause()
  assert(Math.abs(again.scroll.scrollTop - 1637) < 1, 'remount must restore document A')
  // The worker replaces a placeholder with a decoded image after the initial restoration.
  const image = new Image()
  image.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="500" height="430"/>')
  await image.decode()
  again.content.children[0].prepend(image)
  ;(again.content.children[0] as HTMLElement).style.height = 'auto'
  await until(() => Math.abs(again.offset(20) - offset) < 1, 'late image must preserve the paragraph viewport offset')
  // Repeated shifts, not just the first image, are compensated.
  ;(again.content.children[1] as HTMLElement).style.height = '600px'
  await until(() => Math.abs(again.offset(20) - offset) < 1, 'second late layout shift must preserve the anchor')
  await again.move(500)
  ;(again.content.children[2] as HTMLElement).style.height = '300px'
  await pause()
  assert(again.scroll.scrollTop === 500, 'user input must cancel automatic restoration')
  again.close()
  await pause()
  const bAgain = mount('b')
  await pause()
  assert(bAgain.scroll.scrollTop === 720, 'document B must retain its own position')
  bAgain.close()

  const rapid = mount('rapid')
  await pause()
  rapid.scroll.dispatchEvent(new Event('wheel', { bubbles: true }))
  rapid.scroll.scrollTop = 1150
  rapid.close() // no opportunity for a scroll event or a debounce timeout
  await pause()
  const rapidAgain = mount('rapid')
  await pause()
  assert(rapidAgain.scroll.scrollTop === 1150, 'immediate teardown must flush the final position')
  rapidAgain.close()

  const slow = mount('a', { delay: 200 })
  await slow.move(300)
  await pause(250)
  assert(slow.scroll.scrollTop === 300, 'late storage lookup must not override user navigation')
  slow.close()
  await pause()

  values.set(positionKey('bottom', ['/docs/bottom.md'], '/docs'), { top: 4000, from: 5000, offset: 0 })
  const short = mount('bottom', { short: true })
  await pause()
  assert(Math.abs(short.scroll.scrollTop - (short.scroll.scrollHeight - short.scroll.clientHeight)) < 1, 'initial short layout clamps the restoration')
  for (const child of short.content.children) (child as HTMLElement).style.height = '80px'
  await until(() => Math.abs(short.offset(50)) < 1, 'restoration must survive initial clamping')
  short.close()
  const broken = mount('broken', { broken: true })
  await pause()
  await broken.move(300)
  assert(broken.scroll.scrollTop === 300, 'storage failure must not prevent reading')
  broken.close()
  document.body.textContent = 'PASS: remount, independent documents, late decoded image, repeated layout shifts, user cancellation, slow lookup, clamping, storage failure'
  document.documentElement.dataset.result = 'passed'
}
void run().catch((error) => {
  document.body.textContent = `FAIL: ${error.message}`
  document.documentElement.dataset.result = 'failed'
  console.error(error)
})
