// Pasting and dropping images: what the frame sends (editor/addImages.ts) and what the worker writes
// (src/worker/save.ts). Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { namesFor, PART_BYTES, pastedImages, sendParts, usualFolder } from '../editor/addImages.ts'
import { createImageLoader } from '../editor/images.ts'
import { createSender } from '../editor/sender.ts'
import { createImageService } from '../src/worker/main.ts'
import { MAX_SAVED_BYTES, safeName, type SaveAnswer } from '../src/worker/save.ts'

const file = (name: string, type = 'image/png') => ({ name, type }) as File

test('a paste is for its images, unless it is text with a picture of it', () => {
  const png = file('image.png')
  const unnamed = file('')
  assert.deepEqual(pastedImages('', [png]), [png])
  assert.deepEqual(pastedImages('', [unnamed]), [unnamed])
  assert.deepEqual(pastedImages('a\tb\n1\t2', [png]), []) // spreadsheet cells
  assert.deepEqual(pastedImages('a\tb\n1\t2', [unnamed]), []) // unnamed clipboard image beside text must not hijack paste
  assert.deepEqual(pastedImages('/home/me/a.png\n/home/me/b.png\n', [file('a.png'), file('b.png')]).length, 2)
  assert.deepEqual(pastedImages('', [file('a.txt', 'text/plain')]), [])
  assert.deepEqual(pastedImages('hello', []), [])
})

test('names: a copied picture gets the time, a file keeps its own', () => {
  const at = new Date(2026, 11, 3, 4, 5, 6)
  assert.deepEqual(namesFor(file('image.png'), at), { name: 'image-20261203-040506.png', alt: '' })
  assert.deepEqual(namesFor(file('My_plan [v2]|x.jpeg', 'image/jpeg'), at), { name: 'My_plan [v2]|x.jpeg', alt: 'My plan v2 x' })
  assert.equal(namesFor(file('scan.tiff', 'image/tiff'), at), null)
  assert.deepEqual(safeName('../../a b (1).PNG'), { base: 'a-b-1', ext: '.png' })
  assert.deepEqual(safeName('그림 1.png'), { base: '그림-1', ext: '.png' })
  assert.deepEqual(safeName('???.png'), { base: 'image', ext: '.png' })
  assert.equal(safeName('run.sh'), null)
})

test('the folder most images of the document are in', () => {
  assert.equal(usualFolder([]), null)
  assert.equal(usualFolder(['https://x.org/i/a.png', '/docs/a.png', 'data:image/png;base64,AA']), null)
  assert.equal(usualFolder(['a.png']), '')
  assert.equal(usualFolder(['img/a.png', 'my%20pics/b.png', 'my%20pics/c.png?x#y']), 'my pics')
})

const setup = () => {
  const base = mkdtempSync(join(tmpdir(), 'md-colorize-save-'))
  process.on('exit', () => rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'repo')
  mkdirSync(join(root, 'docs'), { recursive: true })
  mkdirSync(join(root, '.git'))
  mkdirSync(join(base, 'outside'))
  const doc = join(root, 'docs', 'a.md')
  writeFileSync(doc, '# A\n')
  const host = { call: async () => ({ workspaces: [{ id: 'w', path: root, hostId: 'local' }] }) }
  const service = createImageService({ host, remoteAllowed: async () => false })
  let n = 0
  const save = async (bytes: Buffer, name: string, dir: string | null = null, files = [doc]): Promise<SaveAnswer> => {
    const id = String(n++)
    await sendParts((_, input) => service.saveImage(input), id, bytes)
    const answer = await service.saveImage({ files, root, id, name, dir, size: bytes.length })
    if (answer.status !== 'saved') return answer
    assert.match(answer.etag, /^[\d.]+-\d+$/)
    return { status: 'saved', src: answer.src } as SaveAnswer
  }
  return { base, root, doc, service, save }
}

test('saves in a new images folder, whole, and never overwrites', async () => {
  const { root, save } = setup()
  const big = Buffer.from(Array.from({ length: 200_001 }, (_, i) => (i * 7) & 255))
  assert.deepEqual(await save(big, 'shot one.png'), { status: 'saved', src: 'images/shot-one.png' })
  assert.ok(readFileSync(join(root, 'docs/images/shot-one.png')).equals(big))
  assert.deepEqual(await save(Buffer.from('other'), 'shot one.png'), { status: 'saved', src: 'images/shot-one-1.png' })
  assert.deepEqual(await save(big, 'shot one.png'), { status: 'saved', src: 'images/shot-one.png' }) // the same picture again
  assert.ok(readFileSync(join(root, 'docs/images/shot-one.png')).equals(big))
  assert.equal(readdirSync(join(root, 'docs/images')).length, 2)
})

test('uses the folder asked for, or one that is there', async () => {
  const { root, save } = setup()
  mkdirSync(join(root, 'docs', 'assets'))
  mkdirSync(join(root, 'my pics (1)'))
  assert.deepEqual(await save(Buffer.from('x'), 'a.png', '../my pics (1)'), { status: 'saved', src: '../my%20pics%20%281%29/a.png' })
  assert.deepEqual(await save(Buffer.from('x'), 'a.png', ''), { status: 'saved', src: 'a.png' })
  assert.deepEqual(await save(Buffer.from('x'), 'a.png', 'gone'), { status: 'saved', src: 'assets/a.png' })
})

