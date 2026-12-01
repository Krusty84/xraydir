# xraydir

Generate a Markdown directory tree from a local project or a GitHub repository.

## What Is This?

`xraydir` is a CLI tool. It writes the structure of a project into one Markdown document: a tree of directory and file names, and a summary.

`xraydir` reads **names and paths only**. It never opens, downloads, or prints file contents. Locally, it opens only `.gitignore`, and only as filter rules.

The source is a local directory or a public GitHub repository. `xraydir` does not clone a repository.

The generated document has three parts:  

**Source** gives the project name and its type.\
**Directory Tree** gives the tree.\
**Summary** gives the number of directories and files that are shown, and the maximum depth. For a GitHub repository, the Source part also gives the ref.

<img width="748" height="574" alt="image" src="https://github.com/user-attachments/assets/f17d581b-aeb7-44c8-9bba-cd58c000ee42" />

## Features

- Scans a local directory or a GitHub repository and writes one Markdown document.
- Reads file and directory names only.
- Limits the tree depth. A directory at the limit shows `(N more)` instead of its children.
- Asks for the depth in a terminal. `--depth` or `--no-interactive` skips the question.
- Obeys `.gitignore` files, including nested files and `!` rules.
- Excludes `.git/`, `node_modules/`, `dist/`, `build/`, `coverage/`, `.next/`, `.cache/`, `__pycache__/`, and `.venv/` by default. Accepts more patterns with `--exclude`.
- Sorts directories before files, by name, without regard to case. The output has no timestamp and is the same on every system.
- Writes to a file or to stdout. `xraydir` replaces an existing file safely.
- Skips symbolic links. Marks a directory it cannot read as `(not readable)` and continues.
- Reads GitHub through the Git Trees API only.
- Accepts a branch, a tag, or a commit SHA as `--ref`. Uses `GITHUB_TOKEN` for private repositories.
- Shows a Git submodule as `name/ (submodule)` and does not inspect it.

## Who is it for?

For developers who:

- Document the structure of a project.
- Prepare structural context for a large language model (LLM).
- Inspect a repository without cloning it.
- Show the organization of a project to new team members.

## How to install

For a published npm release, run the wizard from the target repository (folder) or any of its subdirectories:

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
xraydir                                  # current directory
xraydir ./my-project                     # local directory
xraydir https://github.com/user/repo     # GitHub repository
```

Without options, `xraydir` scans to depth 3 and writes `xraydir.md` into the current directory.

### Options

| Option | Description | Default |
|---|---|---|
| `[source]` | Local path or GitHub URL | `.` |
| `--depth <n>` | Maximum tree depth. `0` is the root. | `3` |
| `--exclude <glob>` | Exclude files or directories. Repeat the option to add patterns. | Default exclusions |
| `--output <path>` | Output file. `-` writes to stdout. | `xraydir.md` |
| `--ref <name>` | GitHub branch, tag, or commit | Default branch |
| `--no-interactive` | Do not prompt | Off |
| `--help` | Show help | |
| `--version` | Show the version | |

### Interactive mode

Without `--depth`, and in a terminal, `xraydir` asks for the depth:

```text
$ xraydir
Project: ./my-project
? Directory depth (default 3): 3

Scanning project...
✓ 4 directories, 6 files shown
✓ Output: xraydir.md
```

- Press Enter to accept the default.
- Type a non-negative integer. An invalid answer is asked again.
- Press Ctrl+C or Ctrl+D to cancel.

`xraydir` does not prompt with `--no-interactive`, with a given `--depth`, or without a terminal. Then the depth is 3.

Prompts and progress go to stderr. `--output -` gives clean Markdown on stdout.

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

```sh
xraydir https://github.com/user/repo
xraydir https://github.com/user/repo.git --ref develop --depth 4
xraydir https://github.com/user/repo --ref v1.2.3 --output repo.md
```

Without a token, GitHub allows 60 requests per hour. `GITHUB_TOKEN` gives access to private repositories and a higher rate limit.



