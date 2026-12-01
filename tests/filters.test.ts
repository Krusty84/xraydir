import assert from 'node:assert/strict'
import path from 'node:path'
import test from 'node:test'
import { compareEntries, DEFAULT_EXCLUDES } from '../src/core/filters.js'
import { joinRel, relativeInside } from '../src/utils/paths.js'

test('compareEntries puts directories first, then lower-cased names, then exact names', () => {
  const sorted = [
    { type: 'file', name: 'z.txt' },
    { type: 'directory', name: 'Beta' },
    { type: 'file', name: 'A.txt' },
    { type: 'file', name: 'a.txt' },
    { type: 'directory', name: 'alpha' },
  ].sort(compareEntries)
  // 'A.txt' and 'a.txt' differ in case only, so the exact name decides: upper case first.
  assert.deepEqual(
    sorted.map((entry) => entry.name),
    ['alpha', 'Beta', 'A.txt', 'a.txt', 'z.txt'],
  )
})

test('the default exclusions are the ones from the specification', () => {
  assert.deepEqual(DEFAULT_EXCLUDES, [
    '.git/',
    'node_modules/',
    'dist/',
    'build/',
    'coverage/',
    '.next/',
    '.cache/',
    '__pycache__/',
    '.venv/',
  ])
})

test('joinRel keeps the root empty and always uses slashes', () => {
  assert.equal(joinRel('', 'a'), 'a')
  assert.equal(joinRel('a', 'b'), 'a/b')
  assert.equal(joinRel('a', ''), 'a/')
})

test('relativeInside gives a slash-separated path inside the root, or null', () => {
  const root = path.resolve('/projects/app')
  assert.equal(relativeInside(root, path.resolve('/projects/app/xraydir.md')), 'xraydir.md')
  assert.equal(relativeInside(root, path.resolve('/projects/app/docs/xraydir.md')), 'docs/xraydir.md')
  assert.equal(relativeInside(root, root), null)
  assert.equal(relativeInside(root, path.resolve('/projects/app-other/x.md')), null)
  assert.equal(relativeInside(root, path.resolve('/projects/x.md')), null)
})
