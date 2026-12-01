/*
 * SPDX-FileCopyrightText: Copyright (c) 2026 Alexey Sedoykin
 * SPDX-License-Identifier: MIT
 */

import type { DirectoryNode, ProjectTree, TreeNode } from './types.js'

export interface NodeCounts {
  /** Directories below the root. The root is not counted. */
  directories: number
  files: number
}

export function countNodes(root: DirectoryNode): NodeCounts {
  const counts: NodeCounts = { directories: 0, files: 0 }
  const walk = (dir: DirectoryNode): void => {
    for (const child of dir.children) {
      if (child.type === 'file') {
        counts.files += 1
      } else {
        counts.directories += 1
        walk(child)
      }
    }
  }
  walk(root)
  return counts
}

const CONTROL = /[\u0000-\u001f\u007f]/g

/** Control characters as visible escapes. A name must never break a line. */
function sanitize(name: string): string {
  return name.replace(CONTROL, (char) => `\\x${char.charCodeAt(0).toString(16).padStart(2, '0')}`)
}

/** Escapes the characters that start Markdown syntax inside running text. */
export function escapeMarkdown(text: string): string {
  return sanitize(text).replace(/[\\`*_[\]<>]/g, '\\$&')
}

function label(node: TreeNode): string {
  const name = sanitize(node.name)
  if (node.type === 'file') return name
  const note = node.submodule ? ' (submodule)' : node.unreadable ? ' (not readable)' : node.omitted ? ` (${node.omitted} more)` : ''
  return `${name}/${note}`
}

function walk(dir: DirectoryNode, prefix: string, lines: string[]): void {
  dir.children.forEach((child, index) => {
    const last = index === dir.children.length - 1
    lines.push(`${prefix}${last ? '└── ' : '├── '}${label(child)}`)
    if (child.type === 'directory') walk(child, `${prefix}${last ? '    ' : '│   '}`, lines)
  })
}

/** The tree as plain text, without a Markdown fence. */
export function renderTree(root: DirectoryNode): string {
  const lines = [label(root)]
  walk(root, '', lines)
  return lines.join('\n')
}

export function renderMarkdown(tree: ProjectTree): string {
  const counts = countNodes(tree.root)
  const ref = tree.source.kind === 'github' ? `\n- Ref: ${escapeMarkdown(tree.source.ref)}` : ''
  const type = tree.source.kind === 'github' ? 'GitHub repository' : 'Local directory'
  return [
    '# Project Structure',
    '',
    '## Source',
    '',
    `- Project: ${escapeMarkdown(tree.root.name)}`,
    `- Type: ${type}${ref}`,
    '',
    '## Directory Tree',
    '',
    '```text',
    renderTree(tree.root),
    '```',
    '',
    '## Summary',
    '',
    `- Directories shown: ${counts.directories}`,
    `- Files shown: ${counts.files}`,
    `- Maximum depth: ${tree.depth}`,
    '',
  ].join('\n')
}
