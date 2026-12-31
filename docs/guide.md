# Guide

- **Colored headings, quotes, tables, task lists and callouts** (`> [!NOTE]`, `[!TIP]`, `[!WARNING]` and more, plus Obsidian kinds like `[!info]` or `[!bug]` and a custom title: `> [!tip] My title`).
- **Tables you can edit in place:** click a cell and type. Tab and Shift+Tab move between cells (Tab in the last cell adds a row), the up and down arrows move between rows, and Enter or Esc leaves. Right-click a cell (or press Shift+F10) to add or delete rows and columns, or to edit the table as Markdown. The table keeps its style (lined-up columns stay lined up), and each visit is one undo step.
- **Task lists you can tick:** click a `- [ ]` box to tick or clear it in the file; done tasks are struck through, and dimmed with the notes under them (`Ctrl/Cmd+Z` takes it back); click the text to edit the item.
- **Footnotes** (`[^1]` with `[^1]: note`), `==highlighted==` text and `:emoji:` shortcodes.
- **Front matter** shown as a property list: keys, values and tag chips.
- **Code blocks** highlighted for 25+ languages, with a Copy button.
- **Math** with `$inline$`, `$$display$$` and `math` blocks, and with LaTeX's own `\(inline\)` and `\[display\]`. Escaped brackets that hold no formula, such as `\[1\]`, stay text.
- **Science in formulas:** chemistry (`\ce{2H2 + O2 -> 2H2O}`), numbers and units (`\qty{9.81}{\metre\per\second\squared}`, `\SI{3}{m/s}`, `\num{6.02e23}`, `\ang{30;15}`), and the shorthands of the physics package (`\dv{f}{x}`, `\pdv`, `\abs`, `\qty(…)`, `\braket`, `\mqty`).
- **Your own commands:** a `\newcommand`, `\def` or `\DeclareMathOperator` in one formula works in all formulas after it. A formula that only defines commands is shown as written.
- **Numbered equations:** `\label{eq:a}` gives an equation a number, and `\eqref{eq:a}`, in a formula or a sentence, shows that number and leads there.
- **Color codes** such as `#a5e3eb`, `rgb(165, 227, 235)` and `hsl(187 64% 78%)` have a small square in their color; short ones (`#fff`) only in inline code. `#123` and words like `#facade` do not.
- **Diagrams** from `mermaid` blocks, drawn in the page's colors.
- **Links** open with a click: web addresses in the browser, `#headings` on the page, and other files (`./docs/setup.md`, `/docs/setup.md` from the workspace root) in an Orca tab. While editing, use `Ctrl/Cmd+click`.
- **Images** from files next to the document (`./img/a.png`, `/docs/a.png` from the workspace root) and from the web, plus `<img>` tags with their `width`.
- **Paste or drop an image:** paste a screenshot or copied image, or drop image files on the page, and they are saved beside the document and shown. A paste goes in at the cursor, or under the block you clicked; a drop goes where the line shows. The files go in the folder the document's other images are in, else in an `images`, `img` or `assets` folder beside it, else in a new `images` folder. Nothing is overwritten.
- **Badges** from shields.io and similar: fixed badges are drawn as colored pills, live ones (build status, version) load the real badge.
- **MDX:** `import`, `export` and JSX show as code; the Markdown around them stays Markdown.
- **Click to edit:** click a code line or list item to edit just that part while the rest stays visible. Click a paragraph or heading to edit its Markdown. Focus a block and press Enter to edit the whole block. Click away, on empty space or on another block, or press Esc to see it formatted again; a second Esc leaves the block. `Ctrl/Cmd+B` and `Ctrl/Cmd+I` toggle bold and italic in Markdown.
- **Just type:** with nothing open, typing opens a block and the text goes in there: where the cursor was when you left it, else at the end of the block in focus, else at the end of the first text on screen. Space scrolls the page unless a block is in focus. A file that was just opened needs one click (or Tab) on the page first, because Orca keeps the keyboard until then.
- **Erase, cut and paste without opening a block:** Backspace, Delete and `Ctrl/Cmd+V` work where the cursor was, or in the block in focus. Selected text, in one block or across several, is replaced by what you type or paste, and removed by Backspace, Delete or `Ctrl/Cmd+X`. What you cut is kept as Markdown, so a list or a heading can be pasted elsewhere as it was. Pasted blocks go under the block, on lines of their own. A code block, table or formula goes with other text only when all of it is selected.
- **Join blocks:** Backspace at the start of an open block joins it to the one above, and Delete at its end brings up the one below; the same goes for lines of code. Next to a code block or a table the cursor goes in there instead, and a horizontal rule is removed.
- **Format bar:** select text, on the page or while editing, and a bar above it makes it bold, italic, struck through, highlighted, code or a link; a format that is on is lit, and clicking it takes it off. `Ctrl/Cmd+B` and `Ctrl/Cmd+I` work on the selection too.
- **Drag to move:** the block you clicked has a grip on its left. Drag it to move the block; a line shows where it will land, and the page scrolls near its edges. A folded heading takes its whole section along, Esc cancels, and a move is one undo step. `Alt+↑` and `Alt+↓` move the block one place without the mouse; while editing they move the line, then the block once the line is at its edge. A move that would change how the Markdown around it reads is refused.
- **Move list items:** click an item, and the grip, `Alt+↑` and `Alt+↓` move that item, with the items under it. Dragging takes it anywhere in the list, also in under another item or out again: where two levels end at one place, move the mouse to the left or right to choose. Numbers stay in order, and an item takes the kind of bullet or number the items beside it have. Press Esc first to move the whole list.
- **Add a block anywhere:** the **+** beside the grip opens a menu (text, heading, list, task list, table, code block, quote or callout) and puts the new block under the one you clicked, or above it with `Alt`+click. In a list you clicked, it adds an item under that one instead; press Esc first for the menu. From the keyboard, `Shift+Enter` on a focused block opens the same menu. A new block you leave empty adds nothing to the file.
- **Undo and redo** for the whole page (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z` or the toolbar buttons): each editing session is one step. In an open block they take back your typing there first, then earlier changes. If another tool changes the file, the steps it did not touch are kept.
- **Keyboard:** Tab reaches the page, the arrow keys move between blocks, Enter edits the focused block, Esc leaves it, and the arrow keys carry on into the next block while editing. Enter continues a list, and on an empty item ends it. Tab indents a list item, and in a table it moves to the next cell (a new row after the last). Pasting a web address over selected text makes it a link.
- **Find:** `Ctrl/Cmd+F` or the Find button searches the file, highlights every match, and steps through them with Enter and Shift+Enter.
- **Outline** lists the headings under a Sections header, each tagged with its level (H1, H2...) in the color its headings have, and highlights the one you are reading. The › beside an entry collapses the entries under it, in the outline only; collapsed entries are kept per document.
- **Folding:** the chevron left of a heading folds the section under it, down to the next heading of the same or a higher level; with a heading focused, ← folds and → unfolds. The toolbar's Fold all button (chevrons pointing in) folds every heading (a lone title stays open), and turns into Unfold all while anything is folded. Folds are kept per document. Find, the outline and links open a folded section when they lead into it.
- **Reading position** is saved per document and restored when returning to a tab, including when images and diagrams finish loading later.
- **Focus mode:** the toolbar's frame button dims all but the block you are reading. Scroll, and the next block lights up; click a block, use the arrow keys, or jump there from the outline or with Find, and that one does. A heading is lit with the text under it, and a dim block gets clearer when you point at it. Click the button again to leave.
- **Toolbar:** a sun/moon button that switches between the dark and light theme, Text size (a slider from 0.5× to 2× of the size in Settings; click a number under it to go there), Narrow (a text column between the page edges), Focus mode (a frame around a line, see below), Dim (a half-filled drop, which mutes every color), Fold all / Unfold all, and the outline button (a list icon) at the right end. Full width and vivid colors are the defaults. Until the theme button is clicked the page follows Orca's theme; set **Light or dark** back to Auto in Settings to follow it again.

Changes save as you type, and the view follows edits made elsewhere without moving the text you are reading. A block or table cell you are typing in stays open, with its cursor, unless the other edit removes or replaces it. Toolbar choices, fonts and text size are saved in the plugin's settings. Text uses Orca's own font and code the font of its editor until you name others there.

## More screenshots

Front matter, callouts, a highlight, tasks and a footnote:

![Front matter as a property list, a TIP and a WARNING callout with a custom title, ticked task boxes and a footnote](../images/screenshot-notes.png)

Editing a table in place, with the right-click menu for rows and columns:

![A table cell open for editing, with a menu to add or delete rows and columns or edit the table as Markdown](../images/screenshot-table.png)

Math, highlighted code and a Mermaid diagram:

![An inline and a display formula, a Python code block with a Copy button, and a Mermaid flowchart in the page's colors](../images/screenshot-science.png)

An MDX file in the light theme, with the outline open:

![An MDX file in the light theme: imports and a JSX component shown as code between Markdown headings and a numbered list, with the outline on the right](../images/screenshot-mdx.png)

## Limits

- An image that can't be found or downloaded shows its alt text. A path starting with `/` is read from the root of the Orca workspace the file is in, which may be a folder above the repository.
- Pasted and dropped images can be up to 16 MB each; Orca limits how fast a page may send data, so what is over about 4 MB takes a few seconds per megabyte. Kinds: PNG, JPEG, GIF, WebP, AVIF, SVG, BMP or ICO. The document must be a saved file in an Orca workspace on this machine. Undo takes the image out of the text; its file stays.
- Links open files inside your Orca workspaces only, which needs the plugin's `workspace:write` access. A link to a heading in another file opens the file at its top: Orca can't be told where to scroll.
- Raw HTML is cleaned to a short list of safe tags. MDX components are shown as code, not run.
- If concurrent changes are too large to merge, both versions are saved between `<<<<<<<` and `>>>>>>>` conflict markers.
- Orca currently gives custom editors text but no file identity. Reading positions use the file path when the worker can uniquely locate it. Otherwise they use the document content and workspace: identical unlocated copies share a position, and changing their text starts a new position. Reading positions require the plugin's `storage:own` access.
