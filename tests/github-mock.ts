/**
 * Preloaded into the CLI with `node --import`, to run it against the GitHub API without network access.
 * Every request is answered from `ROUTES`. Anything else fails with 500, so an unexpected request breaks the test.
 */
import { recursive } from './github-fixtures.js'

const ROUTES: Record<string, unknown> = {
  '/repos/o/r': { default_branch: 'main' },
  '/repos/o/r/git/trees/main?recursive=1': recursive(0),
  '/repos/o/r/git/trees/release%2F1.0?recursive=1': recursive(0),
}

globalThis.fetch = (async (input, init) => {
  const url = new URL(String(input))
  const route = ROUTES[url.pathname + url.search]
  const unauthorized = url.pathname.startsWith('/repos/') && new Headers(init?.headers).get('authorization') !== 'Bearer secret-token'
  if (!route || unauthorized) return new Response(`mock: refused ${url.pathname}`, { status: 500 })
  return new Response(JSON.stringify(route), { status: 200, headers: { 'content-type': 'application/json' } })
}) satisfies typeof fetch
