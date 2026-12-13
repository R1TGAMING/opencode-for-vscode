# OpenCode for VS Code

Chat interface for [OpenCode](https://opencode.ai) inside VS Code's right **Secondary Sidebar**, backed by your local `opencode serve` instance. Config, providers and models come from your existing `opencode.json` — nothing to duplicate.

## Features

- **Zero-setup server**: attaches to `opencode.serverUrl` / `OPENCODE_SERVER_URL` if set, otherwise spawns `opencode serve --port 0` in the workspace root and stops it on exit.
- **Timeline UI**: streaming prose, collapsible `Thinking`, compact tool rows with `IN`/`OUT` payloads.
- **Permissions**: inline `Allow` / `Allow Always` / `Reject` cards, plus `Shift+Tab` `Ask` ⇄ `⚡ Auto` toggle.
- **Context**: active file pill, `@` fuzzy file mention, `Ctrl+L` selection attach (`@file#L10-25`).
- **Sessions / agents / models**: header switchers fed from the live server; pop-out into an editor tab.

## Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+Shift+O` (`Cmd+Shift+O`) | Focus OpenCode sidebar |
| `Ctrl+L` (`Cmd+L`) | Attach selection (`@file#Lstart-end`) |
| `@` | File autocomplete |
| `Shift+Tab` | Toggle Ask / Auto |
| `Enter` / `Shift+Enter` | Send / newline |

## Settings

| Setting | Meaning |
| :--- | :--- |
| `opencode.binaryPath` | Path to `opencode`. Default: from `PATH`. |
| `opencode.serverUrl` | Attach to a running server instead of spawning one. |
| `opencode.password` | Password for that server (or use `OPENCODE_PASSWORD`). |

## Requirements

- `opencode` CLI v2 (`opencode serve`) on `PATH`, with at least one provider configured.
- VS Code `1.85.0`+.

## Development

```sh
npm install
npm run compile      # webpack bundle -> dist/extension.js
npm run test:unit    # payload-normalization checks
```

Press `F5` to launch an Extension Development Host. Webview assets live in `media/` and need no build step.

Skipped: diff review, checkpoints, multi-session tabs (PRD v2). Add when v1 feedback asks.
