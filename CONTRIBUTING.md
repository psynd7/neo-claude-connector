# Contributing

Thanks for helping. Bug reports, fixes and ideas are all welcome.

## Ground rules

- **The writer's words come first.** Nothing may change or delete text a writer has written. New writing features must add, never overwrite, and must stay off unless the writer turns them on.
- **No dependencies.** The server uses only Node.js built-ins so anyone can read all of it and nothing is downloaded when it runs.
- **No network.** The connector must never open a network connection.
- **Follow NEO's file format.** It's defined by NEO itself ([github.com/hughhowey/neo](https://github.com/hughhowey/neo), mainly `main.js`). If NEO changes, the connector follows.

## Making a change

1. Fork the repository and create a branch.
2. Make your change in `server/`.
3. Add or update a test in `test/connector.test.js`, and run `npm test`.
4. Add a line to `CHANGELOG.md`.
5. Open a pull request saying what changed and why.

## Releasing (maintainers)

1. Raise the version in `package.json`, `manifest.json`, `.claude-plugin/plugin.json` and `VERSION` in `server/index.js`.
2. Commit, then publish a release named for the version (for example `v1.2.0`) on GitHub, or push a `v*` tag.
3. GitHub Actions runs the tests, builds `NEO-Library.mcpb` and attaches it to the release.
