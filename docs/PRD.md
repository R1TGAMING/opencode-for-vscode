# Product Requirements Document (PRD): OpenCode for VS Code

- **Document Version:** 2.0 (as-built)
- **Status:** Implemented — v1.0.0
- **Product Name:** OpenCode for VS Code (`opencode-for-vscode`)
- **Target Platform:** Visual Studio Code (`^1.106.0`) — Linux, macOS, Windows

---

## 1. Executive Summary

**OpenCode for VS Code** is a native VS Code extension that puts an interactive OpenCode chat into the editor's **Secondary Sidebar**, backed by the user's own local `opencode serve` instance.

It speaks the OpenCode **v2 HTTP API** directly (REST + Server-Sent Events), authenticated with the server's per-process Basic-auth password. No SDK, no separate provider/key store: models, agents, skills, and MCP servers all come from the server, which in turn reads the user's existing `opencode.json`.

The webview is a monochrome, timeline-first UI in plain TypeScript — no framework, no CSS build step.

---

## 2. Problem Statement

1. **Context-Switching Friction:** The terminal TUI forces manual path typing and copy-pasting of line ranges; the active editor file is invisible to the agent unless retyped.
2. **Low Scannability:** Terminal output mixes reasoning, tool payloads, and permission prompts into one scroll buffer.
3. **Configuration Duplication:** Other AI extensions keep their own key store, so users with `opencode.json` providers maintain two configs.

---

## 3. Goals & Objectives

- **Zero-Setup Server Lifecycle** — attach to a configured server, or spawn `opencode serve --port 0` and clean up on exit.
- **Native IDE Context** — active-file pill, `@` file autocomplete, `Ctrl/Cmd+L` line-range attach.
- **Transparent Execution** — progressive streaming of reasoning, prose, and tool calls; inline permission decisions; `Ask` / `⚡ Auto` toggle.
- **Single Source of Truth** — all models, agents, skills, and MCP servers are read live from the server.

---

## 4. User Personas

1. **Terminal-First Full-Stack Developer (Primary):** Runs OpenCode daily with custom providers; wants faster context injection and structured tool inspection inside VS Code.
2. **Codebase Explorer & Architect:** Switches between `plan` (read-only) and `build` (execute) agents to audit unfamiliar repositories.

---

## 5. Functional Requirements (as built)

### FR-1: Server Lifecycle & Auth
**Acceptance Criteria:**
- If `opencode.serverUrl` setting or `OPENCODE_SERVER_URL` env var is set, attach to it; password from `OPENCODE_PASSWORD` or `opencode.password`.
- Otherwise spawn `opencode serve --hostname 127.0.0.1 --port 0` in the workspace root with `opencode.binaryPath` (default: `opencode` from `PATH`).
- Parse **both** the port (`server listening on http://127.0.0.1:<port>`) and the password (`server password <pw>`) from the child's stdout; 20 s timeout.
- Authenticate every request with `Authorization: Basic base64("opencode:<password>")`.
- Terminate the child process on extension deactivate.
- `ENOENT` shows an error card with a **Set `opencode.binaryPath`** action; other failures offer **Retry**.

### FR-2: Secondary Sidebar & Editor-Tab Pop-Out
**Acceptance Criteria:**
- Contributes view container `opencode-sidebar` via `viewsContainers.secondarySidebar` with a webview view `opencode.chat`.
- `Ctrl+Shift+O` (`Cmd+Shift+O`) focuses the sidebar and the composer.
- Header action **Open Chat in Editor Tab** opens a synchronized `WebviewPanel` in `ViewColumn.Beside`; both surfaces share one controller and state.
- The in-webview top bar was removed; the sub-header carries the actions (pop-out, config, history, new session).

### FR-3: Context — `@` Files, Active File, Selection
**Acceptance Criteria:**
- Active editor file shown as a dismissible chip above the composer; `×` excludes it from the next prompt.
- `@` opens a keyboard-navigable picker (`↑` `↓` `Enter` `Tab` `Esc`).
  - Empty query lists the workspace root via `GET /api/fs/list`.
  - Typing queries `GET /api/fs/find?query=…&type=file`.
- `Ctrl+L` (`Cmd+L`) or the editor context-menu command attaches the selection as `file://<abs>?start=N&end=M`, labelled `name#LN-M`.
- Picker stays open while you keep typing after `@`/`/`; deleting the token closes it without losing focus or caret.
- Arrow keys scroll the picker itself, never the timeline.

