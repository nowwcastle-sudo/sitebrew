# Contributing to Sitebrew

Thanks for taking the time to help. Sitebrew is a small project, and every bug report, idea and pull request is welcome.

## Ways to help

- **Report a bug.** Open an issue with what you did, what you expected and what happened. The output of `npx -y sitebrew preflight --json` helps a lot. Remove any key values first.
- **Suggest an idea.** Open an issue and describe the site or the problem you have in mind.
- **Add a recipe or a block.** The steps are in [docs/guides/add-recipe.md](docs/guides/add-recipe.md).
- **Translate.** The READMEs come in five languages. Fixes to any of them are welcome.

For a large change, please open an issue first so we can agree on the direction before you spend time on it.

## The repository

| Path | What it is |
|---|---|
| `packages/sitebrew/` | The Site IR engine, open-design compiler, Studio, QA, and MCP server |
| `packages/create-sitebrew/` | The `npx create-sitebrew` installer |
| `plugins/sitebrew/` | The Claude Code and Codex plugin (`new`, `revise`, `deliver`) |
| `registry/factory/`, `references/` | Design sources (UI components, style axes, recipes, palettes, textures) |
| `ci/` | Version, release-integrity, and plugin-directory verification scripts |

See [CLAUDE.md](CLAUDE.md) for the full repository overview.

## Set up

You need Node 22.12.0 or newer (`24.13.0` or newer recommended, and required for server output / Launch Add-on), npm, and Git. Sitebrew is built and tested on Windows, macOS, and Linux.

```bash
git clone https://github.com/nowwcastle-sudo/sitebrew.git
cd sitebrew
npm test
```

## Make a change

- **Edit sources, then sync bundled assets.** If you change files in `registry/factory/` or `references/`, run `npm run sync:assets` so `packages/sitebrew/assets/` stays in sync. `npm run check:assets` verifies parity.
- **No fixed shape values in parts or blocks.** Radius, spacing and color come from the style-axis hooks.
- **No real brand or company names** in recipes, archetypes or sample copy. Use an invented name marked as an example.
- **Never commit a key.** Keys live in environment variables. Code and docs only check whether a key is set.
- **Plugin changes need a new version.** If you change a file in `plugins/sitebrew/`, raise the version with `node ci/bump-version.mjs X.Y.Z`. Claude Code updates an installed plugin only when the number goes up, and the `version-bump` check reminds you.

## Before you open a pull request

Run the repository checks:

```bash
npm test
npm run check:assets
npm run plugin:test
npm run version:check
node --test ci/*.test.mjs
node ci/directory-check.mjs --repo . --plugin plugins/sitebrew
```

Then open the pull request with a short description of what changed and why. For a visual change, a screenshot helps. Keep each pull request to one topic. The CI must be green before a merge.

## Security

Please do not put the details of a security problem in a public issue. Open an issue that only says you found one, and a maintainer will contact you.

## License

By contributing, you agree that your contribution is licensed under the [MIT License](LICENSE).
