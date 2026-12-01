/*
 * SPDX-FileCopyrightText: Copyright (c) 2026 Alexey Sedoykin
 * SPDX-License-Identifier: MIT
 */

export type EntryType = 'directory' | 'file'

/** A direct child of a directory, as listed by a provider. */
export interface Entry {
  name: string
  type: EntryType
  /** Git submodule. It is shown as a directory and never listed. */
  submodule?: boolean
}

export type Source = { kind: 'local' } | { kind: 'github'; ref: string }

/** Lists a project. Providers do I/O only. Filtering and tree building are in the scanner. */
export interface Provider {
  readonly source: Source
  /** Label of the tree root: the directory name, or `owner/repository`. */
  readonly rootName: string
  /** Lists the direct children of `dir`. */
  list(dir: string): Promise<Entry[]>
  /**
   * Returns the content of `<dir>/.gitignore`. Called only when that file is in the listing.
   * Optional: providers without ignore files omit it.
   */
  readGitignore?(dir: string): Promise<string>
}

/** A directory cannot be read. */
export class UnreadableDirectoryError extends Error {
  constructor(
    /** Relative to the project root. `''` is the root. */
    readonly dir: string,
    /** Absolute path, for messages. */
    readonly path: string,
    /** Filesystem error code, such as `EACCES`. */
    readonly code: string | undefined,
  ) {
    super(`Cannot read directory ${path}${code ? ` (${code})` : ''}`)
    this.name = 'UnreadableDirectoryError'
  }
}

export interface DirectoryNode {
  type: 'directory'
  name: string
  children: TreeNode[]
  /** Direct children exist, but they are below the depth limit. */
  omitted?: number
  /** Git submodule. `children` is always empty. */
  submodule?: boolean
  /** The directory cannot be read. `children` is always empty. */
  unreadable?: boolean
}

export interface FileNode {
  type: 'file'
  name: string
}

export type TreeNode = DirectoryNode | FileNode

export interface ScanOptions {
  /** Maximum depth. `0` is the root; `1` is its direct children. */
  depth: number
  /** Extra exclusions in `.gitignore` syntax, relative to the root. They are added to the defaults. */
  excludes: string[]
}

export interface ProjectTree {
  source: Source
  root: DirectoryNode
  depth: number
}
