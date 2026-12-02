# VoiceMesh controls for Claude Code

VoiceMesh adds a voice panel to Claude Code. It connects to the VoiceMesh desktop host on the same computer. The host is installed separately with the [VoiceMesh installer](https://github.com/hopetonp/claude-voice-mod/releases/latest). The companion `voicemesh-said` Mod renders captions without starting a Claude turn. Both Mods are included with the VoiceMesh installer.

The controls Mod reads the host's loopback address and bearer token from the VoiceMesh user data directory. It accepts only a bare `http://127.0.0.1:<port>` origin and disables redirects. Bridge requests exchange voice state, captions, speech controls, the selected session ID and working directory, and Claude's replies and progress for voice requests. The bridge token is sent only to the local host. The host and audio client connect to the voice and classification providers the user configures.

The Mod submits requests routed to Claude as user prompts in the selected session. Claude's usual tool permissions apply. For voice-owned turns, the `turn.step` hook forwards Claude's response stream unchanged and can report up to 1,000 characters of visible progress text to the local host. It does not add or approve tool calls. The Mod uses the fixed `voice-said` command for completed captions and can start the installed macOS or Windows VoiceMesh launcher when Claude Desktop opens.

Licensed under MIT.
