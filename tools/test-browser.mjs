// Serves the tests that need a real browser (scroll geometry, HTML parsing), one page each.
import { build } from 'esbuild'
import { createServer } from 'node:http'

const pages = ['readingPosition', 'editor', 'longPages']
const { outputFiles } = await build({
  entryPoints: pages.map((p) => `tests/${p}.browser.ts`), bundle: true, write: false, outdir: 'out', format: 'esm', target: 'es2022'
})
const server = createServer((req, res) => {
  const [, name, js] = /^\/(\w+)(\.js)?$/.exec(req.url) ?? []
  const at = pages.indexOf(name)
  res.statusCode = at < 0 ? 404 : 200
  res.setHeader('Content-Type', js ? 'text/javascript' : 'text/html')
  res.end(at < 0 ? '' : js ? outputFiles[at].contents : `<!doctype html><title>${name} regression tests</title><body><script type="module" src="/${name}.js"></script>`)
})
server.listen(Number(process.env.PORT ?? 0), '127.0.0.1', () => {
  for (const p of pages) console.log(`Open http://127.0.0.1:${server.address().port}/${p} in a browser; the page reports PASS or FAIL.`)
  console.log('Ctrl-C stops the server.')
})
