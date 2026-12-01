/*
 * SPDX-FileCopyrightText: Copyright (c) 2026 Alexey Sedoykin
 * SPDX-License-Identifier: MIT
 */

import { readdir, readFile, stat } from 'node:fs/promises'
import type { Dirent } from 'node:fs'
import path from 'node:path'
import { CliError } from '../utils/errors.js'
import { joinRel } from '../utils/paths.js'
import { UnreadableDirectoryError, type Entry, type Provider } from '../core/types.js'

export interface LocalOptions {
  /** Path of the output file relative to the project root. It is left out of the tree. */
  skip?: string
}

/**
 * Lists a local directory with `readdir`. It reads no file except `.gitignore`.
 * Symbolic links are skipped.
 */
export async function createLocalProvider(source: string, options: LocalOptions = {}): Promise<Provider> {
  const root = path.resolve(source)
  try {
    if (!(await stat(root)).isDirectory()) throw new CliError(`Source is not a directory: ${source}`, 2)
  } catch (err) {
    if (err instanceof CliError) throw err
    const code = (err as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') throw new CliError(`Source path not found: ${source}`, 2)
    throw err
  }

  return {
    source: { kind: 'local' },
    rootName: path.basename(root) || root,

    async list(dir) {
      const absolute = path.join(root, dir)
      let dirents: Dirent[]
      try {
        dirents = await readdir(absolute, { withFileTypes: true })
      } catch (err) {
        throw new UnreadableDirectoryError(dir, absolute, (err as NodeJS.ErrnoException).code)
      }

      const entries: Entry[] = []
      for (const dirent of dirents) {
        if (dirent.isSymbolicLink() || joinRel(dir, dirent.name) === options.skip) continue
        entries.push({ name: dirent.name, type: dirent.isDirectory() ? 'directory' : 'file' })
      }
      return entries
    },

    readGitignore(dir) {
      return readFile(path.join(root, dir, '.gitignore'), 'utf8')
    },
  }
}
