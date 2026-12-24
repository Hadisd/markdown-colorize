# Markdown Colorize

A colorful, editable view for Markdown and MDX files. It adds a **Colorized** view beside **Source** in the editor tab.

![Markdown Colorize preview](images/cover.png)

- **Colored headings, quotes, tables, task lists and callouts** (`> [!NOTE]`, `[!TIP]`, `[!WARNING]` and more, plus Obsidian kinds like `[!info]` or `[!bug]` and a custom title: `> [!tip] My title`).
- **Tables you can edit in place:** click a cell and type. Tab and Shift+Tab move between cells (Tab in the last cell adds a row), the up and down arrows move between rows, and Enter or Esc leaves. Right-click a cell (or press Shift+F10) to add or delete rows and columns, or to edit the table as Markdown. The table keeps its style (lined-up columns stay lined up), and each visit is one undo step.
- **Task lists you can tick:** click a `- [ ]` box to tick or clear it in the file (`Ctrl/Cmd+Z` takes it back); click the text to edit the item.
- **Footnotes** (`[^1]` with `[^1]: note`), `==highlighted==` text and `:emoji:` shortcodes.
- **Front matter** shown as a property list: keys, values and tag chips.
- **Code blocks** highlighted for 25+ languages, with a Copy button.
- **Math** with `$inline$`, `$$display$$` and `math` blocks.
- **Diagrams** from `mermaid` blocks, drawn in the page's colors.
- **Links** open with a click: web addresses in the browser, `#headings` on the page, and other files (`./docs/setup.md`, `/docs/setup.md` from the workspace root) in an Orca tab. While editing, use `Ctrl/Cmd+click`.
- **Images** from files next to the document (`./img/a.png`, `/docs/a.png` from the workspace root) and from the web, plus `<img>` tags with their `width`.
- **Paste or drop an image:** paste a screenshot or copied image, or drop image files on the page, and they are saved beside the document and shown. A paste goes in at the cursor, or under the block you clicked; a drop goes where the line shows. The files go in the folder the document's other images are in, else in an `images`, `img` or `assets` folder beside it, else in a new `images` folder. Nothing is overwritten.
- **Badges** from shields.io and similar: fixed badges are drawn as colored pills, live ones (build status, version) load the real badge.
- **MDX:** `import`, `export` and JSX show as code; the Markdown around them stays Markdown.
- **Click to edit:** click a code line or list item to edit just that part while the rest stays visible. Click a paragraph or heading to edit its Markdown. Focus a block and press Enter to edit the whole block. Click away, on empty space or on another block, or press Esc to see it formatted again; a second Esc leaves the block. `Ctrl/Cmd+B` and `Ctrl/Cmd+I` toggle bold and italic in Markdown.
- **Format bar:** select text, on the page or while editing, and a bar above it makes it bold, italic, struck through, highlighted, code or a link; a format that is on is lit, and clicking it takes it off. `Ctrl/Cmd+B` and `Ctrl/Cmd+I` work on the selection too.
- **Drag to move:** the block you clicked has a grip on its left. Drag it to move the block; a line shows where it will land, and the page scrolls near its edges. A folded heading takes its whole section along, Esc cancels, and a move is one undo step. `Alt+↑` and `Alt+↓` move the block one place without the mouse; while editing they move the line, then the block once the line is at its edge. A move that would change how the Markdown around it reads is refused.
- **Add a block anywhere:** the **+** beside the grip opens a menu (text, heading, list, task list, table, code block, quote or callout) and puts the new block under the one you clicked, or above it with `Alt`+click. From the keyboard, `Shift+Enter` on a focused block opens the same menu. A new block you leave empty adds nothing to the file.
- **Undo and redo** for the whole page (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z` or the toolbar buttons): each editing session is one step. In an open block they take back your typing there first, then earlier changes. If another tool changes the file, the steps it did not touch are kept.
- **Keyboard:** Tab reaches the page, the arrow keys move between blocks, Enter edits the focused block, Esc leaves it, and the arrow keys carry on into the next block while editing. Enter continues a list, and on an empty item ends it. Tab indents a list item, and in a table it moves to the next cell (a new row after the last). Pasting a web address over selected text makes it a link.
- **Find:** `Ctrl/Cmd+F` or the Find button searches the file, highlights every match, and steps through them with Enter and Shift+Enter.
- **Outline** lists the headings under a Sections header, each tagged with its level (H1, H2...) in the color its headings have, and highlights the one you are reading. The › beside an entry collapses the entries under it, in the outline only; collapsed entries are kept per document.
- **Folding:** the chevron left of a heading folds the section under it, down to the next heading of the same or a higher level; with a heading focused, ← folds and → unfolds. The toolbar's Fold all button (chevrons pointing in) folds every heading (a lone title stays open), and turns into Unfold all while anything is folded. Folds are kept per document. Find, the outline and links open a folded section when they lead into it.
- **Reading position** is saved per document and restored when returning to a tab, including when images and diagrams finish loading later.
- **Toolbar:** a sun/moon button that switches between the dark and light theme, Narrow (a text column between the page edges), Dim (a half-filled drop, which mutes every color), Fold all / Unfold all, and the outline button (a list icon) at the right end. Full width and vivid colors are the defaults. Until the theme button is clicked the page follows Orca's theme; set **Light or dark** back to Auto in Settings to follow it again.

## Screenshots

Front matter, callouts, a highlight, tasks and a footnote:

![Front matter as a property list, a TIP and a WARNING callout with a custom title, ticked task boxes and a footnote](images/screenshot-notes.png)

Editing a table in place, with the right-click menu for rows and columns:

![A table cell open for editing, with a menu to add or delete rows and columns or edit the table as Markdown](images/screenshot-table.png)

Math, highlighted code and a Mermaid diagram:

![An inline and a display formula, a Python code block with a Copy button, and a Mermaid flowchart in the page's colors](images/screenshot-science.png)

An MDX file in the light theme, with the outline open:

![An MDX file in the light theme: imports and a JSX component shown as code between Markdown headings and a numbered list, with the outline on the right](images/screenshot-mdx.png)

## Use it

1. Install **Markdown Colorize** from **Settings → Plugins** and approve what it asks for.
2. Open a `.md`, `.markdown` or `.mdx` file.
3. Choose **Colorized** beside **Source**. `.mdx` files open in it by default.

Changes save as you type, and the view follows edits made elsewhere without moving the text you are reading. A block or table cell you are typing in stays open, with its cursor, unless the other edit removes or replaces it. Toolbar choices, fonts and text size are saved in the plugin's settings. Code uses the font of Orca's editor until you name another one there.

## Limits

- An image that can't be found or downloaded shows its alt text. A path starting with `/` is read from the root of the Orca workspace the file is in, which may be a folder above the repository.
- Pasted and dropped images can be up to 16 MB each; Orca limits how fast a page may send data, so what is over about 4 MB takes a few seconds per megabyte. Kinds: PNG, JPEG, GIF, WebP, AVIF, SVG, BMP or ICO. The document must be a saved file in an Orca workspace on this machine. Undo takes the image out of the text; its file stays.
- Links open files inside your Orca workspaces only, which needs the plugin's `workspace:write` access. A link to a heading in another file opens the file at its top: Orca can't be told where to scroll.
- Raw HTML is cleaned to a short list of safe tags. MDX components are shown as code, not run.
- If concurrent changes are too large to merge, both versions are saved between `<<<<<<<` and `>>>>>>>` conflict markers.
- Orca currently gives custom editors text but no file identity. Reading positions use the file path when the worker can uniquely locate it. Otherwise they use the document content and workspace: identical unlocated copies share a position, and changing their text starts a new position. Reading positions require the plugin's `storage:own` access.

## Development checks

Run `npm ci`, `npm test`, and `npm run build`. With Orca installed, also run `orca plugin types .`, `orca plugin test .`, `orca plugin check .`, and `npm run typecheck`, which covers the editor, the sources and the tests.

- `editor/`: the view, which Orca loads as it is. `app.ts` holds the open file and what is being edited; `page.ts` draws it; `blocks.ts` keeps its blocks and their places in the file; each other part (tables, folding, find, moving and adding blocks...) has a file of its own.
- `src/`: what is bundled, because it uses npm packages: `render.ts` (Markdown to HTML), `live.ts` (the block editor), `sync.ts` (merging outside edits) and `worker/` (images, saving pasted ones, and links). Run `npm run build` after a change here.
- `editor/vendor/` and `worker.mjs`: built files. Do not edit them.

`npm run test:browser` serves browser regression pages at the printed local URLs; each reports PASS or FAIL. One exercises the reading position: frame remounts, independent document positions, delayed decoded images, repeated layout changes, user cancellation, slow storage initialization, initial scroll clamping, and unavailable storage. Another covers unbalanced raw HTML, folds made before the file is located, Fold all, a redraw around a block being typed in, moving blocks with the keyboard, Find after a redraw, the keys of menus, the grip after a move, and editing table cells. A third covers what keeps long files fast: blocks kept in parts, laying out the rest of a page after its first screen, long code blocks, and staying in place when another tool changes the file. These need a real browser: Node has no DOM or scroll geometry.

## License

MIT. See [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
