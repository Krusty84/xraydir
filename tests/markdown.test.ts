import assert from 'node:assert/strict'
import test from 'node:test'
import { countNodes, escapeMarkdown, renderMarkdown, renderTree } from '../src/core/markdown.js'
import type { DirectoryNode, FileNode, ProjectTree, TreeNode } from '../src/core/types.js'

const FENCE = '```'
const file = (name: string): FileNode => ({ type: 'file', name })
const dir = (name: string, children: TreeNode[] = [], notes: Partial<DirectoryNode> = {}): DirectoryNode => ({
  type: 'directory',
  name,
  children,
  ...notes,
})

/** The example from the specification. */
const SPEC_EXAMPLE: ProjectTree = {
  source: { kind: 'local' },
  depth: 3,
  root: dir('my-project', [
    dir('src', [dir('controllers', [file('user.ts')]), dir('services', [file('auth.ts')]), file('index.ts')]),
    dir('tests', [file('app.test.ts')]),
    file('package.json'),
    file('README.md'),
  ]),
}

const SPEC_DOCUMENT = [
  '# Project Structure',
  '',
  '## Source',
  '',
  '- Project: my-project',
  '- Type: Local directory',
  '',
  '## Directory Tree',
  '',
  `${FENCE}text`,
  'my-project/',
  '├── src/',
  '│   ├── controllers/',
  '│   │   └── user.ts',
  '│   ├── services/',
  '│   │   └── auth.ts',
  '│   └── index.ts',
  '├── tests/',
  '│   └── app.test.ts',
  '├── package.json',
  '└── README.md',
  FENCE,
  '',
  '## Summary',
  '',
  '- Directories shown: 4',
  '- Files shown: 6',
  '- Maximum depth: 3',
  '',
].join('\n')

test('renders the document from the specification', () => {
  assert.equal(renderMarkdown(SPEC_EXAMPLE), SPEC_DOCUMENT)
})

test('a GitHub source names its type and ref', () => {
  const document = renderMarkdown({ ...SPEC_EXAMPLE, source: { kind: 'github', ref: 'develop' } })
  assert.ok(document.includes('- Type: GitHub repository\n- Ref: develop\n'))
  assert.ok(document.includes('- Project: my-project\n'))
})

test('marks directories that have more entries than the depth allows', () => {
  const root = dir('app', [dir('full', [], { omitted: 12 }), file('index.js')], { omitted: 4 })
  assert.deepEqual(countNodes(root), { directories: 1, files: 1 })
  assert.equal(
    renderTree(root),
    ['app/ (4 more)', '├── full/ (12 more)', '└── index.js'].join('\n'),
  )
})

test('marks submodules and unreadable directories, and counts them as directories', () => {
  const root = dir('app', [dir('lib', [], { submodule: true }), dir('secret', [], { unreadable: true }), file('index.js')])
  assert.deepEqual(countNodes(root), { directories: 2, files: 1 })
  assert.equal(
    renderTree(root),
    ['app/', '├── lib/ (submodule)', '├── secret/ (not readable)', '└── index.js'].join('\n'),
  )
})

test('draws the connectors of nested and last entries', () => {
  const root = dir('root', [dir('a', [dir('x', [file('fx')]), file('fa')]), file('fb'), dir('b', [dir('y', [file('fy')])])])
  assert.equal(
    renderTree(root),
    [
      'root/',
      '├── a/',
      '│   ├── x/',
      '│   │   └── fx',
      '│   └── fa',
      '├── fb',
      '└── b/',
      '    └── y/',
      '        └── fy',
    ].join('\n'),
  )
})

test('the document is valid Markdown: three sections, one fenced tree, list items', () => {
  const lines = renderMarkdown(SPEC_EXAMPLE).split('\n')
  assert.deepEqual(
    lines.filter((line) => line.startsWith('#')),
    ['# Project Structure', '## Source', '## Directory Tree', '## Summary'],
  )
  assert.deepEqual(lines.filter((line) => line.startsWith(FENCE)), [`${FENCE}text`, FENCE])
  for (const line of lines) assert.ok(line === '' || /^(#|- |```|[\w├└│ ])/.test(line), line)
})

test('the same tree always gives the same document, with no timestamp', () => {
  const first = renderMarkdown(SPEC_EXAMPLE)
  assert.equal(renderMarkdown(SPEC_EXAMPLE), first)
  assert.doesNotMatch(first, /\d{4}-\d{2}-\d{2}|\d{2}:\d{2}/)
})

test('escapes Markdown syntax in the source section only', () => {
  assert.equal(escapeMarkdown('a_b*c`d[e]<f>\\g'), 'a\\_b\\*c\\`d\\[e\\]\\<f\\>\\\\g')
  const document = renderMarkdown({ ...SPEC_EXAMPLE, root: dir('my_project', [file('a_b*c[d].md')]) })
  assert.ok(document.includes('- Project: my\\_project\n'))
  assert.ok(document.includes('\n└── a_b*c[d].md\n'))
})

test('a name cannot break out of the code block with a line break', () => {
  const tree = dir('app', [file('a\nb'), file('```js\nalert(1)')])
  const lines = renderTree(tree).split('\n')
  assert.deepEqual(lines, ['app/', '├── a\\x0ab', '└── ```js\\x0aalert(1)'])
  const document = renderMarkdown({ ...SPEC_EXAMPLE, root: tree }).split('\n')
  assert.deepEqual(document.filter((line) => line.startsWith(FENCE)), [`${FENCE}text`, FENCE])
})

test('an empty project renders a lone root and zero counts', () => {
  const document = renderMarkdown({ ...SPEC_EXAMPLE, root: dir('empty-project', []) })
  assert.ok(document.includes(`${FENCE}text\nempty-project/\n${FENCE}`))
  assert.ok(document.includes('- Directories shown: 0\n- Files shown: 0\n'))
})
