# Publish prebuilt installers

The [Build installable packages](.github/workflows/release-packages.yml) workflow builds packages for macOS arm64, macOS x64, Windows x64, and Ubuntu 24.04 x64 on GitHub-hosted runners. It puts the three ZIPs, the Linux `.tar.gz`, and `SHA256SUMS` in a **draft** GitHub Release. Each archive includes the built settings app, local host, and both Claude Mods. The target computer must already have Node.js 22.19 or later.

1. Commit the intended source and set `.claude-plugin/plugin.json` to the release version.
2. Push a matching `v<version>` tag. The workflow rejects a tag that differs from the Mod version.
3. Wait for all four builds and the draft release job to pass. Download and test each platform's archive, including installation and a voice conversation.
4. Publish the draft release on GitHub. The [prebuilt installation guide](INSTALL_WITH_CLAUDE.md) then points users to it as the latest release.

To check archive creation without making a release, run the workflow manually from GitHub Actions. Manual builds keep the archives as workflow artifacts.

## npm beta installer

The `npm` job in `release-packages.yml` publishes `npm-installer/` using npm trusted publishing (GitHub OIDC). Configure the npm package's trusted publisher for `hopetonp/claude-voice-mod` and workflow filename `release-packages.yml`, with direct publishing allowed. No npm token is used.

Keep `npm-installer/package.json` at the Mod release version. Publishing a GitHub release triggers the npm job. It checks the release version, verifies each archive against both `SHA256SUMS` and GitHub's asset digest, writes those checksums into the npm installer, then synchronizes `latest` and `beta`. To publish for an existing release, run the workflow manually with `publish_npm_tag` set to its tag. Leave the input blank to build packages for testing.

Releases published by another workflow using `GITHUB_TOKEN` do not trigger a second workflow. In that case, dispatch the npm job explicitly after publishing the GitHub release.
