import { writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { TestContext } from 'node:test'
import { renderTree } from '../src/core/markdown.js'
import { scan, type ScanHooks } from '../src/core/scanner.js'
import { createLocalProvider } from '../src/providers/local.js'

/** Marks an empty directory in a fixture. */
export const DIR = Symbol('directory')

/** Permission tests do nothing as root, and Windows has no POSIX mode bits. */
export const needsPermissions = process.platform === 'win32' || process.getuid?.() === 0 ? 'needs a POSIX system and a non-root user' : false

/** A file tree to create: file path to content, or `DIR` for an empty directory. */
export type Fixture = Record<string, string | typeof DIR>

/** Creates the fixture in a new temporary directory and removes it after the test. */
export async function createFixture(t: TestContext, spec: Fixture): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'xraydir-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  for (const [relative, content] of Object.entries(spec)) {
    const target = path.join(root, relative)
    if (content === DIR) {
      await mkdir(target, { recursive: true })
    } else {
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, content)
    }
  }
  return root
}

export interface LocalScanOptions {
  depth?: number
  excludes?: string[]
  /** Output file to leave out of the tree, relative to the root. */
  skip?: string
}

export function scanLocal(root: string, options: LocalScanOptions = {}, hooks: ScanHooks = {}) {
  return createLocalProvider(root, { skip: options.skip }).then((provider) =>
    scan(provider, { depth: options.depth ?? 3, excludes: options.excludes ?? [] }, hooks),
  )
}

/** The tree of a local scan as lines, without the root line. */
export async function treeLines(root: string, options: LocalScanOptions = {}, hooks: ScanHooks = {}): Promise<string[]> {
  const tree = await scanLocal(root, options, hooks)
  return renderTree(tree.root).split('\n').slice(1)
}

/**
 * Puts a fake `pbcopy` into `dir`: it writes what it reads to the file named in `XRAYDIR_CLIPBOARD`.
 * With the returned `env`, the CLI copies to that file and never to the real clipboard.
 */
export function fakeClipboardIn(dir: string): { env: Record<string, string>; capture: string } {
  const capture = path.join(dir, 'clipboard')
  writeFileSync(path.join(dir, 'pbcopy'), '#!/bin/sh\ncat > "$XRAYDIR_CLIPBOARD"\n', { mode: 0o755 })
  return { env: { PATH: `${dir}${path.delimiter}${process.env.PATH ?? ''}`, XRAYDIR_CLIPBOARD: capture }, capture }
}
