export type LiveOptions = {
  doc: string
  codeLang?: string
  codeIndent?: string
  highlight: (code: string, lang: string) => string
  onChange: (text: string) => void
  onOpenLink: (url: string) => void
  onExit?: () => void
  onHistory?: (kind: 'undo' | 'redo') => void
  onBoundary?: (direction: 'up' | 'down', column: number) => void
}
export type LiveEditor = {
  getText(): string
  focus(): void
  setCursor(pos: number): void
  cursorLine(): number | null
  selection(): { from: number; to: number } | null
  replace(edit: import('../format').FormatEdit): void
  destroy(): void
}
export function createLive(parent: HTMLElement, options: LiveOptions): LiveEditor