### FR-4: Progressive Streaming Timeline
**Acceptance Criteria:**
- Subscribe to `GET /api/event` (SSE, Basic auth) with automatic reconnect.
- Handle `session.step.*`, `session.reasoning.*`, `session.text.*`, `session.tool.*`, `session.status`, `session.execution.*`, `session.idle`, `permission.*`, `session.created|renamed|deleted`, `mcp.status.changed`.
- Render in stages: `Thinking` (auto-opens, streams, truncatable) → streamed prose with fenced code blocks and Copy → tool rows (`IN`/`OUT`, running/completed/error dots).
- Deltas are appended to **state**, not just the DOM, so a full re-render mid-stream keeps the text and a later delta continues it without duplication.
- `session.idle` / `execution.*` set `busy: false` only; they no longer replace the timeline from the server.
- Stop button while busy → `POST /api/session/:id/interrupt`.

### FR-5: Permissions & `Ask` / `⚡ Auto`
**Acceptance Criteria:**
- `permission.asked` renders an inline card with **Allow** (`once`), **Allow Always** (`always`), **Reject** (`reject`) → `POST /api/session/:id/permission/:rid/reply`.
- `Shift+Tab` or the footer pill toggles `Ask` ⇄ `⚡ Auto`; in Auto, incoming requests are auto-approved (`once`).
- `permission.replied` removes the card.

### FR-6: Sessions, Agents, Models
**Acceptance Criteria:**
- Session list from `GET /api/session?directory=<workspace>&parentID=null`, scoped to the workspace directory.
- **New Session** creates with the server's default model (`GET /api/model/default`) and first primary agent.
- **Auto-title:** the first prompt renames an `Untitled` session to the first line of that prompt (max 60 chars) via `PATCH /api/session/:id`; later prompts never rename, and manual titles are never overwritten.
- Agent picker: non-hidden primary agents from `GET /api/agent`; switching → `POST /api/session/:id/agent`.
- Model picker: enabled `chat` models from `GET /api/model`; switching → `POST /api/session/:id/model` with `{id, providerID, variant}`.
- Gear opens `./opencode.json` or `~/.config/opencode/opencode.json`, scaffolding a minimal file if neither exists.

### FR-7: Skills (`/`) and MCP Status (`/mcp`)
**Acceptance Criteria:**
- Typing `/` opens a skill picker fed from `GET /api/skill` (global and project scopes, merged by the server). Filtering is local and instant.
- A picked skill becomes a dismissible `/skill` chip; prompts send `skills: [{ id }]` alongside `text` and `files`.
- `/mcp` is pinned first in the picker and also triggers on a literal `/mcp` submission.
- `/mcp` opens a **centered modal** over the panel (backdrop, `✕`, `Esc`, click-outside to close), not a timeline card and not a composer popover.
- Modal lists every MCP server from `GET /api/mcp` with status: `connected`, `pending`, `disabled`, `failed` (broken, shows error text), `needs_auth` (shows hint). Header tally: `N up · N broken · N auth`. Refresh button re-queries; `mcp.status.changed` auto-refreshes.

---

## 6. Success Metrics

| Framework | Metric | Target |
| :--- | :--- | :--- |
| **Activation** | Time to first prompt (cold start) | < 3 s from sidebar open to connected |
| **Task Success** | Prompts carrying context (active file, `@`, `#L`) | ≥ 60 % |
| **Reliability** | SSE event → UI paint | < 150 ms |
| **Reliability** | Mid-stream re-render loses no text | 0 loss |

---

## 7. Scope

### In Scope (v1.0.0 — shipped)
- Managed `opencode serve --port 0` spawn, password capture, clean teardown; attach mode.
- Secondary Sidebar webview + synchronized editor-tab pop-out.
- Progressive SSE timeline: Thinking, streamed prose, fenced code + Copy, tool rows with IN/OUT.
- Active-file chip, `@` file picker (root listing + fuzzy find), `Ctrl/Cmd+L` selection attach.
- Permission cards (`once`/`always`/`reject`) + `Shift+Tab` Ask/Auto.
- Session switcher, new session, auto-title from first prompt.
- Agent switcher (primary agents), model switcher (enabled chat models, with variants).
- `/` skills picker with skill chips sent to the prompt.
- `/mcp` centered status modal (connected / broken / needs auth) with refresh.
- Narrow-sidebar resilience: chips truncate via inner label, toolbar stays one row, `min-w-0` everywhere.

