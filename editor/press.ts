// A press while something is being edited. Closing a block or a table cell moves the page, so it waits
// for the release: closed on the press, the button or link under the pointer would slide away before the
// release, and the click would be lost.

import { jump } from './inView'

export function trackPress(o: { main: HTMLElement; scroll: HTMLElement; docEl: HTMLElement }): {
  /** Runs `change` and scrolls so that the first of `nodes` still on the page stays where it is on screen. */
  holdStill(nodes: HTMLElement[], change: () => void): void
  /** Runs `close` now, or once the mouse button is released. */
  whenReleased(close: () => void): void
  /** Runs what is waiting for the release. */
  release(): void
} {
  const { main, scroll, docEl } = o
  let pressedOn: HTMLElement | null = null
  let waiting: (() => void) | null = null
  const holdStill = (nodes: HTMLElement[], change: () => void): void => {
    const places = nodes.filter((node) => docEl.contains(node)).map((node) => ({ node, top: node.getBoundingClientRect().top }))
    change()
    const place = places.find(({ node }) => node.isConnected && node.getClientRects().length > 0) // a fold can hide it
    if (place) jump(place.node, () => {
      const by = place.node.getBoundingClientRect().top - place.top
      if (Math.abs(by) > 0.5) scroll.scrollTop += by // setting it stops a glide
    })
  }
  const whenReleased = (close: () => void): void => {
    if (pressedOn) waiting = close
    else close()
  }
  const release = (): void => {
    const [node, close] = [pressedOn, waiting]
    pressedOn = waiting = null
    if (close) holdStill(node ? [node] : [], close)
  }
  main.addEventListener('pointerdown', (event) => {
    if (event.button === 0) pressedOn = event.target as HTMLElement
  }, true)
  // After the mouseup and click handlers, which run in the same task.
  for (const name of ['pointerup', 'pointercancel']) window.addEventListener(name, () => setTimeout(release), true)
  return { holdStill, whenReleased, release }
}
