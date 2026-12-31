export type TocEntry = { depth: number; text: string; id: string }
export type RenderOptions = { mdx?: boolean; definitions?: string; commands?: string[]; metaOnly?: boolean }
export type Block = { from: number; to: number; html: string }
export type BlockRender = { blocks: Block[]; toc: TocEntry[]; words: number; definitions: string; commands: { at: number; tex: string }[] }
export const ANCHOR_PREFIX: string
export function renderBlocks(source: string, options?: RenderOptions): BlockRender
export function countBlockWords(before: string, after: string): (block: string) => number
/** An item of a list: where it is in the Markdown the list was read from, the lists in it, and what else it says. */
export type ListItem = { from: number; to: number; text: () => string; lists: () => ListItem[][] }
export function listItems(source: string): ListItem[]
export function listItemRanges(source: string, parents?: { item: number; list: number }[]): ListItem[]
export function highlightCode(code: string, lang: string): string
