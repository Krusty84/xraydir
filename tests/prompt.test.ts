import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { promptDepth } from '../src/core/prompt.js'

/** Answers the prompt with `typed`, written as one piece. Returns the answer and what was printed. */
async function answer(typed: string, fallback = 3) {
  const stdin = new PassThrough()
  const stdout = Object.assign(new PassThrough(), { isTTY: true }) // makes readline treat the streams as a terminal
  let printed = ''
  stdout.on('data', (chunk) => {
    printed += chunk
  })
  const answer = promptDepth(stdin, stdout, fallback)
  stdin.write(typed)
  return { answer: await answer, printed }
}

const options = { timeout: 5000 }

test('accepts a non-negative integer', options, async () => {
  assert.equal((await answer('2\n')).answer, 2)
  assert.equal((await answer(' 0 \n')).answer, 0)
})

test('an empty answer selects the default', options, async () => {
  assert.equal((await answer('\n')).answer, 3)
  assert.equal((await answer('\n', 7)).answer, 7)
})

test('an invalid answer is refused, and the next answer is used', options, async () => {
  const pasted = await answer('x\n5\n')
  assert.equal(pasted.answer, 5)
  assert.ok(pasted.printed.includes('? Depth must be a non-negative integer.'))
  assert.equal((await answer('-1\n0\n')).answer, 0)
  assert.equal((await answer('1.5\n1\n')).answer, 1)
})

test('Ctrl+C cancels', options, async () => {
  assert.equal((await answer('\x03')).answer, null)
})

test('Ctrl+D, or the end of the input, cancels', options, async () => {
  assert.equal((await answer('\x04')).answer, null)
  const input = new PassThrough()
  const pending = promptDepth(input, new PassThrough(), 3)
  input.end()
  assert.equal(await pending, null)
})
