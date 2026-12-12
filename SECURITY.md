# Security

## What the connector can do

- Read files inside your NEO library folder, and NEO's `settings.json`.
- Only if you turn on **Allow adding chapters**: create new chapter files and update `book.json` in that folder.
- Nothing else. It opens no network connections and runs no other programs.

Names that would reach outside the library folder (such as `..` or paths with slashes) are refused.

## Reporting a problem

Please report security problems privately through GitHub: **Security → Report a vulnerability** on this repository. You'll get a reply within a week. Please don't open a public issue for a security problem.
