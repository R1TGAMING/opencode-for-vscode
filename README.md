# OpenCode for VS Code

Chat with [OpenCode](https://opencode.ai) in VS Code's **Secondary Sidebar**, backed by your local `opencode serve` instance. Models, agents, skills, and MCP servers come from the server — i.e. from your existing `opencode.json`. Nothing to duplicate.

## Features

- **Zero-setup server** — attaches to `opencode.serverUrl` / `OPENCODE_SERVER_URL`, otherwise spawns `opencode serve --port 0` in the workspace and stops it on exit. Password captured from the server banner.
- **Progressive timeline** — `Thinking` streams first, then prose token-by-token, then tool rows (`IN`/`OUT`, running/done/error). Deltas survive re-renders.
- **Permissions** — inline `Allow` / `Allow Always` / `Reject`; `Shift+Tab` toggles `Ask` ⇄ `⚡ Auto`.
- **Context** — active-file chip, `@` file picker (workspace root listing, then fuzzy find), `Ctrl+L` selection attach (`@file#L10-25`).
- **Skills** — type `/` to pick a skill (global + project); it is sent as a prompt attachment.
- **MCP status** — type `/mcp` for a centered panel listing each server as connected / broken / needs auth, with a refresh.
- **Sessions** — switcher, new session, auto-title from the first prompt; agent and model switchers; pop out into an editor tab.

## Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+Shift+O` (`Cmd+Shift+O`) | Focus OpenCode sidebar |
| `Ctrl+L` (`Cmd+L`) | Attach selection (`@file#Lstart-end`) |
| `@` | File picker |
| `/` | Skill picker (`/mcp` opens the MCP panel) |
| `Shift+Tab` | Toggle Ask / Auto |
| `Enter` / `Shift+Enter` | Send / newline |
| `Esc` | Close picker or MCP panel |

## Settings

| Setting | Meaning |
| :--- | :--- |
| `opencode.binaryPath` | Path to `opencode`. Default: from `PATH`. |
| `opencode.serverUrl` | Attach to a running server instead of spawning one. |
| `opencode.password` | Password for that server (or use `OPENCODE_PASSWORD`). |

## Requirements

- `opencode` CLI v2 (`opencode serve`) on `PATH`, with at least one provider configured.
- VS Code `1.106.0`+ (`secondarySidebar` view containers).

## Development

```sh
npm install
npm run compile      # webpack bundle -> dist/extension.js
npm run test:unit    # payload-normalization checks
npm test             # VS Code integration test (command registration)
```

Press `F5` for an Extension Development Host. Webview assets live in `media/` and need no build step.

See [docs/PRD.md](docs/PRD.md) for the as-built functional spec and [docs/DESIGN.md](docs/DESIGN.md) for the visual system.

Skipped: diff review, checkpoints, parallel session tabs (v2). Add when feedback asks.
