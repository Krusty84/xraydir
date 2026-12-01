import assert from 'node:assert/strict';
import { chmod, symlink } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { renderTree } from '../src/core/markdown.js';
import { scan } from '../src/core/scanner.js';
import { UnreadableDirectoryError } from '../src/core/types.js';
import { createLocalProvider } from '../src/providers/local.js';
import { DIR, createFixture, scanLocal, treeLines } from './helpers.js';
// Permission tests do nothing as root, and Windows has no POSIX mode bits.
const needsPermissions = process.platform === 'win32' || process.getuid?.() === 0 ? 'needs a POSIX system and a non-root user' : false;
const NESTED = {
    'src/index.ts': '',
    'src/controllers/user.ts': '',
    'src/controllers/deep/leaf.ts': '',
    'docs/guide/intro.md': '',
    'package.json': '',
};
/** Scans with a provider that records every directory it is asked to list. */
async function spyOn(root) {
    const local = await createLocalProvider(root);
    const visited = [];
    const spy = {
        ...local,
        list: (dir) => {
            visited.push(dir);
            return local.list(dir);
        },
    };
    return { spy, visited };
}
test('names the root after the directory and uses it as the tree root', async (t) => {
    const root = await createFixture(t, { 'README.md': '' });
    const tree = await scanLocal(root);
    assert.equal(tree.root.name, path.basename(root));
    assert.equal(renderTree(tree.root), `${path.basename(root)}/\n└── README.md`);
});
test('shows empty directories without children', async (t) => {
    const root = await createFixture(t, { 'a/file.txt': '', 'a/also-empty': DIR, empty: DIR });
    assert.deepEqual(await treeLines(root), ['├── a/', '│   ├── also-empty/', '│   └── file.txt', '└── empty/']);
});
test('sorts directories before files, case-insensitively', async (t) => {
    const root = await createFixture(t, { 'z.txt': '', 'A.txt': '', 'b.md': '', 'Beta/inside': '', 'alpha/inside': '' });
    assert.deepEqual(await treeLines(root), [
        '├── alpha/',
        '│   └── inside',
        '├── Beta/',
        '│   └── inside',
        '├── A.txt',
        '├── b.md',
        '└── z.txt',
    ]);
});
test('depth 0 shows the root only', async (t) => {
    const root = await createFixture(t, NESTED);
    const { root: treeRoot } = await scanLocal(root, { depth: 0 });
    assert.equal(renderTree(treeRoot), `${path.basename(root)}/ (3 more)`);
});
test('depth 1 shows direct children only', async (t) => {
    const root = await createFixture(t, NESTED);
    assert.deepEqual(await treeLines(root, { depth: 1 }), ['├── docs/ (1 more)', '├── src/ (2 more)', '└── package.json']);
});
test('depth 3 shows three levels below the root', async (t) => {
    const root = await createFixture(t, NESTED);
    assert.deepEqual(await treeLines(root, { depth: 3 }), [
        '├── docs/',
        '│   └── guide/',
        '│       └── intro.md',
        '├── src/',
        '│   ├── controllers/',
        '│   │   ├── deep/ (1 more)',
        '│   │   └── user.ts',
        '│   └── index.ts',
        '└── package.json',
    ]);
});
test('does not read directories below the depth limit', async (t) => {
    const root = await createFixture(t, NESTED);
    const { spy, visited } = await spyOn(root);
    await scan(spy, { depth: 1, excludes: [] });
    // A directory at the limit is listed once, to count its children. Nothing below it is read.
    assert.deepEqual(visited.sort(), ['', 'docs', 'src']);
});
test('does not read directories that are excluded', async (t) => {
    const root = await createFixture(t, { '.gitignore': 'ignored/\n', 'ignored/x': '', 'skipped/x': '', 'kept/x': '' });
    const { spy, visited } = await spyOn(root);
    await scan(spy, { depth: 3, excludes: ['skipped/'] });
    assert.deepEqual(visited.sort(), ['', 'kept']);
    assert.deepEqual(await treeLines(root, { excludes: ['skipped/'] }), ['├── .gitignore', '└── kept/', '    └── x']);
});
test('applies the default exclusions at any depth and keeps hidden files', async (t) => {
    const root = await createFixture(t, {
        '.env': '',
        '.github/workflows/ci.yml': '',
        '.git/config': '',
        'node_modules/x/index.js': '',
        'packages/a/node_modules/y/index.js': '',
        'packages/a/src/index.ts': '',
        '.venv/bin/python': '',
        'dist/a.js': '',
        'build/out.js': '',
        'coverage/lcov.info': '',
        '.next/cache.json': '',
        '.cache/x': '',
        '__pycache__/x.pyc': '',
    });
    assert.deepEqual(await treeLines(root, { depth: 4 }), [
        '├── .env',
        '├── .github/',
        '│   └── workflows/',
        '│       └── ci.yml',
        '└── packages/',
        '    └── a/',
        '        └── src/',
        '            └── index.ts',
    ]);
});
test('a default exclusion with a trailing slash does not hide a file of the same name', async (t) => {
    const root = await createFixture(t, { dist: '', 'out/dist/x.js': '' });
    assert.deepEqual(await treeLines(root), ['├── dist', '└── out/']);
});
test('honours .gitignore: basename patterns, negation, anchored paths, and nested files', async (t) => {
    const root = await createFixture(t, {
        '.gitignore': '*.log\n!keep.log\n/logs/\n!logs/keep.txt\n/temp\n',
        'app.log': '',
        'keep.log': '',
        'sub/keep.log': '',
        'sub/debug.log': '',
        'logs/keep.txt': '',
        'temp/x': '',
        'sub/temp/x': '',
        'src/.gitignore': '!important.log\n',
        'src/important.log': '',
        'src/other.log': '',
        'docs/.gitignore': '*.md\n!README.md\n',
        'docs/README.md': '',
        'docs/deep/b.md': '',
    });
    // docs/deep/ stays: the directory is not ignored, only the file inside it.
    assert.deepEqual(await treeLines(root), [
        '├── .gitignore',
        '├── docs/',
        '│   ├── .gitignore',
        '│   ├── deep/',
        '│   └── README.md',
        '├── keep.log',
        '├── src/',
        '│   ├── .gitignore',
        '│   └── important.log',
        '└── sub/',
        '    ├── keep.log',
        '    └── temp/',
        '        └── x',
    ]);
});
test('a deeper .gitignore overrides a shallower one', async (t) => {
    const root = await createFixture(t, {
        '.gitignore': '*.md\n',
        'docs/.gitignore': '!README.md\n',
        'docs/README.md': '',
        'docs/other.md': '',
    });
    assert.deepEqual(await treeLines(root), ['├── .gitignore', '└── docs/', '    ├── .gitignore', '    └── README.md']);
});
test('excludes with globs: any depth, directories only, and anchored', async (t) => {
    const root = await createFixture(t, {
        'a.test.ts': '',
        'src/b.test.ts': '',
        'src/index.ts': '',
        'docs/notes/x': '',
        notes: '',
        'top-only': '',
        'sub/top-only': '',
    });
    assert.deepEqual(await treeLines(root, { excludes: ['**/*.test.ts', 'notes/', '/top-only'] }), [
        '├── docs/',
        '├── notes',
        '├── src/',
        '│   └── index.ts',
        '└── sub/',
        '    └── top-only',
    ]);
});
test('user exclusions are added to the default exclusions', async (t) => {
    const root = await createFixture(t, { 'README.md': '', 'node_modules/x.js': '' });
    assert.deepEqual(await treeLines(root, { excludes: ['*.md'] }), []);
});
test('skips symbolic links to files and directories', { skip: process.platform === 'win32' ? 'symlinks need privileges on Windows' : false }, async (t) => {
    const root = await createFixture(t, { 'real.txt': '', 'realdir/file.txt': '' });
    await symlink(path.join(root, 'real.txt'), path.join(root, 'link.txt'));
    await symlink(path.join(root, 'realdir'), path.join(root, 'linkdir'));
    assert.deepEqual(await treeLines(root), ['├── real.txt', '└── realdir/', '    └── file.txt']);
});
test('marks a directory it cannot read, warns, and continues', { skip: needsPermissions }, async (t) => {
    const root = await createFixture(t, { 'ok/file.txt': '', 'secret/hidden.txt': '' });
    const secret = path.join(root, 'secret');
    await chmod(secret, 0o000);
    t.after(() => chmod(secret, 0o700));
    const warnings = [];
    const tree = await scanLocal(root, {}, { warn: (message) => warnings.push(message) });
    assert.deepEqual(warnings, ['Cannot read directory secret (EACCES); its contents are not shown.']);
    assert.equal(renderTree(tree.root).split('\n').at(-1), '└── secret/ (not readable)');
});
test('fails when the root directory cannot be read', { skip: needsPermissions }, async (t) => {
    const root = await createFixture(t, { 'file.txt': '' });
    await chmod(root, 0o000);
    try {
        await assert.rejects(scanLocal(root), (err) => err instanceof UnreadableDirectoryError && err.dir === '' && err.code === 'EACCES');
    }
    finally {
        await chmod(root, 0o700);
    }
});
test('leaves the output file out of the tree', async (t) => {
    const root = await createFixture(t, { 'xraydir.md': 'old output', 'docs/xraydir.md': 'old output', 'README.md': '' });
    assert.deepEqual(await treeLines(root, { skip: 'xraydir.md' }), ['├── docs/', '│   └── xraydir.md', '└── README.md']);
    assert.deepEqual(await treeLines(root, { skip: 'docs/xraydir.md' }), ['├── README.md', '└── xraydir.md']);
});
test('lists files without opening them', { skip: needsPermissions }, async (t) => {
    const root = await createFixture(t, { 'README.md': 'x', 'src/index.ts': 'x' });
    for (const file of ['README.md', 'src/index.ts'])
        await chmod(path.join(root, file), 0o000);
    // Opening either file for reading would fail with EACCES.
    assert.deepEqual(await treeLines(root), ['├── README.md', '└── src/', '    └── index.ts']);
});
