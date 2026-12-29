// The text size slider, opened from the toolbar: 0.5× to 2× of the size in Settings, with 1× in the middle.
import { el } from './dom'
import { MAX_SCALE, MIN_SCALE } from './prefs'

/** Stops on each side of 1×: steps of 0.05 below it, of 0.1 above. */
const STOPS = 10

const scaleAt = (stop: number): number => 100 + stop * (stop < 0 ? 5 : 10)
const stopOf = (scale: number): number => Math.round((scale - 100) / (scale < 100 ? 5 : 10))
/** Where on the track, from 0 to 1. */
const placeOf = (scale: number): number => (stopOf(scale) + STOPS) / (2 * STOPS)
const name = (scale: number): string => `${scale / 100}×`

/** `scale` is in percent. `button` opens and closes the slider; `picked` runs for each stop it is dragged over. */
export function mountTextSize(o: { button: HTMLButtonElement; scale: () => number; picked: (scale: number) => void }): {
  /** The size changed: shows it. */
  update(): void
} {
  const { button } = o
  const slider = el('input', { type: 'range', min: String(-STOPS), max: String(STOPS), step: '1', 'aria-label': 'Text size' })
  const value = el('output', { 'aria-hidden': 'true' })
  const track = el('div', { class: 'track' })
  track.append(slider)
  // The ends and the middle, under the track: a click goes there.
  for (const scale of [MIN_SCALE, 100, MAX_SCALE]) {
    const mark = el('button', { type: 'button', tabindex: '-1', title: `Text size ${name(scale)}` }, name(scale))
    mark.style.setProperty('--at', String(placeOf(scale)))
    mark.addEventListener('click', () => {
      pick(scale)
      slider.focus()
    })
    track.append(mark)
  }
  const box = el('div', { id: 'text-size', role: 'group', 'aria-label': 'Text size' })
  box.append(track, value)
  button.setAttribute('aria-expanded', 'false')

  const update = (): void => {
    const scale = o.scale()
    slider.value = String(stopOf(scale))
    slider.setAttribute('aria-valuetext', name(scale))
    value.textContent = name(scale)
    // The track is filled from 1×, in the middle, to the thumb.
    track.style.setProperty('--from', String(Math.min(0.5, placeOf(scale))))
    track.style.setProperty('--to', String(Math.max(0.5, placeOf(scale))))
    button.title = `Text size: ${name(scale)}`
    button.setAttribute('aria-label', 'Text size')
  }
  const pick = (scale: number): void => {
    if (scale !== o.scale()) o.picked(scale)
    update()
  }
  const close = (): void => {
    if (!box.isConnected) return
    button.setAttribute('aria-expanded', 'false')
    box.remove()
  }
  const open = (): void => {
    update()
    document.body.append(box)
    const at = button.getBoundingClientRect()
    box.style.top = `${at.bottom + 9}px`
    box.style.left = `${Math.max(4, Math.min(at.left + at.width / 2 - box.offsetWidth / 2, innerWidth - box.offsetWidth - 4))}px`
    button.setAttribute('aria-expanded', 'true')
    slider.focus()
  }
  // Drawn once a frame, however often the pointer moves.
  let frame = 0
  slider.addEventListener('input', () => {
    cancelAnimationFrame(frame)
    const scale = scaleAt(Number(slider.value)) // read now: `update` can put the slider back before the frame
    frame = requestAnimationFrame(() => pick(scale))
  })
  button.addEventListener('click', () => (box.isConnected ? close() : open()))
  window.addEventListener('pointerdown', (event) => {
    const target = event.target as Node
    if (!box.contains(target) && !button.contains(target)) close()
  }, true)
  window.addEventListener('blur', close)
  window.addEventListener('resize', close)
  box.addEventListener('focusout', (event) => {
    const to = event.relatedTarget as Node | null
    if (to && !box.contains(to) && !button.contains(to)) close()
  })
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    close()
    button.focus()
  })
  return { update }
}
