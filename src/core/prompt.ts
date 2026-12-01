/*
 * SPDX-FileCopyrightText: Copyright (c) 2026 Alexey Sedoykin
 * SPDX-License-Identifier: MIT
 */

import { createInterface } from 'node:readline/promises'
import type { Readable, Writable } from 'node:stream'

/**
 * Asks for the directory depth until the answer is a non-negative integer.
 * An empty answer selects `fallback`.
 * Returns `null` when the user cancels with Ctrl+C or Ctrl+D.
 */
export function promptDepth(input: Readable, output: Writable, fallback: number): Promise<number | null> {
  const rl = createInterface({ input, output })
  return new Promise((resolve) => {
    // Resolve first: `close` below also resolves, and the first result wins.
    const finish = (answer: number | null) => {
      resolve(answer)
      rl.close()
    }
    // `line` events, not `question()`: a second pasted line must not be dropped while the first one is checked.
    rl.on('line', (line) => {
      const text = line.trim()
      if (/^\d+$/.test(text)) return finish(Number(text))
      if (text === '') return finish(fallback)
      output.write('? Depth must be a non-negative integer.\n')
      rl.prompt()
    })
    rl.on('SIGINT', () => finish(null))
    // Ctrl+D and end of input: readline closes itself.
    rl.on('close', () => resolve(null))
    rl.setPrompt(`? Directory depth (default ${fallback}): `)
    rl.prompt()
  })
}
