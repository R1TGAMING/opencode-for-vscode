# Product Requirements Document (PRD): OpenCode for VS Code

- **Document Version:** 1.0 (Lite MVP)
- **Status:** Approved for Implementation
- **Product Name:** OpenCode for VS Code (`opencode-vscode`)
- **Target Platform:** Visual Studio Code (`^1.85.0`) — Linux, macOS, Windows

---

## 1. Executive Summary

**OpenCode for VS Code** is a native VS Code extension that brings an interactive, Claude Code-style AI coding assistant directly into the editor's **Secondary Sidebar (Right Auxiliary Bar)**, powered by the local OpenCode headless server (`opencode serve`) and `@opencode-ai/sdk`.

Currently, developers using OpenCode rely on a terminal TUI workflow, which creates friction when referencing specific code selections, inspecting multi-step tool executions, approving permissions, or switching models and agent modes mid-task. By embedding a structured chat interface in VS Code's right sidebar—with 1-click pop-out to an Editor Tab—developers gain seamless editor context (`@file`, line selections, active file tracking) while preserving full compatibility with their existing `opencode.json` configurations and CLI sessions.

---

## 2. Problem Statement

1. **Context-Switching Friction Between Editor and Terminal:** Running `opencode` in an integrated or external terminal forces developers to manually type file paths, copy-paste line ranges, and lose visual alignment with their active code.
2. **Low Scannability of Tool Executions & Permissions:** Terminal streams mix reasoning, tool outputs (`Read`, `Bash`, `Edit`), and permission prompts into a single scrolling text buffer, making it harder to review individual steps or toggle auto-approval quickly.
3. **Configuration Duplication in Other IDE Extensions:** Many AI extensions require separate API key stores and provider settings, forcing users who already configured `opencode.json` (including custom local proxies or multi-provider setups) to maintain duplicate configurations.

---

## 3. Goals & Objectives

* **Zero-Setup Server Lifecycle:** Automatically detect an active workspace `opencode serve` instance or spawn a managed background server (`opencode serve --port 0`) with zero manual port configuration.
* **Native IDE Workspace Awareness:** Automatically track the active editor file and support instant `@file` autocomplete and `Ctrl/Cmd+L` line-range attachment (`@file#L10-25`).
* **Transparent, Interactive Agent Execution:** Render streaming tokens, collapsible tool call cards, and inline permission controls (`Allow`, `Allow Always`, `Reject`, plus `Shift+Tab` `Ask` / `Auto-Accept` toggle) in a clean monochrome timeline.
* **Single Source of Truth via `opencode.json`:** Inherit all global and project-level providers, models, credentials, and primary agents (`build` / `plan`) directly from OpenCode's native configuration.

---

## 4. User Personas

1. **Terminal-First Full-Stack Developer (Primary):** Uses OpenCode CLI daily with custom providers/models in `opencode.json`, wants faster file/selection context injection and structured tool inspection without leaving VS Code.
2. **Codebase Explorer & Architect:** Switches frequently between `plan` (read-only analysis) and `build` (execution) modes to audit unfamiliar repositories and validate architecture before applying edits.

---

## 5. User Stories & Functional Requirements

### FR-1: Managed Local Server Lifecycle (`opencode serve`)
> **As a** developer opening a project in VS Code,  
> **I want** the extension to automatically connect to or start an OpenCode server for my workspace,  
> **So that** I can start chatting immediately without running terminal commands first.

**Acceptance Criteria:**
- Checks `opencode.serverUrl` setting or `OPENCODE_SERVER_URL` environment variable first.
- Probes running `opencode serve` processes on localhost matching the current workspace directory; attaches if healthy.
- If no server is running, spawns `opencode serve --hostname 127.0.0.1 --port 0` in the workspace root, parses the assigned port from stdout, and terminates the child process cleanly when VS Code closes.
- Displays an actionable error banner with a **Set `opencode.binaryPath`** button if the `opencode` binary is missing (`ENOENT`).

### FR-2: Secondary Sidebar Placement & Editor Tab Pop-Out
> **As a** developer coding in VS Code,  
> **I want** OpenCode docked in the right Secondary Sidebar with an option to pop out into an Editor Tab,  
> **So that** my left File Explorer remains visible while coding, and I can expand the chat when needed.

