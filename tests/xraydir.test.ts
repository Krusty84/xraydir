import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmod, readdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createFixture, needsPermissions } from './helpers.js'

const CLI = fileURLToPath(new URL('../../dist/xraydir.js', import.meta.url))
const MOCK_GITHUB = fileURLToPath(new URL('./github-mock.js', import.meta.url))
const { version } = createRequire(import.meta.url)('../../package.json') as { version: string }

/** Runs the built CLI with pipes, so it has no terminal and must not prompt. */
function xraydir(args: string[], cwd: string, env: Record<string, string> = {}) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_TOKEN: '', ...env },
    timeout: 20_000,
  })
}

test('--help lists the options and exits 0', () => {
  const run = xraydir(['--help'], process.cwd())
  assert.equal(run.status, 0)
  for (const text of ['Usage:', '[source]', '--depth <n>', '--exclude <glob>', '--output <path>', '--ref <name>', '--no-interactive', 'node_modules/']) {
    assert.ok(run.stdout.includes(text), text)
  }
  assert.equal(run.stderr, '')
})

test('--version prints the version of package.json', () => {
  const run = xraydir(['--version'], process.cwd())
  assert.equal(run.status, 0)
  assert.equal(run.stdout, `${version}\n`)
})

test('without a terminal it does not prompt, uses depth 3, and writes xraydir.md', async (t) => {
  const root = await createFixture(t, { 'src/index.ts': '', 'README.md': '' })
  const run = xraydir([], root)
  assert.equal(run.status, 0, run.stderr)
  assert.equal(run.stderr, '')
  const document = await readFile(path.join(root, 'xraydir.md'), 'utf8')
  assert.match(document, /- Maximum depth: 3\n/)
  assert.match(document, /└── README\.md/)
})

test('--output - writes the Markdown to stdout and no file', async (t) => {
  const root = await createFixture(t, { 'README.md': '' })
  const run = xraydir(['--output', '-'], root)
  assert.equal(run.status, 0, run.stderr)
  assert.ok(run.stdout.startsWith('# Project Structure\n'))
  assert.deepEqual(await readdir(root), ['README.md'])
})

test('the output file is not listed when the CLI runs again', async (t) => {
  const root = await createFixture(t, { 'README.md': '' })
  assert.equal(xraydir([], root).status, 0)
  assert.equal(xraydir([], root).status, 0)
  // The second run rewrites xraydir.md. The old file existed during the scan and must not be in the tree.
  const document = await readFile(path.join(root, 'xraydir.md'), 'utf8')
  assert.match(document, /└── README\.md/)
  assert.doesNotMatch(document, /xraydir\.md/)
})

test('--exclude repeats and --depth=N is accepted', async (t) => {
  const root = await createFixture(t, { 'a.test.ts': '', 'src/b.test.ts': '', 'src/index.ts': '', 'docs/x': '' })
  const run = xraydir(['--exclude', '*.test.ts', '--exclude', 'docs/', '--depth=1', '--output', '-'], root)
  assert.equal(run.status, 0, run.stderr)
  assert.match(run.stdout, /- Maximum depth: 1\n/)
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
  const root = await createFixture(t, { 'README.md': '', 'xraydir.md': 'stale' })
  const run = xraydir([], root)
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual((await readdir(root)).sort(), ['README.md', 'xraydir.md'])
  assert.doesNotMatch(await readFile(path.join(root, 'xraydir.md'), 'utf8'), /stale/)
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
  assert.match(run.stdout, /- Project: o\/r\n- Type: GitHub repository\n- Ref: main\n/)
  assert.match(run.stdout, /├── src\/ \(2 more\)/)
  assert.deepEqual(await readdir(root), [])
})
