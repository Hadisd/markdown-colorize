/** A 14px icon, on a grid of 16, drawn as SVG in the text color, so it looks the same with any font. */
export const icon = (body: string): string =>
  `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:block">${body}</svg>`
