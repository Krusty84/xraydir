/*
 * SPDX-FileCopyrightText: Copyright (c) 2026 Alexey Sedoykin
 * SPDX-License-Identifier: MIT
 */

import ignore from 'ignore'
import { joinRel } from '../utils/paths.js'

type Rules = ReturnType<typeof ignore>

/**
 * Always applied. `.gitignore` syntax: a bare name matches at any depth, and a trailing `/` matches directories only.
 */
export const DEFAULT_EXCLUDES = [
  '.git/',
  'node_modules/',
  'dist/',
  'build/',
  'coverage/',
  '.next/',
  '.cache/',
  '__pycache__/',
  '.venv/',
]

/** Compiles `.gitignore`-style patterns, one per array item. Paths are tested relative to the directory the patterns belong to. */
export function createRules(patterns: string[]): Rules {
  return ignore().add(patterns)
}

/** The rules of one `.gitignore`, layered over those of the directories above it. */
export interface IgnoreScope {
  /** Directory the rules belong to, relative to the root, with a trailing `/`. `''` is the root. */
  readonly base: string
  readonly rules: Rules
  readonly parent: IgnoreScope | null
}

export function createScope(parent: IgnoreScope | null, dir: string, gitignore: string): IgnoreScope {
  // The file content goes in as a bare string: only then does `ignore` split it into rules on new lines.
  return { base: joinRel(dir, ''), rules: ignore().add(gitignore), parent }
}

/**
 * Whether the exclusion rules match `path`.
 * Directories are passed with a trailing `/`, as git does, so `dist/` cannot match a file named `dist`.
 */
export function isExcluded(rules: Rules, path: string, isDirectory: boolean): boolean {
  return rules.ignores(isDirectory ? `${path}/` : path)
}

/** Whether the `.gitignore` rules ignore `path`. A deeper `.gitignore` decides before a shallower one. */
export function isGitIgnored(scope: IgnoreScope | null, path: string, isDirectory: boolean): boolean {
  const tested = isDirectory ? `${path}/` : path
  for (let current = scope; current; current = current.parent) {
    const { ignored, unignored } = current.rules.test(current.base ? tested.slice(current.base.length) : tested)
    if (ignored || unignored) {
      return ignored
    }
  }
  return false
}

/** Directories first, then case-insensitive by name. Ties break by exact name, so the order does not depend on the locale. */
export function compareEntries(a: { type: string; name: string }, b: { type: string; name: string }): number {
  if (a.type !== b.type) {
    return a.type === 'directory' ? -1 : 1
  }
  const aLower = a.name.toLowerCase()
  const bLower = b.name.toLowerCase()
  if (aLower !== bLower) {
    return aLower < bLower ? -1 : 1
  }
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
}
