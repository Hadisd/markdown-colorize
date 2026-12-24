// Runs the built worker.mjs (what Orca runs) over Orca's stand-in host, which refuses a method the
// manifest's capabilities do not allow. Run with `orca plugin test`; the logic is covered in
// tests/images.spec.ts (`npm test`).
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
// @ts-expect-error: the bundle has no types
import * as main from '../../worker.mjs'

/** A temporary folder, deleted when the tests end. */
const tempDir = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('finds the open file and reads the image next to it', async () => {
  const root = tempDir('md-colorize-worker-')
  mkdirSync(join(root, 'img'))
  writeFileSync(join(root, 'readme.md'), '# Hi\n\n![a](img/a.png)\n')
  writeFileSync(join(root, 'img', 'a.png'), 'png bytes')
  const host = mockHost({
    results: {
      'workspace.list': { workspaces: [{ id: 'w1', kind: 'folder', name: 'repo', path: root, branch: null, hostId: 'local' }], truncated: false },
      'workspace.readContext': null
    }
  })
  const worker = await mountWorker(main, { host })
  const { fingerprintText } = await import('../../editor/fingerprint')
  const text = '# Hi\n\n![a](img/a.png)\n'
  const where = (await worker.request('colorize.locate', { ...fingerprintText(text), bytes: text.length })) as { files: string[]; root: string }
  assert.deepEqual(where, { root, files: [join(root, 'readme.md')] })
  const image = (await worker.request('colorize.image', { src: 'img/a.png', ...where, offset: 0, etag: null })) as { status: string; data: string }
  assert.equal(image.status, 'data')
  assert.equal(Buffer.from(image.data, 'base64').toString(), 'png bytes')
  assert.deepEqual(host.refusals, [])
  await worker.deactivate()
})

test('opens a linked file, which the manifest must allow', async () => {
  const root = tempDir('md-colorize-worker-')
  writeFileSync(join(root, 'readme.md'), 'x')
  writeFileSync(join(root, 'setup.md'), 'y')
  const host = mockHost({
    results: {
      'workspace.list': { workspaces: [{ id: 'w1', kind: 'folder', name: 'repo', path: root, branch: null, hostId: 'local' }], truncated: false },
      'editor.open': { opened: true }
    }
  })
  const worker = await mountWorker(main, { host })
  assert.deepEqual(await worker.request('colorize.open', { href: './setup.md', files: [join(root, 'readme.md')], root }), { status: 'opened' })
  assert.deepEqual(host.refusals, [])
  await worker.deactivate()
})

test('saves a pasted image beside the open file', async () => {
  const root = tempDir('md-colorize-worker-')
  writeFileSync(join(root, 'readme.md'), 'x')
  const host = mockHost({
    results: { 'workspace.list': { workspaces: [{ id: 'w1', kind: 'folder', name: 'repo', path: root, branch: null, hostId: 'local' }], truncated: false } }
  })
  const worker = await mountWorker(main, { host })
  assert.deepEqual(await worker.request('colorize.saveImage', { id: 'a', size: 9, offset: 0, data: Buffer.from('png bytes').toString('base64') }), { status: 'more' })
  const saved = (await worker.request('colorize.saveImage', { id: 'a', size: 9, files: [join(root, 'readme.md')], root, name: 'a.png', dir: null })) as { status: string; src: string }
  assert.deepEqual([saved.status, saved.src], ['saved', 'images/a.png'])
  assert.equal(readFileSync(join(root, 'images', 'a.png'), 'utf8'), 'png bytes')
  assert.deepEqual(host.refusals, [])
  await worker.deactivate()
})

test('web images are off when the setting is off', async () => {
  const host = mockHost({ settings: { remoteImages: false }, results: { 'workspace.list': { workspaces: [], truncated: false }, 'workspace.readContext': null } })
  const worker = await mountWorker(main, { host })
  assert.deepEqual(await worker.request('colorize.image', { src: 'https://example.com/a.png', offset: 0 }), { status: 'missing' })
  await worker.deactivate()
})
