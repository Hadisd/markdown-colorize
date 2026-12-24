# Development

Run `npm ci`, `npm test`, and `npm run build`. With Orca installed, also run `orca plugin types .`, `orca plugin test .`, `orca plugin check .`, and `npm run typecheck`, which covers the editor, the sources and the tests.

- `editor/`: the view, which Orca loads as it is. `app.ts` holds the open file and what is being edited; `page.ts` draws it; `blocks.ts` keeps its blocks and their places in the file; each other part (tables, folding, find, moving and adding blocks...) has a file of its own.
- `src/`: what is bundled, because it uses npm packages: `render.ts` (Markdown to HTML), `live.ts` (the block editor), `sync.ts` (merging outside edits) and `worker/` (images, saving pasted ones, and links). Run `npm run build` after a change here.
- `editor/vendor/` and `worker.mjs`: built files. Do not edit them.

`npm run test:browser` serves browser regression pages at the printed local URLs; each reports PASS or FAIL. One exercises the reading position: frame remounts, independent document positions, delayed decoded images, repeated layout changes, user cancellation, slow storage initialization, initial scroll clamping, and unavailable storage. Another covers unbalanced raw HTML, folds made before the file is located, Fold all, a redraw around a block being typed in, moving blocks with the keyboard, Find after a redraw, the keys of menus, the grip after a move, and editing table cells. A third covers what keeps long files fast: blocks kept in parts, laying out the rest of a page after its first screen, long code blocks, and staying in place when another tool changes the file. These need a real browser: Node has no DOM or scroll geometry.
