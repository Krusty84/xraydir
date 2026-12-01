/*
 * SPDX-FileCopyrightText: Copyright (c) 2026 Alexey Sedoykin
 * SPDX-License-Identifier: MIT
 */

import { compareEntries, createRules, createScope, DEFAULT_EXCLUDES, isExcluded, isGitIgnored, type IgnoreScope } from './filters.js'
import {
  UnreadableDirectoryError,
  type DirectoryNode,
  type Entry,
  type ProjectTree,
  type Provider,
  type ScanOptions,
  type TreeNode,
} from './types.js'
import { joinRel } from '../utils/paths.js'

export interface ScanHooks {
  /** Receives problems that do not stop the scan, such as a directory that cannot be read. */
  warn?: (message: string) => void
}

/** Builds the project tree. It filters entries, sorts them, and stops at the depth limit. */
export async function scan(provider: Provider, options: ScanOptions, hooks: ScanHooks = {}): Promise<ProjectTree> {
  const excludes = createRules([...DEFAULT_EXCLUDES, ...options.excludes])

  const hidden = (entry: Entry, dir: string, scope: IgnoreScope | null): boolean => {
    const path = joinRel(dir, entry.name)
    const isDirectory = entry.type === 'directory'
    return isExcluded(excludes, path, isDirectory) || isGitIgnored(scope, path, isDirectory)
  }

  async function visit(dir: string, name: string, level: number, scope: IgnoreScope | null): Promise<DirectoryNode> {
    let listed: Entry[]
    try {
      listed = await provider.list(dir)
    } catch (err) {
      if (dir === '' || !(err instanceof UnreadableDirectoryError)) throw err
      hooks.warn?.(`Cannot read directory ${dir} (${err.code}); its contents are not shown.`)
      return { type: 'directory', name, children: [], unreadable: true }
    }

    if (provider.readGitignore && listed.some((entry) => entry.type === 'file' && entry.name === '.gitignore')) {
      scope = createScope(scope, dir, await provider.readGitignore(dir))
    }

    const visible = listed.filter((entry) => !hidden(entry, dir, scope)).sort(compareEntries)

    if (level >= options.depth) {
      // The children are counted, but never visited.
      const node: DirectoryNode = { type: 'directory', name, children: [] }
      if (visible.length > 0) node.omitted = visible.length
      return node
    }

    const children = await Promise.all(
      visible.map(async (entry): Promise<TreeNode> => {
        if (entry.type === 'file') return { type: 'file', name: entry.name }
        if (entry.submodule) return { type: 'directory', name: entry.name, children: [], submodule: true }
        return visit(joinRel(dir, entry.name), entry.name, level + 1, scope)
      }),
    )
    return { type: 'directory', name, children }
  }

  return { source: provider.source, root: await visit('', provider.rootName, 0, null), depth: options.depth }
}
