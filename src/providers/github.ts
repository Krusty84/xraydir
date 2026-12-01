/*
 * SPDX-FileCopyrightText: Copyright (c) 2026 Alexey Sedoykin
 * SPDX-License-Identifier: MIT
 */

import { CliError } from '../utils/errors.js'
import { joinRel } from '../utils/paths.js'
import type { Entry, Provider } from '../core/types.js'

const API_URL = 'https://api.github.com'

/** One entry of a Git Trees API response. */
interface RawEntry {
  path: string
  type: 'blob' | 'tree' | 'commit'
  sha: string
}

interface RawTree {
  sha: string
  /** GitHub stops after 100,000 entries or 7 MB. */
  truncated: boolean
  tree: RawEntry[]
}

export interface GitHubOptions {
  owner: string
  repo: string
  /** Branch, tag, or commit. Default: the default branch of the repository. */
  ref?: string
  /** Requested depth. It decides when a recursive request pays off. */
  depth: number
  token?: string
  /** Replaces the global `fetch`. For tests. */
  fetch?: typeof fetch
}

interface Listed {
  entry: Entry
  /** Tree SHA, for directories. */
  sha?: string
}

/**
 * Lists a GitHub repository with the Git Trees API. It never clones and never requests file contents.
 * Normally one or two requests are made. If GitHub truncates a tree, the missing subtrees are fetched one by one.
 */
export async function createGitHubProvider(options: GitHubOptions): Promise<Provider> {
  const fetchImpl = options.fetch ?? fetch
  const { owner, repo, ref } = options
  const repository = `/repos/${owner}/${repo}`
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'xraydir',
  }
  if (options.token) headers.Authorization = `Bearer ${options.token}`

  async function apiError(response: Response): Promise<CliError> {
    const body = (await response.json().catch(() => null)) as { message?: string } | null
    const target = ref ? `${owner}/${repo} at "${ref}"` : `${owner}/${repo}`
    if (response.status === 404) {
      return new CliError(`GitHub repository or ref not found: ${target}. A private repository needs GITHUB_TOKEN.`, 2)
    }
    if (response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0') {
      const reset = response.headers.get('x-ratelimit-reset')
      const time = reset ? ` It resets at ${new Date(Number(reset) * 1000).toLocaleString()}.` : ''
      return new CliError(`GitHub API rate limit exceeded.${time} Set GITHUB_TOKEN for a higher limit.`)
    }
    return new CliError(`GitHub API request failed (${response.status}): ${body?.message ?? response.statusText}`)
  }

  async function get(url: string): Promise<unknown> {
    let response: Response
    try {
      response = await fetchImpl(`${API_URL}${url}`, { headers })
    } catch (err) {
      throw new CliError(`Cannot reach the GitHub API: ${(err as Error).message}`)
    }
    if (!response.ok) throw await apiError(response)
    return response.json()
  }

  /** Direct children of each known directory. The key `''` is the root. */
  const children = new Map<string, Listed[]>()
  /** Tree SHA of each known directory. */
  const shas = new Map<string, string>()

  function index(dir: string, tree: RawTree): void {
    shas.set(dir, tree.sha)
    if (!children.has(dir)) children.set(dir, [])
    for (const raw of tree.tree) {
      const cut = raw.path.lastIndexOf('/')
      const parent = cut < 0 ? dir : joinRel(dir, raw.path.slice(0, cut))
      let list = children.get(parent)
      if (!list) children.set(parent, (list = []))
      if (raw.type === 'tree') shas.set(joinRel(dir, raw.path), raw.sha)
      list.push({
        entry: { name: raw.path.slice(cut + 1), type: raw.type === 'blob' ? 'file' : 'directory', submodule: raw.type === 'commit' || undefined },
        sha: raw.type === 'tree' ? raw.sha : undefined,
      })
    }
  }

  /**
   * Reads the tree of `dir`. A truncated recursive response is replaced by the listing of `dir` alone,
   * requested by the tree SHA so that both responses describe the same commit.
   */
  async function load(dir: string, sha: string, recursive: boolean): Promise<void> {
    const tree = (await get(`${repository}/git/trees/${sha}${recursive ? '?recursive=1' : ''}`)) as RawTree
    if (!tree.truncated) return index(dir, tree)
    if (recursive) return load(dir, tree.sha, false)
    throw new CliError(`GitHub returned an incomplete listing of "${dir}". The directory has too many entries.`)
  }

  /**
   * Whether a recursive request pays off for the tree at `level`. It does when the directories inside it
   * are shown, because one response then replaces one request per directory.
   */
  const recursivePaysOff = (level: number): boolean => options.depth > level

  const branch = ref ?? ((await get(repository)) as { default_branch: string }).default_branch
  await load('', encodeURIComponent(branch), recursivePaysOff(0))

  return {
    source: { kind: 'github', ref: branch },
    rootName: `${owner}/${repo}`,
    async list(dir) {
      // A directory outside every complete response is read when it is first visited.
      if (!children.has(dir)) await load(dir, shas.get(dir)!, recursivePaysOff(dir.split('/').length))
      return children.get(dir)!.map((listed) => listed.entry)
    },
  }
}
