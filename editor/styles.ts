// All colors live in CSS variables. Orca's own variables (--orca-*) set the surfaces and plain
// text so the page follows the active theme; the accent colors below are this plugin's palette,
// because a frame is only given Orca's generic variables, not the editor's syntax colors.

export const CSS = `
:root {
  --bg: var(--orca-background); --fg: var(--orca-foreground);
  /* The vivid palette. Dim (the default without .vivid) mixes each color with the text color. */
  --v-pink: #ff6b8b; --v-orange: #ff9a4d; --v-yellow: #ffd24d; --v-green: #9be564;
  --v-cyan: #4dd6f0; --v-blue: #7c9cff; --v-lav: #b78bff; --v-mint: #5eead4;
  --soft: 45%;
  --pink: color-mix(in oklab, var(--v-pink) var(--soft), var(--fg));
  --orange: color-mix(in oklab, var(--v-orange) var(--soft), var(--fg));
  --yellow: color-mix(in oklab, var(--v-yellow) var(--soft), var(--fg));
  --green: color-mix(in oklab, var(--v-green) var(--soft), var(--fg));
  --cyan: color-mix(in oklab, var(--v-cyan) var(--soft), var(--fg));
  --blue: color-mix(in oklab, var(--v-blue) var(--soft), var(--fg));
  --lav: color-mix(in oklab, var(--v-lav) var(--soft), var(--fg));
  --mint: color-mix(in oklab, var(--v-mint) var(--soft), var(--fg));
  --dim: color-mix(in srgb, var(--fg) 68%, var(--bg));
  --code-bg: color-mix(in srgb, var(--fg) 6%, var(--bg));
  --line: color-mix(in srgb, var(--fg) 16%, var(--bg));
  --scroll-thumb: color-mix(in srgb, var(--fg) 28%, transparent);
  --scroll-thumb-hover: color-mix(in srgb, var(--fg) 46%, transparent);
  --scroll-thumb-active: color-mix(in srgb, var(--lav) 72%, transparent);
}
/* Light surfaces need darker ink to stay readable; mixed with dark text, a color muddies sooner. */
:root.mode-light {
  --v-pink: #d6003f; --v-orange: #c2410c; --v-yellow: #946200; --v-green: #2f7d00;
  --v-cyan: #0369a1; --v-blue: #1d4ed8; --v-lav: #6d28d9; --v-mint: #047857;
  --soft: 60%;
}
:root.vivid { --soft: 100%; }

/* The theme button (or Settings) picks dark or light over Orca's surfaces; "Auto" follows the active theme. */
:root.force-dark { --bg: #161823; --fg: #b4bcc2; color-scheme: dark; }
:root.force-light { --bg: #fbfbfe; --fg: #2b2f3a; color-scheme: light; }

html, body { margin: 0; height: 100%; background: var(--bg); color: var(--fg); }
body { font-family: var(--md-text-font, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif); font-size: 15px; line-height: 1.7; }
#shell { display: flex; flex-direction: column; height: 100vh; }
#bar { display: flex; flex-wrap: wrap; row-gap: 4px; align-items: center; gap: 6px; padding: 5px 14px; flex: none;
  border-bottom: 1px solid var(--line); color: var(--dim); font-size: 12px; }
#bar .grow { flex: 1; }
#bar > span:first-child { white-space: nowrap; }
#bar button:disabled, #find button:disabled { opacity: .4; cursor: default; }
#bar button:disabled:hover { background: transparent; }
.blk:focus-visible { outline: 2px solid var(--lav); outline-offset: 2px; }
#bar button, #find button { font: inherit; color: var(--fg); background: transparent; cursor: pointer;
  border: 1px solid var(--line); border-radius: 6px; padding: 2px 9px; }
#bar button:hover, #find button:hover { background: var(--code-bg); }
#bar button.icon, #find button.icon { padding: 3px 6px; display: inline-flex; align-items: center; }
#text-size { position: fixed; z-index: 20; display: flex; align-items: flex-start; gap: 6px; padding: 5px 9px 4px 8px; font-size: 11px; color: var(--dim);
  background: var(--bg); border: 1px solid var(--line); border-radius: 8px; box-shadow: 0 4px 14px rgb(0 0 0 / .18); animation: size-in .14s ease-out; }
@keyframes size-in { from { opacity: 0; translate: 0 -4px; } }
#text-size output { min-width: 32px; text-align: right; line-height: 14px; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--fg); }
/* Places on the track are where the middle of the 12px thumb is. */
#text-size .track { position: relative; width: 124px; padding-bottom: 14px; }
#text-size input { appearance: none; display: block; width: 100%; height: 14px; margin: 0; background: none; cursor: pointer; outline: none; }
#text-size input::-webkit-slider-runnable-track { height: 3px; border-radius: 2px;
  background: linear-gradient(to right, var(--line) calc(6px + (100% - 12px) * var(--from)), var(--lav) 0 calc(6px + (100% - 12px) * var(--to)), var(--line) 0); }
#text-size input::-webkit-slider-thumb { appearance: none; width: 12px; height: 12px; margin-top: -4.5px; border: 2px solid var(--lav); border-radius: 50%; background: var(--bg);
  transition: box-shadow .12s; }
#text-size input:hover::-webkit-slider-thumb { box-shadow: 0 0 0 3px color-mix(in srgb, var(--lav) 18%, transparent); }
#text-size input:is(:active, :focus-visible)::-webkit-slider-thumb { box-shadow: 0 0 0 3px color-mix(in srgb, var(--lav) 30%, transparent); }
#text-size button { position: absolute; bottom: 0; left: calc(6px + (100% - 12px) * var(--at)); translate: -50%; font: inherit; font-size: 9.5px; line-height: 12px;
  color: var(--dim); background: none; border: 0; border-radius: 4px; padding: 0 4px; cursor: pointer; }
#text-size button::before { content: ''; position: absolute; left: 50%; top: -3px; width: 1px; height: 3px; background: var(--dim); opacity: .6; }
#text-size button:hover { color: var(--fg); background: var(--code-bg); }
#bar button[aria-expanded="true"] { background: var(--code-bg); }
/* Not the file's text: Select all and Copy leave it out. */
#bar, #find .count, #outline, .code-head { user-select: none; }
#main { display: flex; flex: 1; min-height: 0; }
#scroll { flex: 1; overflow: auto; position: relative; }
#doc { margin: 0 auto; padding: 22px 40px 80px; box-sizing: border-box; font-size: var(--md-size, 15px);
  --li-in: calc(var(--md-size, 15px) * 1.6); --task-in: calc(var(--md-size, 15px) * .47); } /* how far a list is in, and a task's text more */
#outline { contain: layout paint; width: 230px; flex: none; overflow: auto; padding: 16px 12px 40px 6px; border-left: 1px solid var(--line);
  font-size: 12.5px; line-height: 1.45; scroll-padding-top: 44px; } /* what is scrolled to stays clear of the header */

/* Keep scrollbars quiet until they are needed, without losing their grab target. */
#scroll, #outline, .table-wrap, pre, .math-block, .diagram {
  scrollbar-width: thin;
  scrollbar-color: var(--scroll-thumb) transparent;
}
#scroll::-webkit-scrollbar, #outline::-webkit-scrollbar, .table-wrap::-webkit-scrollbar,
pre::-webkit-scrollbar, .math-block::-webkit-scrollbar, .diagram::-webkit-scrollbar {
  width: 10px;
  height: 10px;
}
#scroll::-webkit-scrollbar-track, #outline::-webkit-scrollbar-track, .table-wrap::-webkit-scrollbar-track,
pre::-webkit-scrollbar-track, .math-block::-webkit-scrollbar-track, .diagram::-webkit-scrollbar-track {
  background: transparent;
}
#scroll::-webkit-scrollbar-thumb, #outline::-webkit-scrollbar-thumb, .table-wrap::-webkit-scrollbar-thumb,
pre::-webkit-scrollbar-thumb, .math-block::-webkit-scrollbar-thumb, .diagram::-webkit-scrollbar-thumb {
  min-height: 36px;
  border: 3px solid transparent;
  border-radius: 999px;
  background: var(--scroll-thumb);
  background-clip: padding-box;
}
#scroll::-webkit-scrollbar-thumb:hover, #outline::-webkit-scrollbar-thumb:hover, .table-wrap::-webkit-scrollbar-thumb:hover,
pre::-webkit-scrollbar-thumb:hover, .math-block::-webkit-scrollbar-thumb:hover, .diagram::-webkit-scrollbar-thumb:hover {
  border-width: 2px;
  background: var(--scroll-thumb-hover);
  background-clip: padding-box;
}
#scroll::-webkit-scrollbar-thumb:active, #outline::-webkit-scrollbar-thumb:active, .table-wrap::-webkit-scrollbar-thumb:active,
pre::-webkit-scrollbar-thumb:active, .math-block::-webkit-scrollbar-thumb:active, .diagram::-webkit-scrollbar-thumb:active {
  background: var(--scroll-thumb-active);
  background-clip: padding-box;
}
#scroll::-webkit-scrollbar-button, #outline::-webkit-scrollbar-button, .table-wrap::-webkit-scrollbar-button,
pre::-webkit-scrollbar-button, .math-block::-webkit-scrollbar-button, .diagram::-webkit-scrollbar-button {
  display: none;
  width: 0;
  height: 0;
}
#scroll::-webkit-scrollbar-corner, #outline::-webkit-scrollbar-corner, .table-wrap::-webkit-scrollbar-corner,
pre::-webkit-scrollbar-corner, .math-block::-webkit-scrollbar-corner, .diagram::-webkit-scrollbar-corner {
  background: transparent;
}
#outline[hidden] { display: none; }
#outline a { display: flex; align-items: baseline; gap: 7px; padding: 3px 8px; color: var(--dim); text-decoration: none; border-radius: 4px; }
/* The header stays at the top while a long outline scrolls under it; it covers the panel's top padding too. */
#outline .outline-head { position: sticky; top: -16px; z-index: 1; margin-top: -16px; padding: 16px 8px 10px 14px; background: var(--bg); color: var(--lav);
  font: 650 11px/1.4 var(--md-code-font, ui-monospace, monospace); letter-spacing: .08em; text-transform: uppercase; }
/* Each level's tag has the color its headings have on the page (H1 pink, H2 orange...). */
#outline .lvl { flex: none; min-width: 1.6em; font: 650 10.5px/1 var(--md-code-font, ui-monospace, monospace);
  color: color-mix(in srgb, var(--level) 80%, transparent); } /* not opacity: changing that lays the outline out again */
#outline a.current .lvl, #outline a:hover .lvl { color: var(--level); }
#outline .d1 { --level: var(--pink); } #outline .d2 { --level: var(--orange); } #outline .d3 { --level: var(--yellow); }
#outline .d4 { --level: var(--green); } #outline .d5 { --level: var(--cyan); } #outline .d6 { --level: var(--lav); }
#outline .outline-none { margin: 0; padding: 3px 8px; color: var(--dim); font-style: italic; }
#outline a:hover { color: var(--fg); background: var(--code-bg); }
/* Each entry is indented by its level, with room on its left for the › that collapses the entries under it. */
#outline .orow { position: relative; --ind: 24px; }
#outline .orow.d2 { --ind: 34px; } #outline .orow.d3 { --ind: 44px; }
#outline .orow.d4, #outline .orow.d5, #outline .orow.d6 { --ind: 54px; }
#outline .orow > a { padding-left: var(--ind); }
#outline .part { contain-intrinsic-height: auto 960px; overflow-clip-margin: 0px; } /* 40 entries; nothing sticks out */
#outline .ofold { position: absolute; left: calc(var(--ind) - 19px); top: 50%; transform: translateY(-50%); width: 16px; height: 16px;
  padding: 0; border: 0; border-radius: 3px; background: none; color: var(--dim); cursor: pointer; display: flex;
  align-items: center; justify-content: center; z-index: 1; }
#outline .ofold[hidden] { display: none; }
#outline .ofold svg { width: 12px; height: 12px; transform: rotate(90deg); transition: transform .12s; }
#outline .orow.collapsed .ofold svg { transform: none; }
#outline .ofold:hover { color: var(--fg); background: var(--code-bg); }
@media (max-width: 760px) { #outline { display: none; } #doc { padding: 16px 20px; } }

h1, h2, h3, h4, h5, h6 { line-height: 1.3; margin: 1.5em 0 .5em; font-weight: 650; position: relative; }
h1 { color: var(--pink); font-size: 1.9em; border-bottom: 1px solid var(--line); padding-bottom: .25em; margin-top: .4em; }
h2 { color: var(--orange); font-size: 1.5em; border-bottom: 1px solid var(--line); padding-bottom: .2em; }
h3 { color: var(--yellow); font-size: 1.22em; }
h4 { color: var(--green); font-size: 1.05em; }
h5 { color: var(--cyan); font-size: 1em; }
h6 { color: var(--lav); font-size: .95em; font-style: italic; }
/* The fold chevron has the margin left of a heading, where the # mark was; the mark stays in the
   page for the outline and #links, out of sight. */
.anchor { display: none; }

/* ---- Folding: the chevron beside a heading hides the blocks under it (fold.ts) ---- */
.fold { position: absolute; left: -22px; top: calc(.7em - 9px); width: 18px; height: 18px; padding: 0; border: 0;
  border-radius: 4px; background: none; color: var(--dim); cursor: pointer; display: flex; align-items: center;
  justify-content: center; opacity: 0; transition: opacity .12s;
  overflow-anchor: none; } /* it turns: as what the browser holds on to, it would let the page slip */
.fold svg { transition: transform .12s; }
.blk:hover .fold, .blk:focus .fold, .fold:focus-visible, .blk.folded .fold { opacity: .8; }
.fold:hover { opacity: 1; color: var(--fg); background: var(--code-bg); }
.blk.folded .fold svg { transform: rotate(-90deg); }
.blk.fold-empty .fold, .blk.editing .fold { display: none; }
.fold-hidden { display: none; }
.blk.folded > :is(h1, h2, h3, h4, h5, h6)::after { content: " …"; color: var(--dim); font-weight: 400; }
@media (max-width: 760px) { .fold { left: -16px; width: 14px; } }

p { margin: .75em 0; }
strong { color: var(--orange); font-weight: 650; }
em { color: var(--lav); }
del { color: var(--dim); }
a { color: var(--blue); text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--blue) 45%, transparent); text-underline-offset: 3px; cursor: pointer; }
a:hover { text-decoration-color: var(--blue); }
hr { border: 0; border-top: 1px solid var(--line); margin: 1.8em 0; }
mark { background: color-mix(in srgb, var(--yellow) 28%, transparent); color: inherit; padding: 0 3px; border-radius: 3px; }
kbd { font-family: var(--md-code-font, ui-monospace, monospace); font-size: calc(var(--md-size, 15px) * .8); border: 1px solid var(--line); border-bottom-width: 2px; border-radius: 5px; padding: 1px 6px; color: var(--cyan); }
ul, ol { padding-left: var(--li-in, 1.6em); }
li { margin: .25em 0; }
li::marker { color: var(--lav); }
ul ul li::marker { color: var(--cyan); }
ul ul ul li::marker { color: var(--green); }
.task.todo { color: var(--dim); } .task.done { color: var(--green); }
/* A task's box, drawn (not a ☐ character, whose size depends on the font) and set where the bullet was. */
li.is-task { list-style: none; }
button.task { appearance: none; position: relative; display: inline-block; box-sizing: border-box; width: 1.15em;
  height: 1.15em; margin: 0 .5em 0 -1.45em; padding: 0; vertical-align: -.22em; font: inherit;
  background: none; border: calc(var(--md-size, 15px) * 2 / 15) solid currentColor; border-radius: .27em; cursor: pointer; }
button.task.done { background: currentColor; }
button.task.done::after { content: ''; position: absolute; left: 50%; top: 44%; width: .28em; height: .56em;
  border: solid var(--bg); border-width: 0 .14em .14em 0; transform: translate(-50%, -50%) rotate(45deg); }
button.task.done + .task-text { text-decoration: line-through; }
/* A done task is dim with all that is under it, but not other tasks there, nor an item being edited.
   The box is in a paragraph (.task-line) when there are blank lines between the items. The class of the item comes
   first: written as what comes after a done box, these were tried on every element of the page and all beside it. */
button.task.done + .task-text,
li.is-done > :not(ul, ol, button, .task-line, .task-text),
li.is-done > :is(ul, ol) > li:not(.has-task, .list-item-editor, :has(.list-item-editor)) { opacity: .55; }
button.task:hover { filter: brightness(1.25); }
button.task:focus-visible { outline: 2px solid var(--lav); outline-offset: 2px; }
#doc:not(.editable) button.task { cursor: default; pointer-events: none; }
blockquote { margin: 1em 0; padding: .1em 1em; border-left: 3px solid var(--lav); color: var(--dim);
  background: color-mix(in srgb, var(--lav) 7%, transparent); border-radius: 0 6px 6px 0; }
code.ic { font-family: var(--md-code-font, ui-monospace, "SF Mono", Menlo, monospace); font-size: .88em; color: var(--mint);
  background: color-mix(in srgb, var(--mint) 12%, transparent); padding: .12em .38em; border-radius: 5px; }
/* The color a code such as #a5e3eb stands for (src/colorCodes.ts), on the page and in an open block. */
.swatch { white-space: nowrap; }
.swatch::after { content: ''; display: inline-block; width: .72em; height: .72em; margin: 0 .1em 0 .35em; vertical-align: -.05em; border-radius: 2px;
  background: var(--c); box-shadow: 0 0 0 1px color-mix(in srgb, var(--fg) 25%, transparent); }
details { margin: .8em 0; } summary { cursor: pointer; color: var(--cyan); }

.table-wrap { overflow-x: auto; margin: 1em 0; }
table { border-collapse: collapse; width: max-content; min-width: 60%; }
th, td { border: 1px solid var(--line); padding: 6px 12px; text-align: left; }
th { color: var(--cyan); background: color-mix(in srgb, var(--cyan) 9%, transparent); font-weight: 600; }
/* A cell being edited shows its Markdown (editor/tableEdit.ts). */
#doc.editable td, #doc.editable th { cursor: text; }
th.cell-editing, td.cell-editing { outline: 2px solid var(--lav); outline-offset: -2px; white-space: pre-wrap;
  font: .92em/1.5 var(--md-code-font, ui-monospace, monospace); color: var(--fg); caret-color: var(--lav); }
.table-menu { position: fixed; z-index: 20; display: flex; flex-direction: column; min-width: 170px; padding: 4px;
  background: var(--code-bg); border: 1px solid var(--line); border-radius: 8px; box-shadow: 0 8px 24px rgb(0 0 0 / .35);
  font: 13px/1.3 var(--md-text-font, ui-sans-serif, system-ui, sans-serif); }
.table-menu button { appearance: none; background: none; border: 0; color: var(--fg); font: inherit; text-align: left;
  padding: 6px 10px; border-radius: 5px; cursor: pointer; }
.table-menu button:hover:not(:disabled), .table-menu button:focus-visible { outline: none;
  background: color-mix(in srgb, var(--lav) 22%, transparent); }
.table-menu button:disabled { color: var(--dim); opacity: .55; cursor: default; }
tbody tr:nth-child(even) td { background: color-mix(in srgb, var(--fg) 3%, transparent); }
[align="center"] { text-align: center; } [align="right"] { text-align: right; }

.codeblock { margin: 1em 0; border: 1px solid var(--line); border-radius: 8px; background: var(--code-bg); overflow: hidden; }
.code-head { display: flex; align-items: center; justify-content: space-between; padding: 3px 10px;
  font-size: calc(var(--md-size, 15px) * 11 / 15); letter-spacing: .04em; text-transform: uppercase; color: var(--dim);
  border-bottom: 1px solid var(--line); }
.copy { font: inherit; text-transform: none; color: var(--dim); background: transparent; border: 0; cursor: pointer; padding: 1px 6px; border-radius: 4px; }
.copy:hover { color: var(--fg); background: var(--line); }
pre { margin: 0; padding: 12px 14px; overflow-x: auto; }
pre code, pre .lines > span { font-family: var(--md-code-font, ui-monospace, "SF Mono", Menlo, Consolas, monospace); font-size: calc(var(--md-size, 15px) * .87); line-height: 1.6; color: var(--fg); background: none; }
/* A long block's lines are in boxes (src/render/lineBoxes.ts) that cannot be seen: a line is as tall as with only the
   pre and the code around it, and the longest one keeps its distance from the right edge. */
pre .lines { display: block; font: var(--md-size, 15px)/1.7 monospace; }
pre .lines > span { padding-right: 14px; box-decoration-break: clone; }
.tree-block pre { font-family: var(--md-code-font, ui-monospace, "SF Mono", Menlo, Consolas, monospace);
  font-size: calc(var(--md-size, 15px) * .87); line-height: 1.2; }
.tree-block pre code { font: inherit; }
.frontmatter { border-left: 3px solid var(--yellow); } .mdx-module { border-left: 3px solid var(--lav); } .mdx-jsx { border-left: 3px solid var(--pink); }

.hljs-keyword, .hljs-selector-tag, .hljs-doctag, .hljs-template-tag { color: var(--pink); font-style: italic; }
.hljs-name, .hljs-tag .hljs-name { color: var(--pink); font-style: normal; }
.hljs-string, .hljs-template-variable { color: var(--yellow); }
.hljs-regexp, .hljs-link { color: var(--mint); }
.hljs-number, .hljs-literal, .hljs-symbol, .hljs-bullet, .hljs-params { color: var(--orange); }
.hljs-title, .hljs-title.function_, .hljs-function .hljs-title { color: var(--green); }
.hljs-title.class_, .hljs-type, .hljs-built_in, .hljs-class .hljs-title { color: var(--cyan); }
.hljs-attr, .hljs-attribute, .hljs-property, .hljs-selector-class, .hljs-selector-id { color: var(--lav); }
.hljs-variable, .hljs-selector-attr, .hljs-selector-pseudo { color: var(--blue); }
.hljs-meta, .hljs-meta .hljs-keyword { color: var(--lav); font-style: normal; }
.hljs-section { color: var(--yellow); font-weight: 650; }
.hljs-comment, .hljs-quote { color: var(--dim); font-style: italic; }
.hljs-tag { color: var(--dim); }
.hljs-emphasis { font-style: italic; } .hljs-strong { font-weight: 650; }
.hljs-addition { color: var(--green); background: color-mix(in srgb, var(--green) 12%, transparent); display: inline-block; width: 100%; }
.hljs-deletion { color: var(--pink); background: color-mix(in srgb, var(--pink) 12%, transparent); display: inline-block; width: 100%; }

/* front matter as a property list */
.props { margin: 0; padding: 5px 12px; display: grid; grid-template-columns: max-content 1fr; gap: 0 14px; font-size: .86em; line-height: 1.5; }
.prop { display: contents; }
.props dt { color: var(--lav); font-family: var(--md-code-font, ui-monospace, monospace); }
.props dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.chip { display: inline-block; margin: 0 4px 0 0; padding: 0 7px; border-radius: 999px; font-size: .88em;
  background: color-mix(in srgb, var(--cyan) 14%, transparent); color: var(--cyan); }
.v-str { color: var(--fg); } .v-num { color: var(--orange); } .v-bool { color: var(--pink); }
.v-date { color: var(--green); } .v-null { color: var(--dim); font-style: italic; }
.chip span { color: inherit; }
/* What draws nothing itself is drawn as written, quietly, so that it can be found and edited: link reference definitions
   ([id]: url) and formulas that only define commands (newcommand). */
.link-defs, .math-defs { margin: 1em 0; padding-left: 12px; border-left: 3px solid var(--line); white-space: pre-wrap; overflow-wrap: anywhere;
  font: .8em/1.6 var(--md-code-font, ui-monospace, monospace); color: var(--dim); }

/* footnotes */
sup.fn-ref { font-size: .75em; line-height: 0; margin-left: 1px; }
sup.fn-ref a { text-decoration: none; color: var(--lav); font-weight: 650; padding: 0 1px; }
sup.fn-ref a::before { content: "["; } sup.fn-ref a::after { content: "]"; }
.fn-def { display: flex; gap: 10px; align-items: baseline; margin: .35em 0; padding: .1em 10px; font-size: .92em;
  color: var(--dim); border-left: 2px solid var(--lav); }
.fn-num { color: var(--lav); font-weight: 650; flex: none; }
.fn-body { flex: 0 1 auto; min-width: 0; } .fn-body > :first-child { margin-top: 0; } .fn-body > :last-child { margin-bottom: 0; }
.fn-back { text-decoration: none; color: var(--lav); white-space: nowrap; }
/* A straight bar on the left: square left corners, or the rounded ones bend it into a "(". */
#outline a.current { color: var(--fg); background: var(--code-bg); box-shadow: inset 2px 0 0 var(--lav); border-radius: 0 4px 4px 0; }

.callout { margin: 1em 0; padding: .6em 1em; border-left: 4px solid var(--c); border-radius: 0 8px 8px 0;
  background: color-mix(in srgb, var(--c) 9%, transparent); }
.callout > p { margin: .4em 0; }
.callout-title { color: var(--c); font-weight: 650; font-size: .92em; text-transform: uppercase; letter-spacing: .05em; }
.callout-note { --c: var(--blue); } .callout-tip { --c: var(--green); } .callout-important { --c: var(--lav); }
.callout-warning { --c: var(--orange); } .callout-caution { --c: var(--pink); }

.md-img { max-width: 100%; height: auto; border-radius: 6px; vertical-align: middle; }
.md-img.badge-img { border-radius: 3px; margin: 2px 3px 2px 0; }
/* An SVG with no width of its own (editor/images.ts svgFillsWidth) is drawn as wide as the page. */
.md-img.fill { width: 100%; }
/* An image with its alt text below. Under a wide image the caption wraps at the image's width; under
   a small one it may grow to 16em first, so "Height 48" does not break into one word per line. */
.md-fig { display: inline-flex; flex-direction: column; align-items: center; max-width: 100%; vertical-align: middle; }
.md-fig.fill { display: flex; }
.md-cap { width: max-content; max-width: 16em; min-width: 100%; margin-top: 4px; color: var(--dim);
  font-size: .8em; line-height: 1.35; text-align: center; }
.img-ph { display: inline-flex; align-items: center; gap: 6px; padding: 2px 10px; border: 1px dashed var(--line);
  border-radius: 6px; color: var(--dim); font-size: .9em; }
.img-ph-icon { color: var(--lav); }
.badge { display: inline-flex; vertical-align: middle; margin: 2px 3px 2px 0; border-radius: 4px; overflow: hidden;
  font: 600 calc(var(--md-size, 15px) * 11 / 15)/1 var(--md-text-font, ui-sans-serif, system-ui, sans-serif); white-space: nowrap; }
.badge-l, .badge-m { padding: 4px 7px; }
.badge-l { background: color-mix(in srgb, var(--fg) 16%, var(--bg)); color: var(--fg); }
.badge-m { background: var(--b, var(--lav)); color: var(--bg); }
a:has(.badge) { text-decoration: none; }
.katex { color: var(--cyan); font-size: 1.08em; }
.katex :is(.eqn-num, .mml-eqn-num)::before { counter-increment: none; content: "(" attr(data-n) ")"; } /* page.ts numbers them */
.math-block { display: block; margin: 1em 0; padding: .4em 0; overflow-x: auto; overflow-y: hidden; text-align: center; }
.math-block .katex-display { margin: 0; }
.math-block .katex-tag { right: 2px !important; } /* an equation's number is drawn 2px past its box: that would bring a scrollbar */
.katex-error { color: var(--pink); }
.katex [data-href] { cursor: pointer; }
.katex [data-href]:hover { text-decoration: underline; }
span.math-defs { display: block; }
.diagram { padding: 14px; overflow-x: auto; text-align: center; }
.diagram svg { max-width: 100%; height: auto; }
.diagram.drawn { background: var(--bg); }
.diagram.failed, .diagram:not(.drawn) { text-align: left; padding: 0; }
.diagram-error { color: var(--pink); font-size: .9em; padding: 10px 14px 0; }
#find { display: flex; align-items: center; gap: 6px; padding: 6px 14px; border-bottom: 1px solid var(--line); flex: none; }
#find[hidden] { display: none; }
#find input { flex: 0 1 320px; font: inherit; font-size: 13px; color: var(--fg); background: var(--code-bg); border: 1px solid var(--line); border-radius: 6px; padding: 3px 8px; outline: none; }
#find input:focus { border-color: var(--lav); }
#find .count { color: var(--dim); font-size: 12px; min-width: 72px; }
#bar button[aria-pressed="true"], #find button[aria-pressed="true"] { border-color: var(--lav); color: var(--lav); }
::highlight(find) { background-color: color-mix(in srgb, var(--yellow) 38%, transparent); color: inherit; }
::highlight(find-current) { background-color: color-mix(in srgb, var(--orange) 75%, transparent); color: var(--bg); }

/* The blocks are in parts (blocks.ts), which draw nothing. The browser leaves out a part far out of sight, with all it
   holds; without that it goes through the whole page at each letter typed and each turn of the wheel. The height is
   the one the part had, or a guess (inView.ts). What sticks out of a part, such as a fold chevron, is still seen. */
.part { contain: layout style paint; content-visibility: auto; contain-intrinsic-height: auto 2400px; overflow-clip-margin: 4000px; }
/* Between two blocks the larger margin counts, which is that of the lower one before a heading. At the edge of a part both
   would: the upper one is left out. A folded heading, with a heading below it, can be the last one seen in its part. */
.blk.folded > :last-child,
.part:not(:last-child) > .blk:last-child,
.part:not(:last-child) > .blk:last-child > :last-child,
.part:not(:last-child) > .blk:last-child :is(li, li > p):last-child { margin-bottom: 0; }
/* The block being dragged is over the other parts, and seen however far its own is scrolled away. */
.part:has(> .moving, > .blk > :is(ul, ol) li.moving) { content-visibility: visible; position: relative; z-index: 5; }
/* Something in it is wider than the page, which then scrolls sideways. The margins stay inside, as in the others. */
.part.wide { contain: none; content-visibility: visible; display: flow-root; }

/* ---- Focus mode: all is dim but what is being read (focusMode.ts) ---- */
#main.focusing #doc { padding-bottom: 65vh; } /* the last block can be scrolled up to where one reads */
#main.focusing .blk:not(.lit, .moving) { opacity: .3; }
#main.focusing .blk.pointed:not(.lit, .moving) { opacity: .7; }
#main.focusing #outline:not(:hover, :focus-within) { opacity: .4; }
.blk.fading, #outline { transition: opacity .2s; }

/* ---- Click a block to edit it (CodeMirror inside the block) ---- */
.blk { border-radius: 6px; }
/* Not in the :hover rule: a cursor is inherited, and all of a block would be styled again when the mouse enters it. */
#doc.editable .blk { cursor: text; }
#doc.editable .blk:not(.editing):hover { background: color-mix(in srgb, var(--fg) 3.5%, transparent); }
/* The frame takes no room, so that nothing moves: it is drawn around the block. The grip and the + need the rest of the margin.
   No variable is set here: it is inherited, and all in a long list would be styled again. */
.blk.editing { outline: 1px solid color-mix(in srgb, var(--lav) 55%, transparent); outline-offset: 4px; border-radius: 4px;
  background: color-mix(in srgb, var(--lav) 5%, transparent); box-shadow: 0 0 0 4px color-mix(in srgb, var(--lav) 5%, transparent); }
.blk.editing > .cm-editor { margin: var(--above, .75em) 0 var(--below, .75em); }
/* A heading has more room above it in its frame, which is drawn on its own for that. */
.blk.editing:has(> .cm-editor > .cm-scroller > .cm-content > .cm-h:first-child) { position: relative; isolation: isolate; outline: none; background: none; box-shadow: none; }
.blk.editing:has(> .cm-editor > .cm-scroller > .cm-content > .cm-h:first-child)::before { content: ''; position: absolute; z-index: -1; inset: -.9em -5px -5px; pointer-events: none;
  border: 1px solid color-mix(in srgb, var(--lav) 55%, transparent); border-radius: 8px; background: color-mix(in srgb, var(--lav) 5%, transparent); animation: frame-in .16s ease-out; }
@keyframes frame-in { from { opacity: 0; } }
/* The frame of a block being edited fades in. */
@keyframes edit-in { from { outline-color: transparent; background-color: transparent; box-shadow: 0 0 0 4px transparent; } }
.blk.editing, .code-line-editor, .list-item-editor { animation: edit-in .16s ease-out; }
/* ---- The format bar above selected text (selectionBar.ts) ---- */
#format-bar { position: absolute; z-index: 15; display: flex; gap: 2px; padding: 4px; background: var(--code-bg);
  border: 1px solid var(--line); border-radius: 8px; box-shadow: 0 8px 24px rgb(0 0 0 / .35); animation: bar-in .14s ease-out;
  font: 15px/1 var(--md-text-font, ui-sans-serif, system-ui, sans-serif); user-select: none; }
#format-bar[hidden] { display: none; }
#format-bar button { width: 30px; height: 28px; padding: 0; border: 0; border-radius: 5px; background: none; color: var(--fg);
  font: inherit; cursor: pointer; display: flex; align-items: center; justify-content: center; }
#format-bar button:hover { background: color-mix(in srgb, var(--lav) 22%, transparent); }
#format-bar button[aria-pressed="true"] { color: var(--lav); background: color-mix(in srgb, var(--lav) 14%, transparent); }
#format-bar b { font-weight: 750; } #format-bar i { font-family: Georgia, serif; font-size: 16px; }
@keyframes bar-in { from { opacity: 0; translate: 0 4px; } }
/* ---- Moving a block (moveBlock.ts): the grip left of the clicked block, outside a heading's chevron, and where it will land ---- */
#grip, #add-block { position: absolute; z-index: 6; width: 16px; height: 24px; padding: 0; border: 0; border-radius: 5px; background: none;
  color: var(--dim); cursor: grab; touch-action: none; display: flex; align-items: center; justify-content: center;
  animation: grip-in .16s ease-out; }
#grip[hidden], #add-block[hidden] { display: none; }
#add-block { cursor: pointer; }
#grip:hover, #add-block:hover { color: var(--fg); background: var(--code-bg); }
@keyframes grip-in { from { opacity: 0; } }
.drop-line { position: absolute; top: 0; height: 2px; border-radius: 2px; background: var(--lav); opacity: 0; pointer-events: none;
  z-index: 6; will-change: translate; transition: translate .14s ease-out, opacity .1s; } /* over what is dragged */
.drop-line.on { opacity: 1; }
.moving, #grip.held { will-change: translate; } /* their own layers: the page is not painted again */
.moving { position: relative; z-index: 5; background: var(--code-bg); pointer-events: none;
  box-shadow: 0 0 0 8px var(--code-bg), 0 0 0 9px var(--line), 0 10px 28px rgb(0 0 0 / .35); }
/* An item is among others close to it, which stay seen through it. Its frame goes around its bullet or number too. */
li.moving { --side: -1.5em; opacity: .7; border-radius: 3px; box-shadow: 0 0 0 3px var(--code-bg), var(--side) 0 0 3px var(--code-bg),
  0 0 0 4px var(--line), var(--side) 0 0 4px var(--line), 0 8px 20px rgb(0 0 0 / .3); }
#grip.held { cursor: grabbing; }
@media (max-width: 760px) { #grip, #add-block { width: 14px; } }
@media (prefers-reduced-motion: reduce) { .blk.editing, .blk.editing::before, .code-line-editor, .list-item-editor, #grip, #add-block, #format-bar, #text-size { animation: none; } .drop-line, .blk.fading, #outline { transition: none; } }
.blk.editing-part { outline: none; background: none; box-shadow: none; }
.code-line-editor { display: inline-block; width: 100%; vertical-align: baseline; white-space: normal;
  line-height: 1.6; font-style: normal; font-weight: 400; }
.tree-block .code-line-editor { line-height: 1.2; }
.code-line-editor, .list-item-editor { outline: 1px solid color-mix(in srgb, var(--lav) 55%, transparent); border-radius: 4px; }
.list-item-editor { list-style: none; margin-left: calc(-1 * var(--li-in) - 4px); padding-left: 4px; } /* the marker goes where the bullet was */
.codeblock:has(> .code-line-preview) > .code-head .copy { visibility: hidden; }
.blk-empty .empty { margin-top: 8vh; }
#doc.editable { min-height: 70vh; }
.cm-editor { outline: none !important; background: transparent; color: var(--fg); }
.cm-scroller { font-family: inherit; line-height: inherit !important; overflow: visible !important; }
/* Without the style containment CodeMirror gives it: with it the browser counts the lists and numbers of the whole page
   again each time an editor opens or closes. */
.cm-layer { contain: size !important; }
.cm-lineWrapping { white-space: pre-wrap !important; } /* a space at the end of a row needs no room, as on the page */
.cm-content { padding: 0 !important; font-family: var(--md-text-font, ui-sans-serif, system-ui, sans-serif); caret-color: var(--fg); }
.code-line-editor .cm-content { font-family: var(--md-code-font, ui-monospace, monospace); font-size: calc(var(--md-size, 15px) * .87); }
.cm-line { padding: 0 !important; }
/* A line of a list or quote (src/live/layout.ts): its text starts --in from the left, on every row, and the marks end there. */
.cm-line.cm-in { padding: var(--over, 0) 0 var(--under, 0) var(--in) !important; text-indent: calc(-1 * var(--in)); }
.cm-line.cm-quote { padding-right: 1em !important; }
.cm-line.cm-gap { line-height: .75; } /* a blank line, as high as the space between two paragraphs */
.cm-line.cm-codeblock.cm-in { padding: 0 14px 0 calc(var(--in) + 14px) !important; }
.cm-line.cm-callout { border-left-width: 4px; } .cm-line.cm-callout.cm-gap { line-height: .4; }
.cm-in-mark { --more: 0em; --box: 0em; display: inline-block; box-sizing: border-box; width: calc(var(--in) + var(--more) + var(--box)); margin-left: calc(-1 * var(--more));
  text-indent: 0; text-align: right; white-space: pre; }
.cm-cursor, .cm-dropCursor { border-left: 2px solid var(--fg) !important; }
.cm-selectionBackground { background: color-mix(in srgb, var(--lav) 28%, transparent) !important; }
.cm-focused .cm-selectionBackground { background: color-mix(in srgb, var(--lav) 40%, transparent) !important; }
.cm-h { font-weight: 650; line-height: 1.3; }
.cm-h:not(:first-child) { padding-top: .5em !important; }
.cm-h1 { color: var(--pink); font-size: 1.9em; border-bottom: 1px solid var(--line); padding-bottom: .25em !important; }
.cm-h2 { color: var(--orange); font-size: 1.5em; border-bottom: 1px solid var(--line); padding-bottom: .2em !important; }
.cm-h3 { color: var(--yellow); font-size: 1.22em; }
.cm-h4 { color: var(--green); font-size: 1.05em; }
.cm-h5 { color: var(--cyan); }
.cm-h6 { color: var(--lav); font-size: .95em; font-style: italic; }
.cm-syntax { color: var(--dim) !important; font-weight: 400; font-style: normal; text-decoration: none; }
.cm-strong { color: var(--orange); font-weight: 650; }
.cm-em { color: var(--lav); font-style: italic; }
.cm-strike { color: var(--dim); text-decoration: line-through; }
.cm-ic { font-family: var(--md-code-font, ui-monospace, monospace); font-size: .88em; color: var(--mint);
  background: color-mix(in srgb, var(--mint) 12%, transparent); border-radius: 5px; padding: .12em .1em; }
.cm-link { color: var(--blue); text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--blue) 45%, transparent); text-underline-offset: 3px; }
.cm-quote { border-left: 3px solid var(--lav); background: color-mix(in srgb, var(--lav) 7%, transparent); color: var(--dim); }
/* See-through, as the selection is drawn behind the lines: a solid background would hide it. */
.cm-codeblock, .cm-front { background: color-mix(in srgb, var(--fg) 6%, transparent); }
.cm-codeblock { font-family: var(--md-code-font, ui-monospace, monospace); font-size: calc(var(--md-size, 15px) * .87);
  line-height: 1.6; padding: 0 14px !important; border-left: 1px solid var(--line); border-right: 1px solid var(--line); }
.cm-codeblock.cm-tree { line-height: 1.2; }
.cm-codetop { border-top: 1px solid var(--line); border-radius: 8px 8px 0 0; }
.cm-codebottom { border-bottom: 1px solid var(--line); border-radius: 0 0 8px 8px; }
.cm-codefence { color: var(--dim); font-size: .8em; }
.cm-fnref { color: var(--lav); font-weight: 650; }
.cm-mark { background: color-mix(in srgb, var(--yellow) 28%, transparent); border-radius: 3px; }
.cm-listmark { color: var(--lav); }
.cm-table-line, .cm-html { font-family: var(--md-code-font, ui-monospace, monospace); font-size: .9em; }
.cm-html { color: var(--dim); }
.cm-front { font-family: var(--md-code-font, ui-monospace, monospace); font-size: .9em; color: var(--dim);
  border-left: 3px solid var(--yellow); padding-left: 12px !important; }
.empty { color: var(--dim); text-align: center; margin-top: 18vh; }
`
