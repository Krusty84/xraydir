import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { chmod, readdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test, { after } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createFixture, fakeClipboardIn, needsPermissions } from './helpers.js'

const CLI = fileURLToPath(new URL('../../dist/xraydir.js', import.meta.url))
const MOCK_GITHUB = fileURLToPath(new URL('./github-mock.js', import.meta.url))
const { version } = createRequire(import.meta.url)('../../package.json') as { version: string }
/** The file the CLI writes with `--save` for the fixture directory `root`. */
const defaultOutput = (root: string) => `${path.basename(root)}_structure_tree.md`

// A fake `pbcopy` comes first on PATH in every run, so no test can reach the real clipboard.
const CLIPBOARD_DIR = mkdtempSync(path.join(tmpdir(), 'xraydir-clipboard-'))
const CLIPBOARD = fakeClipboardIn(CLIPBOARD_DIR)
after(() => rmSync(CLIPBOARD_DIR, { recursive: true, force: true }))
const needsMacClipboard = process.platform === 'darwin' ? false : 'needs macOS: the fake clipboard is a pbcopy script'

/** Runs the built CLI with pipes, so it has no terminal. */
function xraydir(args: string[], cwd: string, env: Record<string, string> = {}) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...CLIPBOARD.env, GITHUB_TOKEN: '', ...env },
    timeout: 20_000,
  })
}

test('--help lists the options and exits 0', () => {
  const run = xraydir(['--help'], process.cwd())
  assert.equal(run.status, 0)
  for (const text of ['Usage:', '[source]', '--depth <n>', '--exclude <glob>', '--save', '--output <path>', '--ref <name>', '_structure_tree.md', 'node_modules/']) {
    assert.ok(run.stdout.includes(text), text)
  }
  assert.equal(run.stderr, '')
})

test('--version prints the version of package.json', () => {
  const run = xraydir(['--version'], process.cwd())
  assert.equal(run.status, 0)
  assert.equal(run.stdout, `${version}\n`)
})

test('without arguments it copies the tree to the clipboard and writes no file', { skip: needsMacClipboard }, async (t) => {
  const root = await createFixture(t, { 'src/a/b/c/leaf.ts': '', 'README.md': '' })
  const run = xraydir([], root)
  assert.equal(run.status, 0, run.stderr)
  assert.equal(run.stderr, '')
  assert.equal(run.stdout, '')
  // src is at level 1, a at 2, b at 3: b is the last directory whose children are counted.
  const copied = (await readFile(CLIPBOARD.capture, 'utf8')).split('\n')
  assert.equal(copied[0], '```text')
  assert.deepEqual(copied.filter((line) => /[├└]/.test(line)), ['├── src/', '│   └── a/', '│       └── b/ (1 more)', '└── README.md'])
  assert.deepEqual(await readdir(root), ['README.md', 'src'])
})

