# xraydir

Generate a Markdown directory tree from a local project or a GitHub repository.

## What Is This?

`xraydir` is a CLI tool. It copies the structure of a project to the clipboard as one Markdown document: a tree of directory and file names in a code block. `--save` or `--output` writes the tree to a file.

`xraydir` reads **names and paths only**. It never opens, downloads, or prints file contents. Locally, it opens only `.gitignore`, and only as filter rules.

The source is a local directory or a public GitHub repository. `xraydir` does not clone a repository.

<img width="748" height="307" alt="image" src="https://github.com/user-attachments/assets/964ed025-f4e1-4549-99cb-a70cbc91331e" />

## Features

- Scans a local directory or a GitHub repository and writes one Markdown document.
- Limits the tree depth.
- Obeys `.gitignore` files, including nested files and `!` rules.
- Excludes `.git/` and generated folders such as `node_modules/` and `dist/` by default. Accepts more patterns with `--exclude`.
- Copies the tree to the clipboard. `--save` or `--output` writes a file, `--output -` writes to stdout.
- Accepts a branch, a tag, or a commit SHA as `--ref`. Uses `GITHUB_TOKEN` for private repositories.

## Who is it for?

For developers who:

- Document the structure of a project.
- Prepare structural context for a LLM.
- Inspect a repository without cloning it.
- Show the organization of a project to new team members.

## How to install

Run it in the target repository (folder) or any of its sub-directories:

```sh
npx xraydir
```

Or install directly from GitHub:

```sh
npx --package=github:Krusty84/xraydir xraydir
```

You can also download a package archive from [GitHub Releases](https://github.com/Krusty84/xraydir/releases).

## How to use

The examples use `xraydir` as the command name.

```sh
npx xraydir                                  # current directory
npx xraydir --save                           # write the file into the current directory
npx xraydir --depth 5                    # 5 nesting levels for scanning
npx xraydir ./my-project                     # local directory
npx xraydir https://github.com/user/repo     # GitHub repository
# for some corporate reasons
set NODE_USE_ENV_PROXY=1
set NODE_USE_SYSTEM_CA=1
npx xraydir https://github.com/user/repo --depth 4
```

Without options, `xraydir` asks nothing: it scans the current directory to depth 3 and copies the tree to the clipboard. It writes no file. Linux needs a display server (X11 or Wayland). Where there is no clipboard, `xraydir` prints the tree to stdout and writes a warning to stderr.

### Options

| Option | Description | Default |
|---|---|---|
| `[source]` | Local path or GitHub URL | `.` |
| `--depth <n>` | Maximum tree depth. `0` is the root. | `3` |
| `--exclude <glob>` | Exclude files or directories. Repeat the option to add patterns. | Default exclusions |
| `--save` | Write `<name>_structure_tree.md` into the current directory. | Off |
| `--output <path>` | Write the file to `<path>`. `-` writes to stdout. | None |
| `--ref <name>` | GitHub branch, tag, or commit | Default branch |
| `--help` | Show help | |
| `--version` | Show the version | |

### Output file name

With `--save`, the file is written into the current directory. `--save` and `--output` cannot be used together. The name comes from the source:

| Source | File |
|---|---|
| Local folder `my-project` | `my-project_structure_tree.md` |
| GitHub repository `user/repo`, default branch `main` | `repo_main_structure_tree.md` |
| GitHub repository, `--ref feature/login` | `repo_feature_login_structure_tree.md` |

Characters that a file name cannot hold, such as `/` in a branch name, become `_`.

Progress goes to stderr. `--output -` gives clean Markdown on stdout.

### Depth and exclusions

Depth `0` is the project root. Depth `1` shows its direct children. A directory at the depth limit shows `(N more)`, where `N` is the number of its visible direct children. `xraydir` does not read directories below the limit.

Local and GitHub scans use the same exclusion rules. An entry is hidden when one of these rules matches:

1. **Default exclusions.** They are always applied:
   `.git/` `node_modules/` `dist/` `build/` `coverage/` `.next/` `.cache/` `__pycache__/` `.venv/`
2. **`--exclude` patterns.** They use `.gitignore` syntax and are relative to the project root:

   | Pattern | Hides |
   |---|---|
   | `**/*.test.ts` | `*.test.ts` files at any depth |
   | `notes/` | directories named `notes` at any depth |
   | `docs/generated` | only `docs/generated` |
   | `!dist/` | nothing. It shows `dist/` again |

   A `!` pattern can show a default exclusion again. It cannot override a `.gitignore` rule.

3. **`.gitignore` files** (local scans only), including nested files and `!` rules. A deeper file decides before a shallower one. `xraydir` does not read an ignored directory.

Hidden files are shown, unless a rule hides them.

### Sources

A local scan:

- Skips symbolic links.
- Shows an unreadable directory as `(not readable)`, writes a warning to stderr, and continues.
- Does not list the output file.
- Lists all files that are not ignored, including untracked files.

A GitHub scan:

- Accepts `https://github.com/<owner>/<repository>`, with or without `.git`.
- Makes one request with `--ref` and two without it. The first request finds the default branch.
- Lists the files that are committed at the ref.
- Shows a Git submodule as `name/ (submodule)` and does not inspect it.

```sh
xraydir https://github.com/user/repo
xraydir https://github.com/user/repo.git --ref develop --depth 4
xraydir https://github.com/user/repo --ref v1.2.3 --output repo.md
```



