---
name: neo-library
description: Use when the writer asks about their NEO books — reading, summarising, critiquing, searching or continuity-checking a manuscript, chapter, outline, notes or Darlings kept in NEO (Hugh Howey's writing app), or creating a new book or adding a new chapter to one.
---

# Working with a writer's NEO library

NEO keeps each book as plain files on the writer's computer. The `neo-library` tools read them.

## Find the book first

1. Call `neo_list_books` to see shelves, titles, word counts and goals.
2. Call `neo_get_book` for the table of contents. Chapters can be named by position (`3`), heading (`Prologue`, `Chapter 2`) or id.

## Read only what the task needs

- One chapter: `neo_read_chapter`.
- Whole book or a run of chapters: `neo_read_manuscript`. Long books stop at `max_chars`; continue with `from_chapter`.
- Notes, Outline page, chapter notes pages, outline cards, placeholders (⚑) and Darlings: `neo_read_notes`.
- A name, phrase or pattern across the book or library: `neo_search` (set `include_notes` to search notes and Darlings too).

In the text the tools return, `***` is a scene break, `*word*` is italics, `[^1]` is a footnote listed under the chapter, and `[⚑ note]` is a placeholder the writer left to fix later.

## Respect the writer's words

- The words are the writer's. Quote them accurately and never present your rewrite as theirs.
- Feedback is about helping them finish the book: be specific, cite the chapter, and keep their voice.
- `neo_create_book` makes a new, empty book on a shelf; follow it with `neo_add_chapter`. Both only work if the writer turned on "Allow adding books and chapters".
- `neo_add_chapter`: ask before using it (and before `neo_create_book`), show the text first, and tell them where it went. It never changes existing chapters; to change one, give the writer the new text to paste into NEO themselves.
