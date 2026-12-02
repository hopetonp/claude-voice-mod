# VoiceMesh controls for Claude Code

VoiceMesh adds a voice panel to Claude Code. It connects to the VoiceMesh desktop host on the same computer. The host is installed separately with the [VoiceMesh installer](https://github.com/hopetonp/claude-voice-mod/releases/latest). The companion `voicemesh-said` Mod renders captions without starting a Claude turn. Both Mods are included with the VoiceMesh installer.

## Local data and network access

The Mod reads `~/.claude/voicemesh-controls/connection.json` (under the user profile on Windows). The file contains the local host address and a bearer token. Every Mod HTTP request goes to IPv4 loopback at `http://127.0.0.1:<port>`. The port comes from that file and must be an integer between 1 and 65535. Requests do not follow redirects. The Mod sends the bearer token only to the loopback host and keeps caption history and pending completion records in Claude's Mod store.

The loopback host exchanges session IDs and the working directory, voice state and controls, voice requests and captions, voice settings including keys you enter, and Claude's answers to voice requests. The host and audio client separately connect to the providers you configure. Depending on your settings, those providers can receive microphone audio, transcripts, classification context, or Claude's answers and visible progress for spoken playback. The installed VoiceMesh launcher manages host startup outside Claude.

## Prompts, captions, and tool hooks

- In hands-free mode, the Mod submits the routed spoken request as user text in the selected Claude session. In review mode, the Mod fills the composer so you can review the text and submit it yourself. Claude's normal tool permissions apply.
- To put a completed caption into the chat timeline, the Mod calls the fixed `voice-said` command with the speaker and caption text as arguments. The companion Mod renders those arguments as a caption bubble without a model turn. A bridge response cannot choose the command name.
- The `turn.step` hook preserves the next hook's streamed chunks and return value. It can send up to 1,000 characters of visible answer text to the loopback host when a voice-owned main-agent step has a tool call and milestone playback is enabled. It does not forward reasoning chunks, tool arguments, or tool results. The host also enforces the progress preference.
- The `tool.call` hook passes denied calls through unchanged. After an allowed tool call on the matching voice-owned main-agent turn, it may append a spoken correction as text in the context. It does not change the tool name, arguments, result, or permission decision. The separate spoken stop control can abort the current voice-owned turn.

Licensed under MIT.
