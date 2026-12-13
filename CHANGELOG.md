# Change Log

All notable changes to the "opencode-for-vscode" extension are documented here.

## [1.0.0]

### Added
- Secondary Sidebar chat backed by a managed `opencode serve` process (spawn with `--port 0`, password captured from stdout, clean teardown) or an attached server.
- Progressive SSE timeline: streaming `Thinking`, token-by-token prose, collapsible tool rows with `IN`/`OUT`, fenced code blocks with Copy.
- Inline permission cards (`Allow` / `Allow Always` / `Reject`) and `Shift+Tab` Ask ⇄ Auto toggle.
- Context: active-file chip, `@` file picker (workspace root then fuzzy find), `Ctrl/Cmd+L` selection attach with line ranges.
- `/` skill picker sending `skills[]` with the prompt.
- `/mcp` centered status panel: connected / broken / needs auth, with tally and refresh.
- Session switcher, new session, auto-title from the first prompt, agent and model switchers (with variants), editor-tab pop-out.
- Settings: `opencode.binaryPath`, `opencode.serverUrl`, `opencode.password`.

### Fixed
- Streamed text no longer disappears on re-render; `session.idle` no longer replaces the timeline.
- Per-kind event ordinals prevent text/reasoning key collisions.
- Long skill and file chips truncate instead of overflowing the composer.
- Popovers open downward and stay open on the click that opens them.
