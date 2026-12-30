// What was moved on the page slides to its new place.

const SLIDE_MS = 200

/** Starts `el` `by` pixels below its place and lets it slide there. */
export function slideFrom(el: HTMLElement, by: number): void {
  if (Math.abs(by) < 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  el.animate([{ translate: `0 ${by}px` }, { translate: '0 0' }], { duration: SLIDE_MS, easing: 'cubic-bezier(.2, .8, .2, 1)' })
}
