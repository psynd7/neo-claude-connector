# Changelog

## 1.3.1 — 2026-12-12
- Developer credited by GitHub name (psynd7) throughout.

## 1.3.0 — 2026-12-12
- Fixed: NEO Pocket's iCloud Drive library (`iCloud~com~hughhowey~neo~pocket/Documents/NEO Library`) was looked for one folder too high, so it was never found.
- Fixed: an unfilled "NEO library folder" setting (`${user_config.library_dir}`) is treated as empty instead of as a folder name.
- The library is looked up again on every request, so it's found without restarting Claude once it appears or moves.
- Choosing the folder that holds `NEO Library` works too.
- "Library not found" lists every folder checked and, on a Mac, how to give Claude access to protected folders.
- New `neo_create_book` tool: makes a new, empty book on a shelf exactly as NEO does, so Claude can start a book and then add chapters.
- The write setting is now called "Allow adding books and chapters" (same switch, `NEO_ALLOW_WRITES`).

## 1.2.0 — 2026-12-12
- No dependencies: the server now uses only Node.js built-ins (`server/mcp.js` speaks MCP over stdio).
- Claude plugin: `.claude-plugin/plugin.json`, a marketplace entry and a skill, so it installs in Claude Code and can be listed in Claude's directory.
- New icon, developer details, privacy policy and full documentation.
- Tests no longer need any packages.

## 1.1.0 — 2026-12-12
- Footnotes shown as `[^n]` with their text under the chapter.
- ⚑ placeholders shown inline with their notes.
- Screenplays laid out as scripts.
- Section card notes, loose cards and per-chapter notes pages read correctly.
- Word counts leave out footnote and placeholder marks.
- Search shows one result per paragraph.
- Tested against a library written by NEO 2.0.2's own file code.

## 1.0.0 — 2026-12-12
- First version: list books, read chapters and manuscripts, read notes and Darlings, search, add a chapter.