test('without a clipboard the tree is printed to stdout with a warning, and the exit code is 0', { skip: needsMacClipboard }, async (t) => {
  const root = await createFixture(t, { 'README.md': '' })
  // PATH has no `pbcopy`.
  const run = xraydir([], root, { PATH: root })
  assert.equal(run.status, 0, run.stderr)
  assert.ok(run.stdout.startsWith('```text\n'))
  assert.match(run.stderr, /^xraydir: Cannot copy to the clipboard \(/)
  assert.match(run.stderr, /The tree is printed to stdout instead\.\n$/)
  assert.deepEqual(await readdir(root), ['README.md'])
})

test('--save writes <root folder>_structure_tree.md into the current directory', async (t) => {
  const root = await createFixture(t, { 'README.md': '' })
  const run = xraydir(['--save'], root)
  assert.equal(run.status, 0, run.stderr)
  assert.equal(run.stdout, '')
  assert.equal(await readFile(path.join(root, defaultOutput(root)), 'utf8'), `\`\`\`text\n${path.basename(root)}/\n└── README.md\n\`\`\`\n`)
})

test('--output - writes the Markdown to stdout and no file', async (t) => {
  const root = await createFixture(t, { 'README.md': '' })
  const run = xraydir(['--output', '-'], root)
  assert.equal(run.status, 0, run.stderr)
  assert.ok(run.stdout.startsWith('```text\n'))
  assert.deepEqual(await readdir(root), ['README.md'])
})

test('the output file is not listed when the CLI runs again', async (t) => {
  const root = await createFixture(t, { 'README.md': '' })
  assert.equal(xraydir(['--save'], root).status, 0)
  assert.equal(xraydir(['--save'], root).status, 0)
  // The second run rewrites the output file. The old file existed during the scan and must not be in the tree.
  const document = await readFile(path.join(root, defaultOutput(root)), 'utf8')
  assert.match(document, /└── README\.md/)
  assert.doesNotMatch(document, /structure_tree\.md/)
})

test('--exclude repeats and --depth=N is accepted', async (t) => {
  const root = await createFixture(t, { 'a.test.ts': '', 'src/b.test.ts': '', 'src/index.ts': '', 'docs/x': '' })
  const run = xraydir(['--exclude', '*.test.ts', '--exclude', 'docs/', '--depth=1', '--output', '-'], root)
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(
    run.stdout.split('\n').filter((line) => /[├└]/.test(line)),
    ['└── src/ (1 more)'],
  )
})

test('invalid arguments exit with code 2 and a message on stderr', async (t) => {
  const root = await createFixture(t, { 'README.md': '' })
  const cases = [
    ['--depth', '-1'],
    ['--depth', 'abc'],
    ['--depth', '1.5'],
    ['--depth'],
    ['--unknown'],
    ['--no-interactive'],
    ['--save'],
    ['a', 'b'],
    [path.join(root, 'missing')],
    [path.join(root, 'README.md')],
    ['--ref', 'main'],
    ['https://gitlab.com/user/repo'],
    ['git@github.com:user/repo.git'],
    ['https://github.com/user/repo/tree/main'],
  ]
  for (const args of cases) {
    const run = xraydir(['--output', '-', ...args], root)
    assert.equal(run.status, 2, `${args.join(' ')}: ${run.stderr}`)
    assert.ok(run.stderr.startsWith('xraydir: '), args.join(' '))
  }
  assert.deepEqual(await readdir(root), ['README.md'])
})

test('an output file that cannot be written exits with code 1 and leaves nothing behind', async (t) => {
  const root = await createFixture(t, { 'README.md': '' })
  const run = xraydir(['--output', path.join(root, 'missing', 'out.md')], root)
  assert.equal(run.status, 1)
  assert.match(run.stderr, /xraydir: Cannot write/)
  assert.deepEqual(await readdir(root), ['README.md'])
})

test('an existing output file is replaced and no temporary file stays', async (t) => {
  const root = await createFixture(t, { 'README.md': '' })
  const output = path.join(root, defaultOutput(root))
  await writeFile(output, 'stale')
  const run = xraydir(['--save'], root)
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual((await readdir(root)).sort(), ['README.md', defaultOutput(root)])
  assert.doesNotMatch(await readFile(output, 'utf8'), /stale/)
})

test('warns about a directory it cannot read, and still exits 0', { skip: needsPermissions }, async (t) => {
  const root = await createFixture(t, { 'README.md': '', 'secret/x': '' })
  const secret = path.join(root, 'secret')
  await chmod(secret, 0o000)
  try {
    const run = xraydir(['--output', '-'], root)
    assert.equal(run.status, 0)
    assert.match(run.stderr, /xraydir: Cannot read directory secret \(EACCES\)/)
    assert.match(run.stdout, /secret\/ \(not readable\)/)
  } finally {
    await chmod(secret, 0o700)
  }
})

test('a root directory it cannot read exits with code 1 and a message', { skip: needsPermissions }, async (t) => {
  const root = await createFixture(t, { 'README.md': '' })
  await chmod(root, 0o000)
  try {
    const run = xraydir([root, '--output', '-'], process.cwd())
    assert.equal(run.status, 1)
    assert.equal(run.stderr, `xraydir: Cannot read directory ${root} (EACCES)\n`)
  } finally {
    await chmod(root, 0o700)
  }
})

test('scans a GitHub URL end to end against mocked API responses, with the token', async (t) => {
  const root = await createFixture(t, {})
  // No --ref: the CLI first asks for the default branch. The mock answers 500 unless the token arrives.
  const run = xraydir(['https://github.com/o/r.git', '--depth', '1', '--output', '-'], root, {
    GITHUB_TOKEN: 'secret-token',
    NODE_OPTIONS: `--import=${pathToFileURL(MOCK_GITHUB).href}`,
  })
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stdout, /├── src\/ \(2 more\)/)
  assert.deepEqual(await readdir(root), [])
})

test('a GitHub report is named <repository>_<branch>_structure_tree.md, and a slash in the ref becomes an underscore', async (t) => {
  const root = await createFixture(t, {})
  const mock = { GITHUB_TOKEN: 'secret-token', NODE_OPTIONS: `--import=${pathToFileURL(MOCK_GITHUB).href}` }
  assert.equal(xraydir(['https://github.com/o/r', '--save'], root, mock).status, 0)
  assert.equal(xraydir(['https://github.com/o/r', '--save', '--ref', 'release/1.0'], root, mock).status, 0)
  assert.deepEqual((await readdir(root)).sort(), ['r_main_structure_tree.md', 'r_release_1.0_structure_tree.md'])
  assert.match(await readFile(path.join(root, 'r_main_structure_tree.md'), 'utf8'), /^```text\no\/r\/\n/)
})
