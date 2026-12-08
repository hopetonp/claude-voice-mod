# Install VoiceMesh from a prebuilt release

Give an AI agent with shell access on the target computer this request:

> Read https://github.com/hopetonp/claude-voice-mod/blob/main/INSTALL_WITH_CLAUDE.md. Download the latest published VoiceMesh Claude Mod archive for this computer from https://github.com/hopetonp/claude-voice-mod/releases, verify its checksum, extract it, and run its installer. Verify both Mods and the local host. Tell me when to restart Claude. Do not build from source.

## Instructions for Claude

Use a local agent session on the computer that will run VoiceMesh. Confirm that Claude Code or Claude Desktop Code and the `claude` CLI are installed. Chrome is required for voice media. On macOS, install [Chrome for Testing](https://developer.chrome.com/docs/automation-and-testing/download-test-binaries) in `~/Applications` or `/Applications` to keep the hidden media worker separate from the regular Chrome app; VoiceMesh prefers it when present. **Node.js 22.19 or later must already be installed** — VoiceMesh runs on the computer's own Node and does not ship one. If it is missing or older, the installer stops and says so; install Node from [nodejs.org](https://nodejs.org) (or `brew install node` / `winget install OpenJS.NodeJS`) and run it again. The prebuilt archive includes the settings app, both Mods, and their local host; Git, Rust, and C++ build tools are not needed on the target computer.

Open [GitHub releases](https://github.com/hopetonp/claude-voice-mod/releases) and select the release marked “Latest”. Do not filter for beta or prerelease status. Choose the asset matching the operating system and CPU:

| Computer | Release asset |
| --- | --- |
| Apple Silicon Mac | `voicemesh-claude-macos-arm64-<version>.zip` |
| Intel Mac | `voicemesh-claude-macos-x64-<version>.zip` |
| Windows x64 | `voicemesh-claude-win-x64-<version>.zip` |
| Ubuntu 24.04 x64 | `voicemesh-claude-linux-x64-<version>.tar.gz` |

Download the matching archive and `SHA256SUMS` from the same release. Compare the archive's SHA-256 hash with its entry in `SHA256SUMS` using `shasum -a 256` on macOS, `Get-FileHash -Algorithm SHA256` in PowerShell, or `sha256sum` on Ubuntu. Stop and report any mismatch. Extract the verified release asset into its own directory.

### macOS

Run `sh install.sh` from the extracted package directory. The installer copies the complete package to `~/Library/Application Support/VoiceMesh/ClaudeVoice`, registers the local host, and installs both Mods. Confirm that `release.json` matches the downloaded version and Mac architecture. Then check that `claude plugin list` shows `voicemesh-controls` and `voicemesh-said` enabled and `launchctl list com.voicemesh.claude-host` shows the host.

If macOS blocks the settings app because the release is unsigned, report the warning to the user. Apple provides an **Open Anyway** option in System Settings → Privacy & Security for software the user trusts.

### Windows

Extract the ZIP in Explorer or PowerShell. Run `install.ps1` from the extracted package directory in PowerShell. The installer copies the complete package to `%LOCALAPPDATA%\VoiceMesh\ClaudeVoice`, creates a Startup shortcut for the local host, and installs both Mods. Confirm that `release.json` matches the downloaded version and x64 architecture. Then check that `claude plugin list` shows both Mods enabled, a host process is running `app\scripts\launch-host.js`, and the Startup folder contains `VoiceMesh Claude Voice.lnk`.

If PowerShell blocks the downloaded script under its execution policy, ask the user to approve a process-scoped invocation with `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install.ps1`; do not change the computer-wide policy.

### Ubuntu 24.04 x64

Install the official Claude Desktop beta, the Claude Code CLI, Google Chrome Stable, and the Ubuntu package `libwebkit2gtk-4.1-0`. Run VoiceMesh's installer as your desktop user from a terminal in the graphical login session. [Install Claude Desktop](https://support.claude.com/en/articles/10065433-install-claude-desktop)

Extract the verified archive with `tar -xzf voicemesh-claude-linux-x64-<version>.tar.gz`. Run `sh install.sh` from its package directory. Confirm that `claude plugin list` shows both Mods and that `systemctl --user status voicemesh-claude-host.service` shows the launcher. Restart Claude to load the Mods. The host itself runs while Claude is open.

Report any installation or verification failure. Tell the user to restart Claude and open Voice settings to configure a provider key, model, and voice. Reinstalling preserves saved settings and credentials. Run the packaged `uninstall.sh` or `uninstall.ps1` to remove VoiceMesh while preserving saved settings and history. For an explicitly requested data purge, macOS supports `sh uninstall.sh --purge` and Windows supports `powershell.exe -File .\uninstall.ps1 -Purge`.

For developers who want to compile the Mod, see [Build from source](BUILD_FROM_SOURCE.md).
