# Contributing

Start with a fresh source checkout and the [fictional board](README.md#try-grind). The [development guide](docs/development.md) maps changes to tests and explains how to refresh screenshots. Never use a personal job-search folder for a pull request.

1. Report a reproducible problem or propose a change in an issue. For anything sensitive follow [SECURITY.md](SECURITY.md).
2. Work on a focused branch. Keep prompts, consent checks and data formats compatible. Add a regression test that exercises the changed behavior with synthetic data.
3. Run `npm ci --ignore-scripts --no-audit --no-fund` and `npm test` on macOS. The server tests need permission to bind to loopback. Describe any checks you could not run.
4. Inspect the diff and staged paths. Leave credentials, profile data, real applications, private URLs and logs out. Explain the origin and license of third-party material. Only offer work you can contribute under the project's license.
5. Link the issue in the pull request with `Closes #123`, replacing the example number. Describe the user impact, tests and any changes to data, network activity or permissions. Maintainers squash approved changes and retain co-author trailers.

Changes to real submissions or unattended jobs require a review of confirmation, cancellation, retries and duplicate handling. Use test doubles for providers. Never send a real application during testing.
