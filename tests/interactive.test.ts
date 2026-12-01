import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { open, readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { createFixture } from './helpers.js'

const CLI = fileURLToPath(new URL('../../dist/xraydir.js', import.meta.url))

const hasCommands =
  process.platform !== 'win32' && spawnSync('sh', ['-c', 'command -v script && command -v mkfifo'], { encoding: 'utf8' }).status === 0
const needsPty = hasCommands ? false : 'needs the POSIX commands `script` and `mkfifo`'
const options = { skip: needsPty, timeout: 15_000 }

const plain = (text: string): string => text.replace(/\r/g, '').replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')

/**
 * Runs the CLI inside a pseudo-terminal. When the depth prompt appears, `typed` is sent to it.
 * Input goes through a FIFO and `cat`: it is never delivered before the prompt is on screen,
 * and `script` gets the anonymous pipe that macOS requires.
 */
async function inTerminal(t: TestContext, typed: string, args: string[]): Promise<{ status: number | null; output: string; cwd: string }> {
  const cwd = await createFixture(t, { 'README.md': '' })
  const fifo = path.join(cwd, 'terminal-in')
  const log = path.join(cwd, 'terminal-out')
  spawnSync('mkfifo', [fifo])

  const terminal = spawn(
    'sh',
    ['-c', 'cat <"$XRAYDIR_IN" | exec script -q /dev/null "$0" "$@" >"$XRAYDIR_OUT" 2>&1', process.execPath, CLI, ...args],
    { cwd, stdio: 'ignore', env: { ...process.env, XRAYDIR_IN: fifo, XRAYDIR_OUT: log, GITHUB_TOKEN: '' } },
  )
  t.after(() => terminal.kill())
  const exited = new Promise<number | null>((resolve) => terminal.on('exit', resolve))

  const keyboard = await open(fifo, 'w')
  // Without a prompt the CLI goes straight to "Scanning project..."; with one, it waits for input.
  for (let poll = 0; poll < 200; poll++) {
    const output = plain(await readFile(log, 'utf8').catch(() => ''))
    if (/\? Directory depth|Scanning project/.test(output) || terminal.exitCode !== null) break
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  keyboard.write(typed)
  keyboard.close()

  return { status: await exited, output: plain(await readFile(log, 'utf8')), cwd }
}

test('asks for the depth in a terminal and uses the answer', options, async (t) => {
  const run = await inTerminal(t, '2\r', [])
  assert.equal(run.status, 0, run.output)
  assert.ok(run.output.includes('? Directory depth (default 3): 2'), run.output)
  assert.match(await readFile(path.join(run.cwd, 'xraydir.md'), 'utf8'), /- Maximum depth: 2/)
})

test('an empty answer selects the default depth', options, async (t) => {
  const run = await inTerminal(t, '\r', ['--output', '-'])
  assert.equal(run.status, 0, run.output)
  assert.match(run.output, /- Maximum depth: 3/)
})

test('an invalid answer is asked again, also when both lines are pasted at once', options, async (t) => {
  const run = await inTerminal(t, 'x\r5\r', ['--output', '-'])
  assert.equal(run.status, 0, run.output)
  assert.match(run.output, /\? Depth must be a non-negative integer\./)
  assert.match(run.output, /- Maximum depth: 5/)
})

test('does not ask for a depth that is given', options, async (t) => {
  const run = await inTerminal(t, '', ['--depth', '1', '--output', '-'])
  assert.equal(run.status, 0, run.output)
  assert.doesNotMatch(run.output, /\? Directory depth/)
  assert.match(run.output, /- Maximum depth: 1/)
})

test('--no-interactive disables the prompt in a terminal', options, async (t) => {
  const run = await inTerminal(t, '', ['--no-interactive', '--output', '-'])
  assert.equal(run.status, 0, run.output)
  assert.doesNotMatch(run.output, /\? Directory depth/)
  assert.match(run.output, /- Maximum depth: 3/)
})

test('Ctrl+C cancels with exit code 130 and writes nothing', options, async (t) => {
  const run = await inTerminal(t, '\x03', [])
  assert.equal(run.status, 130, run.output)
  assert.deepEqual((await readdir(run.cwd)).sort(), ['README.md', 'terminal-in', 'terminal-out'])
})

test('Ctrl+D cancels with exit code 130', options, async (t) => {
  const run = await inTerminal(t, '\x04', [])
  assert.equal(run.status, 130, run.output)
})