test('writes nothing outside the workspace, in .git or through a link', async () => {
  const { base, root, save } = setup()
  symlinkSync(join(base, 'outside'), join(root, 'docs', 'out'))
  for (const dir of ['../../outside', 'out', '../.git', join(base, 'outside')]) {
    assert.deepEqual(await save(Buffer.from('x'), 'a.png', dir), { status: 'saved', src: 'images/a.png' }, dir)
  }
  assert.deepEqual(readdirSync(join(base, 'outside')), [])
  assert.deepEqual(readdirSync(join(root, '.git')), [])
  // A name that is a link out is not followed either.
  symlinkSync(join(base, 'outside', 'b.png'), join(root, 'docs', 'images', 'b.png'))
  assert.deepEqual(await save(Buffer.from('x'), 'b.png'), { status: 'saved', src: 'images/b-1.png' })
  assert.ok(!existsSync(join(base, 'outside', 'b.png')))
  const outside = join(base, 'outside', 'o.md')
  writeFileSync(outside, 'x')
  assert.deepEqual(await save(Buffer.from('x'), 'a.png', null, [outside]), { status: 'failed', reason: 'unknown' })
})

test('refuses what it cannot place or read', async () => {
  const { root, doc, service, save } = setup()
  writeFileSync(join(root, 'b.md'), '# A\n')
  assert.deepEqual(await save(Buffer.from('x'), 'a.png', null, []), { status: 'failed', reason: 'unknown' })
  assert.deepEqual(await save(Buffer.from('x'), 'a.png', null, [doc, join(root, 'b.md')]), { status: 'failed', reason: 'copies' })
  assert.deepEqual(await save(Buffer.from('x'), 'a.sh'), { status: 'failed', reason: 'image' })
  const part = { id: 'p', size: 6, data: Buffer.from('abc').toString('base64') }
  const write = { id: 'p', size: 6, files: [doc], root, name: 'a.png', dir: null }
  assert.deepEqual(await service.saveImage({ ...part, size: MAX_SAVED_BYTES + 1, offset: 0 }), { status: 'failed', reason: 'image' })
  assert.deepEqual(await service.saveImage({ ...part, offset: 4 }), { status: 'failed', reason: 'write' }) // too long
  assert.deepEqual(await service.saveImage(write), { status: 'failed', reason: 'write' }) // never begun
  assert.deepEqual(await service.saveImage({ ...part, offset: 3 }), { status: 'more' })
  assert.deepEqual(await service.saveImage(write), { status: 'failed', reason: 'write' }) // the first part is missing
  assert.ok(!existsSync(join(root, 'docs', 'images')))
  // Parts in any order make the same file.
  await service.saveImage({ ...part, offset: 3, data: Buffer.from('def').toString('base64') })
  await service.saveImage({ ...part, offset: 0 })
  assert.equal((await service.saveImage(write)).status, 'saved')
  assert.equal(readFileSync(join(root, 'docs', 'images', 'a.png'), 'utf8'), 'abcdef')
})

test('messages stay within the budget Orca allows, and a refused one is sent again', async () => {
  let clock = 0
  const wait = async (ms: number): Promise<void> => { clock += ms }
  // Orca's own rule: 120 messages in any 10 seconds, and 64 KB each.
  const admitted: number[] = []
  let refuse = 2
  const orca = async (_: string, input: Record<string, unknown>): Promise<unknown> => {
    assert.ok(JSON.stringify(input).length < 65_536 - 1000)
    if (refuse-- > 0) throw Object.assign(new Error('x'), { code: 'rate_limited' })
    assert.ok(admitted.filter((t) => t > clock - 10_000).length < 120)
    admitted.push(clock)
    return { status: 'more' }
  }
  const send = createSender(orca, { now: () => clock, wait })
  await sendParts(send, crypto.randomUUID(), new Uint8Array(MAX_SAVED_BYTES))
  assert.equal(admitted.length, Math.ceil(MAX_SAVED_BYTES / PART_BYTES))
  await assert.rejects(createSender(async () => { throw new Error('gone') }, { wait })('x', {}), /gone/)
})

test('a saved picture is shown from memory, also when its Markdown comes later', async () => {
  let asked = 0
  let urls = 0
  const loader = createImageLoader({ request: async () => { asked++; return { status: 'missing' } }, text: () => '', createUrl: () => `blob:${++urls}`, revokeUrl: () => {} })
  loader.retain(['other.png'])
  loader.remember('images/a.png', '1-1', new Blob(['x'], { type: 'image/png' }), new Uint8Array(1))
  loader.retain(['other.png']) // another block was drawn meanwhile
  loader.retain(['images/a.png'])
  assert.equal(await loader.load('images/a.png'), 'blob:1')
  assert.equal(asked, 0)
  loader.retain([]) // gone from the page: gone from memory
  assert.equal(loader.cached('images/a.png'), null)
})
