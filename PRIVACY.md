# Privacy policy — NEO Library for Claude

_Last updated: 12 December 2026_

NEO Library for Claude ("the connector") is free, open-source software by Paul Sinyinda. This policy explains what it does with your data.

## What the connector reads

When Claude calls one of its tools, the connector reads files in your NEO library folder on your own computer: `library.json`, each book's `book.json`, chapter files, notes and outline pages, `darlings.json` and `stickies.json`. It also reads NEO's own `settings.json` to find a custom library folder. It reads nothing else.

## What it writes

Nothing, unless you turn on **Allow adding books and chapters**. Then, only when Claude creates a book, it makes one new book folder, adds it to a shelf in `library.json` (keeping a `library.json.bak` copy) and updates `_catalog.txt`. Only when Claude adds a chapter, it writes one new chapter file in that book's `chapters` folder, updates that book's `book.json`, and keeps a `book.json.bak` copy beside it. It never changes or deletes existing chapters.

## What it sends

- The connector makes **no network connections** of any kind.
- It collects **no analytics, telemetry or usage data**, and sends nothing to the developer or anyone else.
- What a tool returns goes to the Claude app you're using, as part of your conversation. From there it's handled under Anthropic's privacy policy for that app: <https://www.anthropic.com/legal/privacy>.

## What it stores

Nothing of its own. It keeps no logs, caches or copies outside your NEO library folder.

## Children

The connector isn't aimed at children and collects no personal data from anyone.

## Changes

Changes to this policy are made in this file, and its history is public in this repository.

## Contact

Open an issue at <https://github.com/psynd7/neo-claude-connector/issues>.
