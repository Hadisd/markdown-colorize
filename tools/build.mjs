// 1. Bundles what the editor needs from npm into ES modules it imports, as a frame has no node_modules.
// 2. Bundles the worker (src/worker/main.ts) into worker.mjs, which Orca runs in Node.js. It is not
//    minified, so what it does with files and the network can be read in the file Orca runs.
// 3. Writes KaTeX's stylesheet with its fonts inlined as data: URIs, because a plugin frame has
//    no network and this avoids depending on how relative font URLs resolve.
import { build } from 'esbuild'
import { readFileSync, writeFileSync } from 'node:fs'

const bundles = [
  ['src/render.ts', 'editor/vendor/render.js'],
  ['src/live.ts', 'editor/vendor/live.js'], // the block editor (CodeMirror)
  ['src/sync.ts', 'editor/vendor/sync.js'], // merging and comparing texts (jsdiff)
  ['src/mermaid.ts', 'editor/vendor/mermaid.js']
]
for (const [entry, outfile] of bundles) {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'esm',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    logLevel: 'info'
  })
}

await build({
  entryPoints: ['src/worker/main.ts'],
  outfile: 'worker.mjs',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20',
  banner: { js: '// Markdown Colorize worker, built from src/worker by tools/build.mjs. Do not edit.' },
  logLevel: 'info'
})

const dist = 'node_modules/katex/dist'
let css = readFileSync(`${dist}/katex.min.css`, 'utf8')
// Each @font-face lists woff2, woff and ttf; keep only the woff2 source, as a data: URI.
css = css.replace(/src:\s*url\(fonts\/([^)]+?)\.woff2\)[^;}]*/g, (_all, name) => {
  const data = readFileSync(`${dist}/fonts/${name}.woff2`).toString('base64')
  return `src:url(data:font/woff2;base64,${data}) format("woff2")`
})
if (/url\(fonts\//.test(css)) {
  throw new Error('a KaTeX font URL was left in the stylesheet')
}
writeFileSync('editor/vendor/katex-css.js', `export default ${JSON.stringify(css)}\n`)
console.log(`editor/vendor/katex-css.js  ${(css.length / 1024).toFixed(0)}kb`)
