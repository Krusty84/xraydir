import assert from 'node:assert/strict'
import test from 'node:test'
import { renderMarkdown } from '../src/core/markdown.js'
import { scan } from '../src/core/scanner.js'
import { createGitHubProvider } from '../src/providers/github.js'
import { CliError } from '../src/utils/errors.js'
import { plain, recursive, REPOSITORY_TREE, sha, type RawTree } from './github-fixtures.js'

type Reply = RawTree | { default_branch: string } | { status: number; body?: unknown; headers?: Record<string, string> }

const REPOSITORY = '/repos/o/r'
const TREES = `${REPOSITORY}/git/trees`
const ROOT_RECURSIVE = `${TREES}/main?recursive=1`

/** A `fetch` that answers from `replies`, keyed by `pathname + search`, and records every request. */
function mockApi(replies: Record<string, Reply> = {}) {
  const routes = new Map(Object.entries(replies))
  const calls: { url: string; headers: Record<string, string> }[] = []
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    const key = url.pathname + url.search
    calls.push({ url: key, headers: (init?.headers ?? {}) as Record<string, string> })
    const reply = routes.get(key)
    if (reply === undefined) return new Response(`no route for ${key}`, { status: 555 })
    if ('status' in reply) return new Response(JSON.stringify(reply.body ?? null), { status: reply.status, headers: reply.headers })
    return new Response(JSON.stringify(reply), { status: 200 })
  }
  return { calls, fetch, urls: () => calls.map((call) => call.url) }
}

interface Options {
  ref?: string
  depth?: number
  excludes?: string[]
  token?: string
  fetch?: typeof globalThis.fetch
}

async function scanGithub(options: Options = {}) {
  const depth = options.depth ?? 3
  const provider = await createGitHubProvider({ owner: 'o', repo: 'r', depth, ref: options.ref, token: options.token, fetch: options.fetch })
  const tree = await scan(provider, { depth, excludes: options.excludes ?? [] })
  const lines = renderMarkdown(tree).split('\n')
  return { tree, lines, block: lines.slice(lines.indexOf('```text') + 1, lines.lastIndexOf('```')) }
}

const failsWith =
  (exitCode: number, pattern: RegExp) =>
  (err: unknown): boolean =>
    err instanceof CliError && err.exitCode === exitCode && pattern.test(err.message)

const DEFAULT_BRANCH = { [REPOSITORY]: { default_branch: 'main' }, [ROOT_RECURSIVE]: recursive(0) }

test('uses the default branch with two requests and builds the tree', async () => {
  const mock = mockApi(DEFAULT_BRANCH)
  const { tree, block, lines } = await scanGithub({ fetch: mock.fetch })
  assert.deepEqual(mock.urls(), [REPOSITORY, ROOT_RECURSIVE])
  assert.deepEqual(tree.source, { kind: 'github', ref: 'main' })
  assert.deepEqual(block, ['o/r/', ...REPOSITORY_TREE])
  assert.deepEqual(lines.slice(-4), ['- Directories shown: 5', '- Files shown: 5', '- Maximum depth: 3', ''])
})

test('an explicit ref needs one request, and the ref is escaped in the URL', async () => {
  const mock = mockApi({ [`${TREES}/release%2F1.0?recursive=1`]: recursive(0) })
  const { tree } = await scanGithub({ fetch: mock.fetch, ref: 'release/1.0' })
  assert.deepEqual(mock.urls(), [`${TREES}/release%2F1.0?recursive=1`])
  assert.deepEqual(tree.source, { kind: 'github', ref: 'release/1.0' })
})

test('depth 0 requests the root listing without recursion; depth 1 requests it once, recursively', async () => {
  const mock = mockApi({ [`${TREES}/main`]: plain(0), [ROOT_RECURSIVE]: recursive(0) })
  const depth0 = await scanGithub({ fetch: mock.fetch, ref: 'main', depth: 0 })
  assert.deepEqual(depth0.block, ['o/r/ (5 more)'])
  const depth1 = await scanGithub({ fetch: mock.fetch, ref: 'main', depth: 1 })
  assert.deepEqual(depth1.block, [
    'o/r/',
    '├── docs/ (1 more)',
    '├── src/ (2 more)',
    '├── vendor/ (1 more)',
    '├── .gitignore',
    '└── package.json',
  ])
  assert.deepEqual(mock.urls(), [`${TREES}/main`, ROOT_RECURSIVE])
})

