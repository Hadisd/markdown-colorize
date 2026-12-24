// Links to other files: which file a link names, and that nothing outside a workspace is opened.
// Run with `npm test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createImageService } from '../src/worker/main.ts'

/** A temporary folder, deleted when the tests end. */
const tempDir = (prefix: string): string => {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const setup = () => {
  const base = tempDir('md-colorize-links-')
  const root = join(base, 'repo')
  for (const dir of ['docs/guide', 'docs/site', '.git', 'packages/app']) mkdirSync(join(root, dir), { recursive: true })
  mkdirSync(join(base, 'outside'))
  for (const file of ['README.md', 'LICENSE', 'docs/setup.md', 'docs/a b.md', 'docs/main.ts', 'docs/guide/README.md', 'docs/site/index.mdx', '.git/config', 'packages/app/notes.md']) {
    writeFileSync(join(root, file), file)
  }
  writeFileSync(join(base, 'outside', 'secret.md'), 'secret')
  symlinkSync(join(base, 'outside', 'secret.md'), join(root, 'docs', 'sneaky.md'))
  symlinkSync(join(root, 'LICENSE'), join(root, 'docs', 'licence'))
  const opened: unknown[] = []
  let refuse = false
  const service = createImageService({
    host: {
      call: async (method, params) => {
        if (method === 'workspace.list') {
          return { workspaces: [
            { id: 'w', path: root, hostId: 'local' }, { id: 'app', path: join(root, 'packages', 'app'), hostId: 'local' },
            { id: 'far', path: join(base, 'outside'), hostId: 'ssh-1' }
          ] }
        }
        if (method !== 'editor.open') return null
        if (refuse) throw new Error('unavailable')
        opened.push(params)
        return { opened: true }
      }
    },
    remoteAllowed: async () => false
  })
  const from = { files: [join(root, 'docs', 'start.md')], root }
  return { base, root, opened, from, service, refuse: () => (refuse = true) }
}

test('opens the file a link names, by its path in the workspace', async () => {
  const { opened, from, service, root } = setup()
  const links: [string, string][] = [
    ['./setup.md', 'docs/setup.md'], ['setup.md#install', 'docs/setup.md'], ['../LICENSE', 'LICENSE'], ['/README.md', 'README.md'],
    ['a%20b.md', 'docs/a b.md'], ['<a b.md>', 'docs/a b.md'], ['main.ts', 'docs/main.ts'], ['setup', 'docs/setup.md'],
    ['guide', 'docs/guide/README.md'], ['./guide/', 'docs/guide/README.md'], ['site/', 'docs/site/index.mdx'], ['licence', 'docs/licence'],
    [join(root, 'LICENSE'), 'LICENSE']
  ]
  for (const [href, path] of links) {
    assert.deepEqual(await service.open({ href, ...from }), { status: 'opened' }, href)
    assert.deepEqual(opened.pop(), { workspaceId: 'w', path }, href)
  }
})

test('never opens what is outside a workspace, in .git, or behind a link that leads out', async () => {
  const { base, opened, from, service } = setup()
  for (const href of ['../../outside/secret.md', join(base, 'outside', 'secret.md'), 'sneaky.md', '../.git/config', '/etc/passwd', 'file:///etc/passwd',
    'javascript:alert(1)', 'nope.md', '', '?x=1', '../..']) {
    assert.deepEqual(await service.open({ href, ...from }), { status: 'missing' }, href)
  }
  // Paths the frame sends are not trusted either.
  assert.deepEqual(await service.open({ href: 'secret.md', files: [join(base, 'outside', 'x.md')], root: join(base, 'outside') }), { status: 'missing' })
  assert.deepEqual(await service.open(null), { status: 'missing' })
  assert.deepEqual(opened, [])
})

test('says when the link is to the document itself, and when Orca refuses', async () => {
  const { root, service, refuse } = setup()
  const from = { files: [join(root, 'docs', 'setup.md')], root }
  assert.deepEqual(await service.open({ href: './setup.md#install', ...from }), { status: 'same' })
  refuse()
  assert.deepEqual(await service.open({ href: '../LICENSE', ...from }), { status: 'failed' })
})

test('a document whose file is unknown: the workspace file with that ending', async () => {
  const { root, service, opened } = setup()
  assert.deepEqual(await service.open({ href: './docs/setup.md', files: [], root }), { status: 'opened' })
  assert.deepEqual(await service.open({ href: 'guide/', files: [], root }), { status: 'opened' })
  assert.deepEqual(opened, [{ workspaceId: 'w', path: 'docs/setup.md' }, { workspaceId: 'w', path: 'docs/guide/README.md' }])
})

test('a file in a workspace inside another opens in the document\'s own workspace', async () => {
  const { root, service, opened } = setup()
  await service.open({ href: '../packages/app/notes.md', files: [join(root, 'docs', 'start.md')], root })
  await service.open({ href: 'notes.md', files: [join(root, 'packages', 'app', 'x.md')], root: join(root, 'packages', 'app') })
  assert.deepEqual(opened, [{ workspaceId: 'w', path: 'packages/app/notes.md' }, { workspaceId: 'app', path: 'notes.md' }])
})
