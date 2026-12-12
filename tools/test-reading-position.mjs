import { build } from 'esbuild'
import { createServer } from 'node:http'

const { outputFiles } = await build({
  entryPoints: ['tests/readingPosition.browser.ts'], bundle: true, write: false, format: 'esm', target: 'es2022'
})
const server = createServer((req, res) => {
  res.setHeader('Content-Type', req.url === '/test.js' ? 'text/javascript' : 'text/html')
  res.end(req.url === '/test.js' ? outputFiles[0].contents : '<!doctype html><title>Reading position regression tests</title><script type="module" src="/test.js"></script>')
})
server.listen(0, '127.0.0.1', () => {
  console.log(`Open http://127.0.0.1:${server.address().port} in a browser; the page reports PASS or FAIL. Ctrl-C stops the server.`)
})