test('the same exclusions apply to GitHub paths', async () => {
  const mock = mockApi(DEFAULT_BRANCH)
  const { block } = await scanGithub({ fetch: mock.fetch, excludes: ['*.md', 'src/deep'] })
  assert.deepEqual(block, [
    'o/r/',
    '├── docs/',
    '├── src/',
    '│   └── index.ts',
    '├── vendor/',
    '│   └── lib/ (submodule)',
    '├── .gitignore',
    '└── package.json',
  ])
})

test('requests trees only: never file contents, never a submodule', async () => {
  const mock = mockApi(DEFAULT_BRANCH)
  await scanGithub({ fetch: mock.fetch })
  for (const url of mock.urls()) {
    assert.match(url, /^\/repos\/o\/r(\/git\/trees\/[^/]+(\?recursive=1)?)?$/)
    // The submodule SHA must never appear in a request.
    assert.doesNotMatch(url, /c{40}/)
  }
})

/** After a truncated root: the root listing, then one recursive request per top-level directory. */
const TRUNCATED_ROOT = { [ROOT_RECURSIVE]: { ...recursive(0), truncated: true }, [`${TREES}/${sha(0)}`]: plain(0) }
const SUBTREES = {
  [`${TREES}/${sha(1)}?recursive=1`]: recursive(1),
  [`${TREES}/${sha(2)}?recursive=1`]: recursive(2),
  [`${TREES}/${sha(5)}?recursive=1`]: recursive(5),
}

test('a truncated tree is completed by loading each missing subtree once', async () => {
  const mock = mockApi({ ...TRUNCATED_ROOT, ...SUBTREES })
  const { block } = await scanGithub({ fetch: mock.fetch, ref: 'main' })
  const urls = mock.urls()
  assert.deepEqual(urls.slice(0, 2), [ROOT_RECURSIVE, `${TREES}/${sha(0)}`])
  assert.deepEqual(urls.slice(2).sort(), Object.keys(SUBTREES).sort())
  assert.deepEqual(block, ['o/r/', ...REPOSITORY_TREE])
})

test('a truncated subtree falls back to its own listing, and its directories load later', async () => {
  const mock = mockApi({
    ...TRUNCATED_ROOT,
    ...SUBTREES,
    [`${TREES}/${sha(1)}?recursive=1`]: { ...recursive(1), truncated: true },
    [`${TREES}/${sha(1)}`]: plain(1),
    [`${TREES}/${sha(3)}?recursive=1`]: recursive(3),
  })
  const { block } = await scanGithub({ fetch: mock.fetch, ref: 'main' })
  const urls = mock.urls()
  assert.deepEqual(urls.slice(0, 2), [ROOT_RECURSIVE, `${TREES}/${sha(0)}`])
  // src is at level 1, src/deep at level 2. Both are below depth 3, so both are requested recursively.
  assert.deepEqual(urls.slice(2).sort(), [
    `${TREES}/${sha(1)}`,
    `${TREES}/${sha(1)}?recursive=1`,
    `${TREES}/${sha(2)}?recursive=1`,
    `${TREES}/${sha(3)}?recursive=1`,
    `${TREES}/${sha(5)}?recursive=1`,
  ])
  assert.deepEqual(block, ['o/r/', ...REPOSITORY_TREE])
})

test('after a truncated tree, a smaller depth needs no extra requests', async () => {
  const mock = mockApi({ ...TRUNCATED_ROOT, ...SUBTREES })
  const { block } = await scanGithub({ fetch: mock.fetch, ref: 'main', depth: 2 })
  assert.deepEqual(mock.urls().slice(0, 2), [ROOT_RECURSIVE, `${TREES}/${sha(0)}`])
  assert.deepEqual(mock.urls().slice(2).sort(), Object.keys(SUBTREES).sort())
  assert.deepEqual(block, [
    'o/r/',
    '├── docs/',
    '│   └── README.md',
    '├── src/',
    '│   ├── deep/ (1 more)',
    '│   └── index.ts',
    '├── vendor/',
    '│   └── lib/ (submodule)',
    '├── .gitignore',
    '└── package.json',
  ])
})

