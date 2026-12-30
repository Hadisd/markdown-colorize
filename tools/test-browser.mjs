// Serves the tests that need a real browser (scroll geometry, HTML parsing), one page each, to open by hand.
// `npm run test:app` runs them on its own.
import { serve, TEST_PAGES } from './serve.mjs'

const { address } = await serve(Number(process.env.PORT ?? 0))
for (const name of TEST_PAGES) console.log(`Open ${address}/${name} in a browser; the page reports PASS or FAIL.`)
console.log('Ctrl-C stops the server.')