**Acceptance Criteria:**
- Registers view container `opencode-sidebar` inside `auxiliarybar` (right panel) with shortcut `Ctrl+Shift+O` (`Cmd+Shift+O` on macOS).
- Provides a header action button (`Open Chat in Editor Tab`) that opens a synchronized WebviewPanel in `ViewColumn.Beside`.

### FR-3: Smart `@` File & Selection Context
> **As a** developer asking questions about my code,  
> **I want** my active file automatically attached and the ability to mention files with `@` or attach selected lines via shortcut,  
> **So that** OpenCode always has exact code context without manual copy-pasting.

**Acceptance Criteria:**
- Displays the currently focused editor file as a dismissible context pill (`filename ×`) in the composer; clicking `×` excludes it from the next prompt.
- Typing `@` in the chat input opens a keyboard-navigable (`↑`, `↓`, `Enter`, `Esc`) fuzzy search dropdown of workspace files.
- Pressing `Ctrl+L` (`Cmd+L` on macOS) or selecting **OpenCode: Add Selection to Chat** from the editor context menu attaches the highlighted snippet with exact line numbers (`@path/file.ts#L10-25`).

### FR-4: Real-Time Streaming & Collapsible Tool Cards
> **As a** developer watching OpenCode execute a task,  
> **I want** responses to stream live with collapsible cards for each tool call (`Read`, `Edit`, `Bash`, `Grep`),  
> **So that** I can follow the agent's progress without visual clutter.

**Acceptance Criteria:**
- Subscribes to OpenCode's `/event` Server-Sent Events (SSE) stream for `message.updated`, `message.part.updated`, `message.part.delta`, and `session.status`.
- Renders collapsible `Thinking` blocks and compact tool call rows showing tool name, target path/command, execution status indicator, and expandable `IN` / `OUT` payloads.
- Includes a **Stop** button while `session.status` is busy to invoke `/session/:id/abort`.

### FR-5: Interactive Tool Permission Controls & `Auto-Accept` Mode
> **As a** developer controlling what changes OpenCode can make,  
> **I want** inline approval buttons on permission prompts and a quick toggle for `Auto-Accept` mode,  
> **So that** I can either review sensitive commands individually or let the agent work uninterrupted.

**Acceptance Criteria:**
- Renders an inline Permission Card on `permission.asked` events with **Allow** (`once`), **Allow Always** (`always`), and **Reject** (`reject`) actions.
- Provides a footer toggle pill (`Ask` vs `Auto`) accessible via click or **`Shift+Tab`** inside the composer that automatically approves incoming permission requests during the active session.

### FR-6: Session, Agent (`build`/`plan`), and Model Switchers
> **As a** developer managing multiple tasks,  
> **I want** to switch sessions, toggle between `build` and `plan` agents, and select any model configured in `opencode.json`,  
> **So that** I never have to edit config files or use CLI flags mid-conversation.

**Acceptance Criteria:**
- Header provides a session switcher dropdown (listing existing workspace sessions from `/session`) and a **New Session (`+`)** button.
- Footer provides an **Agent** selector (`build`, `plan`, and any non-hidden primary agents from `/agent`) and a **Model** selector populated from `/config/providers` and `/config`.
- Header includes a quick-open gear icon to open local `./opencode.json` or global `~/.config/opencode/opencode.json` (scaffolding a valid template if none exists).

---

## 6. Success Metrics

| Framework | Metric | Target (v1 Lite MVP) |
| :--- | :--- | :--- |
| **North Star** | Weekly Active Prompts Sent via Extension | >= 80% of OpenCode prompts initiated inside VS Code vs external terminal |
| **Activation** | Time to First Prompt (Cold Start) | < 3 seconds from opening sidebar to connected server state |
| **Task Success** | Context Attachment Rate | >= 60% of prompts include an auto-active file, `@mention`, or `#L` selection |
| **Reliability** | SSE Stream & Permission Round-Trip Latency | < 150ms UI update from server SSE event emission |

---

## 7. Scope