test('at depth 1, a truncated tree costs one plain request per top-level directory', async () => {
  // Only the number of children is needed there, so no subtree is downloaded.
  const LISTINGS = {
    [`${TREES}/${sha(1)}`]: plain(1),
    [`${TREES}/${sha(2)}`]: plain(2),
    [`${TREES}/${sha(5)}`]: plain(5),
  }
  const mock = mockApi({ ...TRUNCATED_ROOT, ...LISTINGS })
  const { block } = await scanGithub({ fetch: mock.fetch, ref: 'main', depth: 1 })
  assert.deepEqual(mock.urls().slice(0, 2), [ROOT_RECURSIVE, `${TREES}/${sha(0)}`])
  assert.deepEqual(mock.urls().slice(2).sort(), Object.keys(LISTINGS).sort())
  assert.deepEqual(block, [
    'o/r/',
    '├── docs/ (1 more)',
    '├── src/ (2 more)',
    '├── vendor/ (1 more)',
    '├── .gitignore',
    '└── package.json',
  ])
})

test('a listing that is truncated even without recursion is an error', async () => {
  const mock = mockApi({ ...TRUNCATED_ROOT, [`${TREES}/${sha(0)}`]: { ...plain(0), truncated: true } })
  await assert.rejects(scanGithub({ fetch: mock.fetch, ref: 'main' }), failsWith(1, /incomplete listing of ""/))
})

test('an unknown ref or an unknown repository is exit code 2', async () => {
  const ref = mockApi({ [`${TREES}/nope?recursive=1`]: { status: 404, body: { message: 'Not Found' } } })
  await assert.rejects(scanGithub({ fetch: ref.fetch, ref: 'nope' }), failsWith(2, /not found: o\/r at "nope"/))

  const repository = mockApi({ [REPOSITORY]: { status: 404, body: { message: 'Not Found' } } })
  await assert.rejects(scanGithub({ fetch: repository.fetch }), failsWith(2, /not found: o\/r\./))
})

test('a rate limit is reported with its reset time and exit code 1', async () => {
  const reset = String(Math.floor(Date.now() / 1000) + 600)
  const forbidden = mockApi({
    [REPOSITORY]: { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset }, body: { message: 'API rate limit exceeded' } },
  })
  await assert.rejects(scanGithub({ fetch: forbidden.fetch }), failsWith(1, /rate limit exceeded\. It resets at .*\. Set GITHUB_TOKEN/))

  const tooMany = mockApi({ [REPOSITORY]: { status: 429, body: { message: 'Too many requests' } } })
  await assert.rejects(scanGithub({ fetch: tooMany.fetch }), failsWith(1, /rate limit exceeded\. Set GITHUB_TOKEN/))
})

test('a 403 that is not a rate limit, a server error, and a network failure are exit code 1', async () => {
  const forbidden = mockApi({ [REPOSITORY]: { status: 403, headers: { 'x-ratelimit-remaining': '59' }, body: { message: 'Resource not accessible' } } })
  await assert.rejects(scanGithub({ fetch: forbidden.fetch }), failsWith(1, /GitHub API request failed \(403\): Resource not accessible/))

  const broken = mockApi({ [REPOSITORY]: { status: 500, body: { message: 'Server error' } } })
  await assert.rejects(scanGithub({ fetch: broken.fetch }), failsWith(1, /GitHub API request failed \(500\): Server error/))

  const offline: typeof fetch = async () => {
    throw new TypeError('fetch failed')
  }
  await assert.rejects(scanGithub({ fetch: offline }), failsWith(1, /Cannot reach the GitHub API: fetch failed/))
})

test('sends a token as a Bearer header, and the API headers either way', async () => {
  const anonymous = mockApi(DEFAULT_BRANCH)
  await scanGithub({ fetch: anonymous.fetch, ref: 'main' })
  assert.equal(anonymous.calls[0].headers.Authorization, undefined)
  assert.equal(anonymous.calls[0].headers.Accept, 'application/vnd.github+json')
  assert.equal(anonymous.calls[0].headers['X-GitHub-Api-Version'], '2022-11-28')
  assert.equal(anonymous.calls[0].headers['User-Agent'], 'xraydir')

  const authenticated = mockApi(DEFAULT_BRANCH)
  await scanGithub({ fetch: authenticated.fetch, ref: 'main', token: 'secret-token' })
  assert.equal(authenticated.calls[0].headers.Authorization, 'Bearer secret-token')
})
