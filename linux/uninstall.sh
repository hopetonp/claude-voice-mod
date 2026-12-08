#!/bin/sh
set -eu

if [ "$(id -u)" = 0 ] || [ "$#" -ne 0 ]; then
  echo 'Run sh uninstall.sh as your desktop user, without sudo.' >&2
  exit 1
fi
unit=voicemesh-claude-host.service
unit_path="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/$unit"
if [ -f "$unit_path" ]; then
  systemctl --user disable --now "$unit"
  rm -f -- "$unit_path"
  systemctl --user daemon-reload
fi
claude plugin uninstall voicemesh-controls@voicemesh-local --keep-data -y
claude plugin uninstall voicemesh-said@voicemesh-local --keep-data -y
claude plugin marketplace remove voicemesh-local
rm -rf -- "$HOME/.local/share/VoiceMesh/ClaudeVoice"
echo 'VoiceMesh uninstalled. Saved settings and history were preserved.'