### In-Scope (v1 — Lite MVP)
- Managed background `opencode serve --port 0` discovery & spawn + `opencode.binaryPath` setting.
- Right Secondary Sidebar Webview + Pop-out Editor Tab.
- Real-time SSE streaming chat, collapsible `Thinking` & `Tool` cards, syntax-highlighted fenced code blocks with 1-click Copy.
- Active file auto-pill, `@` workspace file autocomplete, and `Ctrl/Cmd+L` line-range selection attachment.
- Inline permission cards (`Allow`, `Allow Always`, `Reject`) + `Shift+Tab` `Ask` / `Auto-Accept` toggle.
- Session switcher/history, Agent mode switcher (`build` / `plan`), Model switcher (inherited from `opencode.json`).

### Out-of-Scope (Deferred to v2)
- Side-by-side VS Code Native Diff Editor review (`Accept` / `Reject` hunks) and `/undo` checkpoint revert.
- Multi-agent parallel tabs running simultaneous sessions.
- Image/screenshot pasting and voice-to-text input.
- Custom API key storage UI in VS Code `SecretStorage` (handled natively via `opencode.json`).

---

## 8. Technical Considerations

* **Extension Host Stack:** TypeScript (`ES2022`, CommonJS), VS Code Extension API `^1.85.0`, `@opencode-ai/sdk`, bundled via `esbuild`.
* **Webview UI Stack:** React 18, TypeScript, Tailwind CSS (monochrome OpenCode palette with `--vscode-*` font/layout integration), bundled as IIFE via `esbuild`.
* **Communication Architecture:**
  - *Extension Host ↔ OpenCode Server:* HTTP REST (`POST /session`, `POST /session/:id/prompt_async`, `POST /session/:id/abort`, `POST /permission/:id/reply`) + `GET /event` SSE stream with automatic exponential/fixed reconnect.
  - *Extension Host ↔ Webview:* Strongly-typed `postMessage` bridge (`src/protocol.ts`) with strict Content Security Policy (`default-src 'none'; script-src 'nonce-...'`).
* **Workspace Scoping:** All HTTP and SSE requests pass the `x-opencode-directory` header bound to `vscode.workspace.workspaceFolders[0].uri.fsPath`.

---

## 9. Design & UX Requirements

Full visual tokens, component anatomy, monochrome black-and-white palette, and layout specifications are defined in **`DESIGN.md`**, adapting a high-density vertical execution timeline and floating bottom composer tailored for narrow VS Code sidebars (`280px`–`480px`).

---

## 10. Timeline & Milestones

| Phase | Milestone | Deliverables |
| :--- | :--- | :--- |
| **Phase 1** | Foundation & Server Lifecycle | Extension manifest (`auxiliarybar`), `OpenCodeServerManager` (`probe` + `spawn --port 0`), `protocol.ts` |
| **Phase 2** | SDK & SSE Streaming Engine | `OpenCodeClientAdapter` REST + `/event` SSE normalizer, session/model/agent hydration |
| **Phase 3** | Monochrome Webview UI | React + Tailwind timeline stream, collapsible tool cards, permission cards, floating composer, `@` menu |
| **Phase 4** | QA & VSIX Packaging | End-to-end testing on Linux/macOS/Windows, `vsce package` release build |

---

## 11. Risks & Mitigation

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| `opencode` CLI not in GUI `$PATH` (especially on Linux/macOS desktop launches) | Server fails to auto-spawn (`ENOENT`) | Provide `opencode.binaryPath` setting and an inline error banner with a 1-click button to configure the path |
| OpenCode server API schema variations across CLI versions | Endpoints like `/prompt_async` or `/permissions` return 404 | Implement graceful endpoint fallback (`/prompt_async` → `/message`, `/session/:id/permissions/:id` → `/permission/:id/reply`) |
| Horizontal layout overflow in narrow sidebars (`< 320px`) | Long file paths or code tokens break card widths | Enforce `min-w-0`, `truncate`, `break-words`, and `overflow-x-auto` on all flex/grid containers and `<pre>` blocks |

---

## 12. Dependencies & Assumptions

* User has the `opencode` CLI installed locally and at least one provider/model configured in `~/.config/opencode/opencode.json` or `./opencode.json`.
* VS Code version is `1.85.0` or newer (supporting `auxiliarybar` view containers and modern Webview CSP).

---

## 13. Open Questions

* Should v2 prioritize **Native VS Code Diff Review & Checkpoint Revert** or **Multi-Agent Parallel Tabs** first based on user feedback from v1?
