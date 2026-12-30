// Bundles what the tests in a browser need and serves it: a page for each tests/*.browser.ts, and the editor itself.
import { build } from 'esbuild'
import { createServer } from 'node:http'
import { basename } from 'node:path'

export const TEST_PAGES = ['readingPosition', 'editor', 'longPages']
const TYPES = { js: 'text/javascript', html: 'text/html' }

/** Gives the server's address and `pages`, more pages by their path. */
export async function serve(port = 0) {
  const options = { bundle: true, write: false, outdir: 'out', format: 'esm', target: 'es2022', logLevel: 'error' }
  const bundles = await Promise.all([
    build({ ...options, entryPoints: TEST_PAGES.map((name) => `tests/${name}.browser.ts`) }),
    build({ ...options, entryPoints: ['editor/main.ts'], splitting: true })
  ])
  const files = new Map(bundles.flatMap(({ outputFiles }) => outputFiles.map((file) => [`/${basename(file.path)}`, file.contents])))
  for (const name of TEST_PAGES) {
    files.set(`/${name}`, `<!doctype html><title>${name} regression tests</title><body><script type="module" src="/${name}.browser.js"></script>`)
  }
  const pages = new Map()
  const server = createServer((request, response) => {
    const body = pages.get(request.url) ?? files.get(request.url)
    response.statusCode = body === undefined ? 404 : 200
    response.setHeader('Content-Type', request.url.endsWith('.js') ? TYPES.js : TYPES.html)
    response.end(body)
  })
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  return { address: `http://127.0.0.1:${server.address().port}`, pages, close: () => server.close() }
}