### Out of Scope (deferred)
- Native VS Code diff review (`Accept`/`Reject` hunks) and checkpoint revert.
- Parallel multi-session tabs.
- Image paste and voice input.
- In-extension API key management (lives in `opencode.json`).
- MCP server enable/disable or auth from the modal (read-only status).

---

## 8. Technical Considerations (as built)

- **Extension host:** TypeScript ES2022, CommonJS, `@types/vscode ^1.150`, bundled by **webpack** + `ts-loader` to `dist/extension.js`. No runtime dependencies.
- **Webview:** plain JavaScript + CSS in `media/`, no framework, no bundler, no Tailwind. CSP: `default-src 'none'; style-src <cspSource>; script-src 'nonce-…'; font-src <cspSource>`.
- **Auth:** `Authorization: Basic base64("opencode:" + password)` on every REST and SSE request.
- **Workspace scoping:** every request carries `?location[directory]=<workspaceRoot>`; session lists additionally pass `&directory=<workspaceRoot>`.
- **Endpoints used:**
  - `GET /api/info` (health), `GET /api/event` (SSE)
  - `GET|POST /api/session`, `PATCH /api/session/:id`
  - `GET /api/session/:id`, `GET /api/session/:id/message?order=asc&limit=200`
  - `POST /api/session/:id/prompt|interrupt|agent|model`
  - `POST /api/session/:id/permission/:rid/reply`
  - `GET /api/agent`, `GET /api/model`, `GET /api/model/default`, `GET /api/skill`, `GET /api/mcp`
  - `GET /api/fs/list`, `GET /api/fs/find`, `GET /api/permission/request`
- **Message model:** user messages carry `files[]`; assistant messages carry ordered `content[]` of `text` | `reasoning` | `tool`. SSE deltas carry a per-kind `ordinal`, so item keys are `text:N` / `reasoning:N`.
- **Shared controller:** one `ChatController` serves both the sidebar view and the editor panel through a `postMessage` protocol in `src/protocol.ts`.

---

## 9. Design & UX Requirements

Defined in **`DESIGN.md`**: pure monochrome palette, hairline borders, vertical execution timeline, floating bottom composer sized for `280–440px` sidebars. Implemented deviations: no top bar (actions moved to the sub-header), MCP shown as a centered modal, chips truncate through an inner `.chip-label` span.

---

## 10. Milestones (completed)

| Phase | Deliverable | State |
| :--- | :--- | :--- |
| 1 | Manifest (`secondarySidebar`), server spawn/auth, `protocol.ts` | done |
| 2 | REST + SSE client, normalizer, hydration | done |
| 3 | Webview timeline, tool cards, permissions, composer, pickers | done |
| 4 | Skills `/`, MCP `/mcp` modal, auto-title, streaming state | done |
| 5 | Packaging (`vsce package`, 3 VSIX variants) | done |

---

## 11. Risks & Mitigation (as observed)

| Risk | Impact | Mitigation in place |
| :--- | :--- | :--- |
| `opencode` not in GUI `$PATH` | Spawn fails (`ENOENT`) | `opencode.binaryPath` setting + error card action |
| Server requires a password | 401 on every call | Password captured from stdout; `OPENCODE_PASSWORD` for attach mode |
| Freshly spawned server returns empty agent/model lists | Empty pickers | Hydration retries up to 20× at 500 ms |
| Slow provider → reasoning/text interleave | Keys collide | Per-kind ordinals (`text:N`, `reasoning:N`) |
| Narrow sidebar (< 320 px) | Chips push the send button out | Inner truncating label, `flex-shrink` on chips, `min-w-0` |

---

## 12. Dependencies & Assumptions

- `opencode` CLI v2 (`opencode serve`, `/api/*` surface) on `PATH`, with ≥ 1 provider configured.
- VS Code `1.106.0`+ (`secondarySidebar` view containers).
- The server merges global (`~/.config/opencode/skills`, `~/.claude/skills`) and project skill scopes; the extension lists whatever the server reports.

---

## 13. Open Questions

- Should the MCP modal gain enable/disable and auth actions (currently read-only)?
- Should session titles be generated by the server's `title` agent instead of the first prompt line?
