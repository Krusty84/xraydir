import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { open, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createFixture, fakeClipboardIn } from './helpers.js'

const CLI = fileURLToPath(new URL('../../dist/xraydir.js', import.meta.url))

const hasCommands =
  process.platform !== 'win32' && spawnSync('sh', ['-c', 'command -v script && command -v mkfifo'], { encoding: 'utf8' }).status === 0
const needsMacClipboard = process.platform !== 'darwin' ? 'needs macOS: the fake clipboard is a pbcopy script' : false
const options = { skip: !hasCommands ? 'needs the POSIX commands `script` and `mkfifo`' : needsMacClipboard, timeout: 15_000 }

const plain = (text: string): string => text.replace(/\r/g, '').replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')

/**
 * Runs the CLI inside a pseudo-terminal and sends it no input.
 * Input would go through a FIFO and `cat`: it is never delivered before it is wanted,
 * and `script` gets the anonymous pipe that macOS requires.
 */
async function inTerminal(t: TestContext, args: string[]): Promise<{ status: number | null; output: string; cwd: string; copied: string }> {
  const cwd = await createFixture(t, { 'README.md': '' })
  const files = await createFixture(t, {})
  const clipboard = fakeClipboardIn(files)
  const fifo = path.join(files, 'terminal-in')
  const log = path.join(files, 'terminal-out')
  spawnSync('mkfifo', [fifo])

  const terminal = spawn(
    'sh',
    ['-c', 'cat <"$XRAYDIR_IN" | exec script -q /dev/null "$0" "$@" >"$XRAYDIR_OUT" 2>&1', process.execPath, CLI, ...args],
    { cwd, stdio: 'ignore', env: { ...process.env, ...clipboard.env, XRAYDIR_IN: fifo, XRAYDIR_OUT: log, GITHUB_TOKEN: '' } },
  )
  t.after(() => terminal.kill())
  const exited = new Promise<number | null>((resolve) => terminal.on('exit', resolve))

  const keyboard = await open(fifo, 'w')
  // The pipe stays open and empty: the CLI must reach "Scanning project..." with no answer from anyone.
  for (let poll = 0; poll < 200; poll++) {
    const output = plain(await readFile(log, 'utf8').catch(() => ''))
    if (/Scanning project/.test(output) || terminal.exitCode !== null) break
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  // The shell waits for `cat`, and `cat` waits for the pipe to close.
  keyboard.close()

  return { status: await exited, output: plain(await readFile(log, 'utf8')), cwd, copied: await readFile(clipboard.capture, 'utf8') }
}

test('in a terminal without arguments it asks nothing and copies the tree to the clipboard', options, async (t) => {
  const run = await inTerminal(t, [])
  const root = path.basename(run.cwd)
  assert.equal(run.status, 0, run.output)
  assert.match(run.output, /Scanning project\.\.\./)
  assert.doesNotMatch(run.output, /\?/)
  assert.ok(run.output.includes('✓ Copied to the clipboard'), run.output)
  assert.deepEqual(await readdir(run.cwd), ['README.md'])
  assert.equal(run.copied, `\`\`\`text\n${root}/\n└── README.md\n\`\`\`\n`)
})
