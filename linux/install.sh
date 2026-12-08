#!/bin/sh
set -eu

fail() { printf '%s\n' "$1" >&2; exit 1; }

[ "$(uname -sm)" = 'Linux x86_64' ] || fail 'This package requires Linux x64.'
[ "$(id -u)" != 0 ] || fail 'Run this installer as your desktop user, without sudo.'
source_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
destination="$HOME/.local/share/VoiceMesh/ClaudeVoice"
unit=voicemesh-claude-host.service
unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
marketplace="$destination/plugin-marketplace"

[ "$source_dir" != "$destination" ] || fail 'Run install.sh from the extracted package directory.'
[ -f "$source_dir/app/host/server.js" ] && [ -d "$source_dir/plugin-marketplace" ] &&
  [ -f "$source_dir/$unit" ] || fail 'Incomplete VoiceMesh package.'
settings="$source_dir/app/settings-window/src-tauri/target/release/voicemesh-settings-window"
[ -x "$settings" ] || fail 'VoiceMesh Settings is missing or is not executable.'
command -v claude >/dev/null 2>&1 || fail 'Install Claude Code CLI before installing the VoiceMesh Mods.'
command -v claude-desktop >/dev/null 2>&1 || fail 'Install the official Claude Desktop package before installing VoiceMesh.'
command -v google-chrome-stable >/dev/null 2>&1 || fail 'Install Google Chrome Stable to provide voice input and playback.'
if ! libraries=$(ldd "$settings") || printf '%s\n' "$libraries" | grep -Fq 'not found'; then
  fail 'VoiceMesh Settings needs the Ubuntu package libwebkit2gtk-4.1-0 and its dependencies.'
fi
minimum=$(cat "$source_dir/app/scripts/node-minimum")
node_command=${1-}
[ -n "$node_command" ] || node_command=$(command -v node) || fail "Install Node.js $minimum or later before running this installer."
node_path=$("$node_command" "$source_dir/app/scripts/node-requirement.cjs" --resolve)
systemctl --user show-environment >/dev/null || fail 'Run the installer from your Ubuntu graphical login with a systemd user session.'

mkdir -p "$(dirname "$destination")" "$unit_dir"
staged=$(mktemp -d "$destination.stage.XXXXXX")
trap 'rm -rf -- "$staged"' EXIT
cp -R "$source_dir/." "$staged"
printf '%s\n' "$node_path" > "$staged/app/node-path.txt"
if [ -f "$unit_dir/$unit" ]; then systemctl --user stop "$unit"; fi
rm -rf -- "$destination"
mv -- "$staged" "$destination"

claude plugin uninstall voicemesh-controls@voicemesh-local --keep-data -y >/dev/null 2>&1 || true
claude plugin uninstall voicemesh-said@voicemesh-local --keep-data -y >/dev/null 2>&1 || true
claude plugin marketplace remove voicemesh-local >/dev/null 2>&1 || true
claude plugin marketplace add "$marketplace"
claude plugin install voicemesh-controls@voicemesh-local -y
claude plugin install voicemesh-said@voicemesh-local -y

cp "$destination/$unit" "$unit_dir/$unit"
systemctl --user daemon-reload
systemctl --user enable --now "$unit"
printf 'VoiceMesh installed at %s. Restart Claude Desktop to load the Mods.\n' "$destination"
