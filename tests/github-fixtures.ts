/** Git Trees API responses of a small imaginary repository, shared by the provider tests and the CLI mock. */

export interface RawEntry {
  path: string
  mode: string
  type: 'blob' | 'tree' | 'commit'
  sha: string
}

export interface RawTree {
  sha: string
  truncated: boolean
  tree: RawEntry[]
}

/** A SHA that also tells which tree it is. */
export const sha = (tree: number): string => tree.toString(16).padStart(40, '0')

const blob = (path: string): RawEntry => ({ path, mode: '100644', type: 'blob', sha: 'b'.repeat(40) })
const tree = (path: string, id: number): RawEntry => ({ path, mode: '040000', type: 'tree', sha: sha(id) })
const submodule = (path: string): RawEntry => ({ path, mode: '160000', type: 'commit', sha: 'c'.repeat(40) })

// 0 = root, 1 = src, 2 = docs, 3 = src/deep, 4 = dist, 5 = vendor.
// As in a real response, every directory is an entry of its parent.
const TREES: Record<number, RawEntry[]> = {
  0: [blob('.gitignore'), tree('docs', 2), tree('dist', 4), blob('package.json'), tree('src', 1), tree('vendor', 5)],
  1: [tree('deep', 3), blob('index.ts')],
  2: [blob('README.md')],
  3: [blob('leaf.ts')],
  4: [blob('bundle.js')],
  5: [submodule('lib')],
}

/** A non-recursive response: the direct children of a tree. */
export function plain(treeId: number): RawTree {
  return { sha: sha(treeId), truncated: false, tree: TREES[treeId] }
}

/** A recursive response: the direct children, then every descendant with its full path. */
export function recursive(treeId: number): RawTree {
  const entries: RawEntry[] = []
  const walk = (prefix: string, id: number): void => {
    for (const entry of TREES[id]) {
      entries.push({ ...entry, path: prefix + entry.path })
      if (entry.type === 'tree') walk(`${prefix}${entry.path}/`, Number.parseInt(entry.sha, 16))
    }
  }
  walk('', treeId)
  return { sha: sha(treeId), truncated: false, tree: entries }
}

/** The repository as tree lines, without the root line. `dist/` is excluded by default. */
export const REPOSITORY_TREE = [
  '├── docs/',
  '│   └── README.md',
  '├── src/',
  '│   ├── deep/',
  '│   │   └── leaf.ts',
  '│   └── index.ts',
  '├── vendor/',
  '│   └── lib/ (submodule)',
  '├── .gitignore',
  '└── package.json',
]
