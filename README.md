<p align="center"><img src="assets/icon.png" width="128" alt="NEO Library icon"></p>

<h1 align="center">NEO Library for Claude</h1>

<p align="center">Let Claude read, search and discuss the books you write in <a href="https://hughhowey.com/neo/">NEO</a>, Hugh Howey's free writing app.</p>

<p align="center">
<a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
<a href="https://github.com/psynd7/neo-claude-connector/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/psynd7/neo-claude-connector"></a>
<a href="https://github.com/psynd7/neo-claude-connector/actions/workflows/ci.yml"><img alt="Tests" src="https://github.com/psynd7/neo-claude-connector/actions/workflows/ci.yml/badge.svg"></a>
</p>

## Description

NEO keeps every book as plain files on your computer: one folder per book, chapters as HTML, details as JSON. This connector lets Claude open that library so you can ask about your own writing in plain language — "summarise chapter 4", "where did I first mention the red door?", "check the timeline across the whole book", "what's in my Darlings?".

It runs entirely on your computer. Nothing is uploaded anywhere except what Claude reads to answer you, in the conversation you're having. It is free and open source under the MIT License.

> An independent project. It is not made or endorsed by Hugh Howey, the NEO project, or Anthropic. NEO itself is © Hugh Howey and MIT-licensed at [github.com/hughhowey/neo](https://github.com/hughhowey/neo).

## Features

- **Your whole library at a glance** — every shelf and book, with word counts, word goals and last-edited dates.
- **Read a chapter or a whole manuscript** — as clean text with chapter headings, scene breaks (`***`), *italics*, footnotes and ⚑ placeholders kept. Screenplays come out in script layout.
- **Everything around the book** — the Notes and Outline pages, per-chapter notes pages, outline cards, loose cards, placeholders and Darlings (the passages you cut but kept).
- **Search** — a word, phrase or regular expression across one book or every book, with the chapter it's in.
- **Create a book and add chapters (optional, off by default)** — Claude can create a *new*, empty book on one of your shelves and add *new* chapters to a book. It never edits or deletes anything you've written, and NEO picks the chapter up even while it's open.
- **Finds your library by itself** — the folder NEO remembers, NEO Pocket's iCloud Drive library (shared with your iPhone and iPad), or Documents/NEO Library. It looks again on every request, so a library that appears later is found without restarting Claude.
- **No dependencies** — about 650 lines of readable JavaScript using only Node.js's built-ins. Nothing is downloaded when it runs.

## Installation

Pick the one that matches how you use Claude.

### Claude Desktop (Mac or Windows) — one click

1. Download **NEO-Library.mcpb** from the [latest release](https://github.com/psynd7/neo-claude-connector/releases/latest).
2. Double-click it (or drag it onto Claude Desktop's **Settings → Extensions** window) and choose **Install**.
3. Start a new chat and ask: *"List my NEO books."*

Claude Desktop shows a warning for every extension that isn't in Anthropic's directory: that it will have access to your computer and that the developer isn't verified. That's a general notice, not something this extension does. In practice it only reads your NEO library folder, and only writes there if you turn on "Allow adding books and chapters". The full source is in this repository for anyone to check.

### Claude Code

```
/plugin marketplace add psynd7/neo-claude-connector
/plugin install neo-library@neo-library-tools
```

Needs Node.js 18 or newer on your computer.

### Claude directory

A listing in Anthropic's plugin directory has been requested. Once it's approved you'll be able to add **NEO Library** from **Customize** in Claude. This section will be updated when it's live.

### Any other MCP app (manual set-up)

Clone or download this repository, then point your app at the server. For example, in Claude Desktop's `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "neo-library": {
      "command": "node",
      "args": ["/path/to/neo-claude-connector/server/index.js"],
      "env": { "NEO_LIBRARY_DIR": "", "NEO_ALLOW_WRITES": "false" }
    }
  }
}
```

## Configuration

| Setting | What it does | Default |
|---|---|---|
| **NEO library folder** (`NEO_LIBRARY_DIR`) | Where your NEO library is. Leave it empty to find it automatically. In NEO, **File → Library Folder…** shows where yours is. | found automatically |
| **Allow adding books and chapters** (`NEO_ALLOW_WRITES`) | Lets Claude create new books and add new chapters. Existing chapters are never changed. | off |

When the folder is left empty, the connector looks in this order: the custom folder saved in NEO's own settings (File → Library Folder…), NEO Pocket's iCloud Drive folder on a Mac (`~/Library/Mobile Documents/iCloud~com~hughhowey~neo~pocket/Documents/NEO Library`), `Documents/NEO Library`, `iCloud Drive/NEO Library`, `~/NEO Library`, and `OneDrive/Documents/NEO Library` on Windows. If you pick the folder that *holds* `NEO Library`, it finds the library inside it.

## Usage examples

**1. Get your bearings**
> *"What's on my NEO shelves, and how close is my novel to its word goal?"*

Claude lists your shelves and books with word counts and goals.

**2. Read and get feedback on a chapter**
> *"Read chapter 3 of my novel and tell me where the pacing drags. Quote the lines."*

Claude reads the chapter and gives feedback tied to your actual sentences.

**3. Check continuity across the whole book**
> *"Search my book for every mention of my main character's age and tell me if they contradict each other."*

Claude searches all chapters and lists each mention with its chapter.

**4. Work from your notes**
> *"Read my outline cards and placeholders, and list what's still unresolved."*

Claude gathers your cards and the ⚑ placeholders you left and lists what's still open.

**5. Draft a new chapter (writing turned on)**
> *"Draft an epilogue in my style and, once I approve it, add it to the end of the book."*

Claude shows you the draft first and adds it as a new chapter only after you say yes.

## Tools

| Tool | What it does | Changes files? |
|---|---|---|
| `neo_list_books` | Shelves and books, with word counts and goals | No |
| `neo_get_book` | One book's details and table of contents | No |
| `neo_read_chapter` | One chapter, as text or NEO's HTML | No |
| `neo_read_manuscript` | A whole book or a range of chapters | No |
| `neo_read_notes` | Notes, Outline, chapter notes pages, cards, placeholders, Darlings | No |
| `neo_search` | Search one book or the whole library | No |
| `neo_create_book` | Create a new, empty book (only when allowed) | Makes one book folder the way NEO does, puts it on a shelf in `library.json` (keeping a `.bak`), and updates `_catalog.txt` |
| `neo_add_chapter` | Add a new chapter (only when allowed) | Adds one chapter file and updates the book's chapter list |

## Privacy policy

The short version: your writing stays on your computer. This connector makes **no network connections**, collects no analytics and sends nothing to the developer. Claude sees only what it reads to answer you, and that is handled under the privacy terms of the Claude app you're using. Full policy: [PRIVACY.md](PRIVACY.md).

## Support

- Questions and bug reports: [open an issue](https://github.com/psynd7/neo-claude-connector/issues).
- Security problems: see [SECURITY.md](SECURITY.md).

## Troubleshooting

- **"NEO library not found"** — the message lists every folder it checked. Open NEO, choose **File → Library Folder…** to see where your books are, and enter that folder in the extension's settings. On a Mac, if the folder is right but still not found, give Claude access in **System Settings → Privacy & Security → Files and Folders** (Documents and iCloud Drive are protected folders).
- **Writing in NEO Pocket on iPhone or iPad** — NEO on the Mac must use NEO Pocket's iCloud Drive folder (NEO offers this once NEO Pocket has run on your phone; it's also under File → Library Folder…). New books and chapters then reach the phone when iCloud syncs.
- **A chapter reads as empty on a Mac with iCloud** — the file may not be downloaded yet. Open the book in NEO once, or in Finder choose **Download Now** on the library folder.
- **The new chapter doesn't show in NEO** — NEO picks it up the next time it checks the disk. Close and reopen the book if you don't want to wait.
- **Claude Code says `node` isn't found** — install Node.js 18 or newer from [nodejs.org](https://nodejs.org). (The Claude Desktop extension doesn't need this; Claude Desktop brings its own.)

## How it works

NEO stores a library like this (see NEO's [main.js](https://github.com/hughhowey/neo/blob/main/main.js)):

```
NEO Library/
├── library.json                 shelves, author name, settings
└── book-<title>-<id>/
    ├── book.json                title, author, chapter order, titles, kinds, card notes
    ├── chapters/<chapter-id>.html  one chapter: <p> paragraphs, <p class="scene-break">
    ├── notes.html, outline.html, notes-<chapter-id>.html
    ├── darlings.json, stickies.json
```

The connector reads those files. When adding a chapter it writes a new chapter file, keeps a `.bak` copy of `book.json`, and adds the chapter to `chapterOrder`, which is the same way NEO adds a chapter from another device. The test suite runs against a library written by NEO 2.0.2's own file code.

## Development

```
git clone https://github.com/psynd7/neo-claude-connector.git
cd neo-claude-connector
npm test          # runs the end-to-end tests (no install step needed)
npm run pack      # builds NEO-Library.mcpb
```

See [CONTRIBUTING.md](CONTRIBUTING.md). Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## Licence

[MIT](LICENSE) © 2026 Paul Sinyinda. Free to use, change and share.
