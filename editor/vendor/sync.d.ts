export type Edit = { from: number; to: number; insert: string }
export function mergeText(base: string, outside: string, mine: string): string
/** What turns `before` into `after`, in order. */
export function changesBetween(before: string, after: string): Edit[]
