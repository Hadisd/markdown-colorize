// Links and the Copy buttons on the page.
import type { Location } from './locate'

/** How long a copy button says how it went. */
const COPIED_MS = 1200

export function mountLinks(o: {
  request: (name: string, input: Record<string, unknown>) => Promise<unknown>
  goTo: (id: string) => void
  /** Shows a short message. */
  say: (message: string) => void
  /** Which file the document is, for links to files beside it. */
  located: () => Promise<Location>
}): {
  follow(url: string): void
} {
  /** Opens a link: a place on this page, a web or mail address, or another file, in an Orca tab. */
  const follow = (url: string): void => {
    if (url.startsWith('#')) {
      o.goTo(url.slice(1))
    } else if (/^(https?:|mailto:)/i.test(url)) {
      void orca.shell?.openExternal(url) // needs the click that got us here
    } else if (url && !/^[a-z][a-z0-9+.-]+:/i.test(url)) {
      const name = url.split(/[?#]/)[0]
      void o.located()
        .then((where) => o.request('colorize.open', { href: url, ...where }))
        .then((answer) => {
          const status = (answer as { status?: unknown } | null)?.status
          if (status === 'same') o.goTo(url.split('#')[1] ?? '')
          else if (status === 'missing') o.say(`Not found: ${name}`)
          else if (status !== 'opened') o.say(`Orca could not open ${name}`)
        })
        .catch(() => o.say(`Orca could not open ${name}`))
    }
  }
  const copyTimers = new WeakMap<HTMLButtonElement, ReturnType<typeof setTimeout>>()
  const flashCopy = (button: HTMLButtonElement, label: string): void => {
    clearTimeout(copyTimers.get(button))
    button.textContent = label
    copyTimers.set(
      button,
      setTimeout(() => {
        button.textContent = 'Copy'
      }, COPIED_MS)
    )
  }
  document.addEventListener('click', (event) => {
    const target = event.target as HTMLElement
    const copy = target.closest<HTMLButtonElement>('.copy')
    if (copy) {
      const block = copy.closest('.codeblock')
      const code = block?.querySelector('[data-src]')?.getAttribute('data-src') ?? block?.querySelector('code')?.textContent ?? ''
      navigator.clipboard
        ?.writeText(code)
        .then(() => flashCopy(copy, 'Copied'))
        .catch(() => flashCopy(copy, 'Blocked'))
      return
    }
    const link = target.closest<HTMLElement>('[data-href]')
    if (!link) {
      return
    }
    event.preventDefault()
    follow(link.getAttribute('data-href') ?? '')
  })
  return { follow }
}
