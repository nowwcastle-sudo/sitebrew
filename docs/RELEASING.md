# Releasing

One tag `vX.Y.Z` covers the repository root, `plugins/sitebrew`, the MCP runtime `sitebrew` in `packages/sitebrew`, `packages/create-sitebrew`, `get.ps1`, `install.ps1`, and both marketplace files. `ci/check-single-version.mjs` verifies that every location shares one release version and matching Node/npm engine floors.

Cut a version `X.Y.Z` from `main`, top to bottom. If one step fails, do not tag.

1. **Bump the release version.** Run `node ci/bump-version.mjs X.Y.Z`. It updates root `package.json`, `package-lock.json`, `packages/sitebrew/package.json`, `packages/create-sitebrew/package.json`, `AGENT_INSTALL.md`, the plugin manifests and MCP pins, marketplace versions, `get.ps1` / `install.ps1` version and installer SHA-256, `packages/create-sitebrew/lib/constants.mjs`, and the `guides` entry in `plugins/sitebrew/compat.json`. `status: "pending-release"` records that the compat row was written before its tag existed. Use `released` for historical rows. Step 7b replaces the preceding commit and refreshes `kitIntegrity`.
2. **Sync bundled assets.** If `registry/factory/` or `references/` changed (or `packages/sitebrew/scripts/external-versions.json` was updated), run `npm run sync:assets` and commit the updated files under `packages/sitebrew/assets/` together with the bump.
3. **Update the README in all five languages.** Update `README.md` (English, default), `README.ko.md`, `README.zh-CN.md`, `README.es.md`, and `README.ja.md` with the new release row at the top of each release history table. Code blocks must stay byte-identical across the five files.
4. **Check the single version.** `node ci/check-single-version.mjs --tag vX.Y.Z` must print `ok`.
5. **Run all gates.**
   - `npm run check:assets`
   - `npm test`
   - `npm run plugin:test`
   - `node --test ci/*.test.mjs`
   - `node ci/directory-check.mjs --repo . --plugin plugins/sitebrew`
   The release-installer source assertion (`ci/release-install.test.mjs`) verifies that the SHA-256 embedded in `get.ps1` matches the exact LF bytes of `install.ps1`. Update the digest via `node ci/bump-version.mjs X.Y.Z` whenever `install.ps1` changes.
6. **Commit and tag.** `git commit -m "chore(release): vX.Y.Z"`, then `git tag -a vX.Y.Z -m "<summary>"`. Write the tag summary in the same words as the release history row.
7. **Push.** `git push origin main`, then `git push origin vX.Y.Z`. A push to `main` also reaches the plugin directory and the claude.ai organization sync through their GitHub webhook, so push to `main` only what you mean to release.
7b. **Pin every installer to the tag's commit.** A tag can be moved by anyone with write access; a commit address cannot. After the tag is pushed, run `node ci/fill-install-commit.mjs vX.Y.Z` on `main` (it reads the commit with `git rev-parse vX.Y.Z^{commit}`; `--commit <sha>` gives it directly). It replaces the PowerShell install line in the five READMEs and `AGENT_INSTALL.md` with `$env:SITEBREW_COMMIT = '<sha>'; irm …/sitebrew/<sha>/get.ps1 | iex; Remove-Item Env:SITEBREW_COMMIT`, records the same SHA in `packages/create-sitebrew/lib/constants.mjs` and `plugins/sitebrew/compat.json`, and refreshes `kitIntegrity` (`packages`, `packageJson`, `packageLock`) from that commit. `get.ps1` verifies the exact `install.ps1` bytes before parsing them; every installer fetches the immutable commit and rejects a different identity before using downloaded code. Run `npm test`, `node --test ci/*.test.mjs`, and `npm run version:check`, then commit (`docs(release): vX.Y.Z installers pinned to <short sha>`) and push `main`. Until this step, the tagged READMEs continue to show the preceding release's immutable PowerShell line; never replace it with a tag URL.
8. **Publish the GitHub release.** `gh release create vX.Y.Z --verify-tag --title "Sitebrew vX.Y.Z" --notes-file <file>`, with the tag summary as the notes. A tag alone shows no entry on the Releases page.
9. **Publish the npm packages.** Publish `sitebrew` from `packages/sitebrew` and `create-sitebrew` from `packages/create-sitebrew`. Publish only after Step 7b is committed and `ci/release-install.test.mjs` confirms that the installer's recorded commit matches every published install line.
