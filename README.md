# Obsidian Claude Code Chat

Chat with [Claude Code](https://docs.anthropic.com/en/docs/claude-code) directly inside Obsidian — with full file system access, shell commands, and tool capabilities.

![Plugin Type](https://img.shields.io/badge/plugin-custom_view-blue)
![Platform](https://img.shields.io/badge/platform-desktop%20only-lightgrey)

## Features

- **Native Claude Code CLI** — runs the real `claude` process, not just API calls
- **Full Tool Access** — read/write vault files, execute commands, use all Claude Code tools
- **Conversation Continuity** — `--continue` flag keeps chat context across messages
- **Markdown Rendering** — responses render with syntax highlighting, lists, blockquotes
- **New Chat** — start fresh conversations anytime

## Requirements

- [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code/overview) installed and available in PATH
- Obsidian Desktop (v1.0.0+)

## Installation

### From Source

1. Clone this repo into your vault's plugins directory:
   ```
   git clone https://github.com/Towns-rong/obsidian-claude-code-chat.git .obsidian/plugins/claude-code-chat
   ```
2. Restart Obsidian
3. Enable "Claude Code Chat" in Settings → Community Plugins

### Manual

Download `main.js`, `manifest.json`, and `styles.css` from the latest release and place them in `<vault>/.obsidian/plugins/claude-code-chat/`.

## Usage

1. Click the message-square icon in the left ribbon, or use `Ctrl+P` → "Open Claude Chat"
2. Type your message and press Enter (Shift+Enter for newline)
3. Responses render in rich Markdown
4. Click "＋ 新对话" to start a new conversation
5. Click any code block to copy its content

## How It Works

The plugin spawns `claude -p "message"` as a child process and captures the output. For subsequent messages, it appends `--continue` to maintain conversation context within the same chat session.

```
User types message → spawn("claude", ["-p", msg, "--continue"]) → stdout rendered as Markdown
```

## Limitations

- Desktop only (requires Node.js child_process)
- Session may conflict if you run `claude` CLI outside Obsidian simultaneously (both use `--continue`)
- No streaming display yet — response appears when complete

## License

MIT
