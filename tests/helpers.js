import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { renderTree } from '../src/core/markdown.js';
import { scan } from '../src/core/scanner.js';
import { createLocalProvider } from '../src/providers/local.js';
/** Marks an empty directory in a fixture. */
export const DIR = Symbol('directory');
/** Creates the fixture in a new temporary directory and removes it after the test. */
export async function createFixture(t, spec) {
    const root = await mkdtemp(path.join(tmpdir(), 'xraydir-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    for (const [relative, content] of Object.entries(spec)) {
        const target = path.join(root, relative);
        if (content === DIR) {
            await mkdir(target, { recursive: true });
        }
        else {
            await mkdir(path.dirname(target), { recursive: true });
            await writeFile(target, content);
        }
    }
    return root;
}
export function scanLocal(root, options = {}, hooks = {}) {
    return createLocalProvider(root, { skip: options.skip }).then((provider) => scan(provider, { depth: options.depth ?? 3, excludes: options.excludes ?? [] }, hooks));
}
/** The tree of a local scan as lines, without the root line. */
export async function treeLines(root, options = {}, hooks = {}) {
    const tree = await scanLocal(root, options, hooks);
    return renderTree(tree.root).split('\n').slice(1);
}
