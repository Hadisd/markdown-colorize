export type LiveOptions = {
  doc: string
  codeLang?: string
  codeIndent?: string
  isLoose?: boolean
  highlight: (code: string, lang: string) => string
  onChange: (text: string) => void
  onOpenLink: (url: string) => void
  onExit?: () => void
  onMove?: (direction: 'up' | 'down', cursor: number) => void
  onMoveItem?: (direction: 'up' | 'down') => boolean | undefined
  onHistory?: (kind: 'undo' | 'redo') => void
  onJoin?: (direction: 'up' | 'down') => boolean
  onBoundary?: (direction: 'up' | 'down', column: number) => void
}
export type LiveEditor = {
  getText(): string
  focus(): void
  setCursor(pos: number): void
  cursor(): number
  lineMiddle(at?: number): number | null
  selection(): { from: number; to: number } | null
  replace(edit: import('../format').FormatEdit): void
  /** Puts text at the cursor, in place of what is selected. */
  insert(text: string): void
  /** Takes in changes another tool made to this text: the cursor and the undo steps move with them. */
  absorb(changes: { from: number; to: number; insert: string }[]): void
  destroy(): void
}
export function createLive(parent: HTMLElement, options: LiveOptions): LiveEditor
