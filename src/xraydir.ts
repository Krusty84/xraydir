#!/usr/bin/env node
/*
 * SPDX-FileCopyrightText: Copyright (c) 2026 Alexey Sedoykin
 * SPDX-License-Identifier: MIT
 */

import { randomBytes } from 'node:crypto'
import { rename, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'
import { parseArgs } from 'node:util'
import { DEFAULT_EXCLUDES } from './core/filters.js'
import { countNodes, renderMarkdown } from './core/markdown.js'
import { promptDepth } from './core/prompt.js'
import { scan } from './core/scanner.js'
import { UnreadableDirectoryError, type ProjectTree } from './core/types.js'
import { createGitHubProvider } from './providers/github.js'
import { createLocalProvider } from './providers/local.js'
import { CliError } from './utils/errors.js'
import { relativeInside } from './utils/paths.js'

const { version } = createRequire(import.meta.url)('../package.json') as { version: string }
const DEFAULT_DEPTH = 3
const DEFAULT_OUTPUT = 'xraydir.md'
/** Exit code after Ctrl+C. */
const EXIT_INTERRUPTED = 130

const OPTIONS = {
  depth: { type: 'string' },
  exclude: { type: 'string', multiple: true },
  output: { type: 'string' },
  ref: { type: 'string' },
  'no-interactive': { type: 'boolean' },
  help: { type: 'boolean' },
  version: { type: 'boolean' },
} as const

interface CliArgs {
  source: string
  depth?: number
  exclude: string[]
  output: string
  ref?: string
  noInteractive: boolean
  help: boolean
  version: boolean
}

function parse(argv: string[]) {
  try {
    return parseArgs({ args: argv, options: OPTIONS, allowPositionals: true })
  } catch (err) {
    throw new CliError((err as Error).message, 2)
  }
}

function parseCliArgs(argv: string[]): CliArgs {
  const { values, positionals } = parse(argv)
  if (positionals.length > 1) throw new CliError('Expected one source: a directory path or a GitHub URL.', 2)

  let depth: number | undefined
  if (values.depth !== undefined) {
    const text = values.depth.trim()
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text))) {
      throw new CliError(`Invalid depth "${values.depth}": expected a non-negative integer.`, 2)
    }
    depth = Number(text)
  }

  return {
    source: positionals[0] ?? '.',
    depth,
    exclude: values.exclude ?? [],
    output: values.output ?? DEFAULT_OUTPUT,
    ref: values.ref || undefined,
    noInteractive: values['no-interactive'] ?? false,
    help: values.help ?? false,
    version: values.version ?? false,
  }
}

const GITHUB_REPOSITORY = /^https?:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i
const LOOKS_LIKE_URL = /^[a-z][a-z0-9+.-]*:\/\//i
const LOOKS_LIKE_GITHUB = /^(?:git@github\.com:|(?:www\.)?github\.com\/)/i

type Target = { kind: 'local'; source: string } | { kind: 'github'; owner: string; repo: string }

/** A local path, or a GitHub repository URL. Anything else that looks like a URL is rejected. */
function classify(source: string): Target {
  if (!LOOKS_LIKE_URL.test(source) && !LOOKS_LIKE_GITHUB.test(source)) return { kind: 'local', source }
  const match = GITHUB_REPOSITORY.exec(source)
  if (!match) {
    throw new CliError(`Unsupported URL: ${source}. Only https://github.com/<owner>/<repository> is supported. Use --ref to select a branch.`, 2)
  }
  return { kind: 'github', owner: match[1], repo: match[2] }
}

/** Writes through a temporary file in the same directory, so the output is never left half-written. */
async function writeAtomically(file: string, content: string): Promise<void> {
  const temporary = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  try {
    await writeFile(temporary, content)
    await rename(temporary, file)
  } catch (err) {
    await rm(temporary, { force: true })
    throw new CliError(`Cannot write ${file}: ${(err as Error).message}`)
  }
}

const HELP = `xraydir ${version}

Generate a Markdown directory tree of a local directory or a GitHub repository.
Only names and paths are read. File contents are never opened or downloaded.

Usage:
  xraydir [source] [options]

Arguments:
  source              Local directory or GitHub URL (default: .)

Options:
  --depth <n>         Maximum tree depth. 0 is the root, 1 its direct children (default: ${DEFAULT_DEPTH})
  --exclude <glob>    Exclude files or directories. .gitignore syntax; repeatable.
                      Added to the default exclusions.
  --output <path>     Markdown file to write, or "-" for stdout (default: ${DEFAULT_OUTPUT})
  --ref <name>        GitHub branch, tag, or commit (default: the default branch)
  --no-interactive    Do not prompt. Use the default depth.
  --help              Show this help
  --version           Show the version

Default exclusions, always applied:
  ${DEFAULT_EXCLUDES.join('  ')}

Examples:
  xraydir
  xraydir ./my-project --depth 3
  xraydir https://github.com/user/repo --ref develop
  xraydir --exclude "**/*.test.ts" --output -
`

async function main(argv: string[]): Promise<number> {
  const args = parseCliArgs(argv)
  if (args.help) {
    process.stdout.write(HELP)
    return 0
  }
  if (args.version) {
    process.stdout.write(`${version}\n`)
    return 0
  }

  const target = classify(args.source)
  if (target.kind === 'local' && args.ref) throw new CliError('--ref applies to a GitHub URL only.', 2)

  // Progress goes to stderr, and only when someone can see it.
  const verbose = process.stderr.isTTY === true
  const interactive = args.depth === undefined && !args.noInteractive && process.stdin.isTTY === true && verbose

  let depth = args.depth ?? DEFAULT_DEPTH
  if (verbose) process.stderr.write(`Project: ${args.source}\n`)
  if (interactive) {
    const answer = await promptDepth(process.stdin, process.stderr, DEFAULT_DEPTH)
    if (answer === null) return EXIT_INTERRUPTED
    depth = answer
  }
  if (verbose) process.stderr.write('Scanning project...\n')

  const hooks = { warn: (message: string) => process.stderr.write(`xraydir: ${message}\n`) }
  const scanOptions = { depth, excludes: args.exclude }

  let tree: ProjectTree
  if (target.kind === 'github') {
    const provider = await createGitHubProvider({ ...target, ref: args.ref, depth, token: process.env.GITHUB_TOKEN })
    tree = await scan(provider, scanOptions, hooks)
  } else {
    const root = path.resolve(target.source)
    const output = args.output === '-' ? undefined : (relativeInside(root, path.resolve(args.output)) ?? undefined)
    tree = await scan(await createLocalProvider(target.source, { skip: output }), scanOptions, hooks)
  }

  const markdown = renderMarkdown(tree)
  if (args.output === '-') {
    process.stdout.write(markdown)
  } else {
    await writeAtomically(args.output, markdown)
  }

  if (verbose) {
    const counts = countNodes(tree.root)
    process.stderr.write(`✓ ${counts.directories} directories, ${counts.files} files shown\n`)
    if (args.output !== '-') process.stderr.write(`✓ Output: ${args.output}\n`)
  }
  return 0
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code
  },
  (err: unknown) => {
    // Unexpected errors keep their stack trace: they are bugs.
    const expected = err instanceof CliError || err instanceof UnreadableDirectoryError
    const message = expected ? (err as Error).message : String((err as Error | undefined)?.stack ?? err)
    process.stderr.write(`xraydir: ${message}\n`)
    process.exitCode = err instanceof CliError ? err.exitCode : 1
  },
)
