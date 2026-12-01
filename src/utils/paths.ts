/*
 * SPDX-FileCopyrightText: Copyright (c) 2026 Alexey Sedoykin
 * SPDX-License-Identifier: MIT
 */

import path from 'node:path'

/** Joins a path relative to the project root. `''` is the root. The result always uses `/`. */
export function joinRel(dir: string, name: string): string {
  return dir ? `${dir}/${name}` : name
}

/** `target` as a path relative to `root`, with `/` separators. `null` when `target` is `root` or outside it. */
export function relativeInside(root: string, target: string): string | null {
  const relative = path.relative(root, target)
  if (relative === '' || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    return null
  }
  return relative.split(path.sep).join('/')
}
