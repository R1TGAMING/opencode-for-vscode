# Design & UI/UX Specification (`DESIGN.md`): OpenCode for VS Code

- **Version:** 1.1 (Monochrome Black & White Edition)
- **Companion Document:** `PRD.md`
- **Layout Inspiration:** Claude Code / Antigravity Sidebar UX (Timeline-first stream + Floating Bottom Composer)
- **Visual Identity:** OpenCode Signature Monochrome (Pure Obsidian Black, Charcoal Surfaces, Hairline Zinc Borders, Crisp White Accents)

---

## 1. Design Philosophy & Visual Direction

The UI combines the **structured, scannable vertical timeline and floating composer layout** of Claude Code with **OpenCode's signature minimalist black-and-white monochrome aesthetic**.

1. **Pure Achromatic Discipline:** Zero saturated blues, oranges, or purples. Visual hierarchy is achieved strictly through luminance contrast (`#050505` → `#09090B` → `#141416` → `#FAFAFA`), `1px` hairline borders (`#27272A`), and crisp typography.
2. **Timeline-First Scannability:** Agent reasoning and tool executions (`Read`, `Bash`, `Edit`) appear as compact, low-noise vertical timeline nodes rather than bulky chat bubbles, keeping code and explanations front-and-center.
3. **Narrow-Sidebar Resilience:** Designed primarily for VS Code's right **Secondary Sidebar** (`280px`–`440px` width) while scaling fluidly when popped out into a wide **Editor Tab** (`600px+`).

---

## 2. Color Palette & Design Tokens (OpenCode Monochrome)

### 2.1 Core Monochrome Palette

| Token Name | Hex Value | Role & Usage |
| :--- | :--- | :--- |
| `--oc-bg-recessed` | `#050505` | Pitch black background for `IN`/`OUT` tool outputs and fenced code blocks |
| `--oc-bg-canvas` | `#09090B` | Main sidebar & chat viewport canvas background |
| `--oc-bg-surface` | `#141416` | Elevated cards: user message card, floating composer, empty-state info card |
| `--oc-bg-hover` | `#1E1E22` | Hover state for buttons, dropdown items, and collapsible tool rows |
| `--oc-bg-active` | `#27272A` | Active selection background in `@file` mention menu and pills |
| `--oc-border-subtle` | `#27272A` | Hairline `1px` borders for cards, dividers, and composer resting state |
| `--oc-border-strong` | `#3F3F46` | Borders for secondary buttons, keyboard badges (`<kbd>`), and code headers |
| `--oc-border-focus` | `#E4E4E7` | Crisp off-white `1px` focus ring on active composer input |
| `--oc-text-primary` | `#FAFAFA` | Pure white primary headings, active tab labels, tool names, and primary button fill |
| `--oc-text-secondary` | `#D4D4D8` | High-legibility light gray for assistant prose and user prompt body |
| `--oc-text-muted` | `#71717A` | Neutral gray for timestamps, inactive tabs, placeholders, and `Thinking` labels |
| `--oc-accent-solid` | `#FAFAFA` | Primary interactive CTA fill (`↑` Send button, `Allow` button) |
| `--oc-accent-fg` | `#09090B` | High-contrast obsidian text/icon inside `#FAFAFA` primary buttons |

### 2.2 Semantic Status Mapping (Monochrome Rules)

| State | Visual Indicator | Styling |
| :--- | :--- | :--- |
| **Server Connected / Tool Done** | Solid White Dot (`6px`) | `bg-[#FAFAFA]` |
| **Tool Running / Thinking** | Pulsing Silver Dot (`6px`) | `bg-[#A1A1AA] animate-pulse` |
| **Auto-Accept Mode Active** | High-Contrast Pill | `bg-[#FAFAFA] text-[#09090B] font-semibold` (`⚡ Auto`) |
| **Ask Mode Active** | Muted Outline Pill | `bg-transparent border-[#3F3F46] text-[#A1A1AA]` (`Ask`) |
| **Error / Reject Action** | Inverted / Dashed Contrast | `border-[#52525B] text-[#FAFAFA]` with warning icon (`!`) |

---

## 3. Typography & Spacing Scale

* **UI Sans Font:** `var(--vscode-font-family, 'Inter', system-ui, -apple-system, sans-serif)`
  * *Header / Tab Labels:* `11px` (`0.6875rem`), `font-semibold`, `tracking-wider`, uppercase (`OPENCODE`)
  * *Session Sub-Header Title:* `12.5px`, `font-medium`, `truncate`
  * *Chat Prose:* `13px` (`0.8125rem`), `leading-[1.55]`, `#D4D4D8`
  * *Micro Metadata / Timestamps:* `11px`, `#71717A`, tabular numerals
* **Monospace Font:** `var(--vscode-editor-font-family, 'JetBrains Mono', 'Fira Code', monospace)`
  * *File Pills, Tool Names, Inline Code, Code Blocks:* `11.5px`–`12px`, `leading-[1.45]`
* **Spacing & Radius:**
  * *Outer Viewport Padding:* `10px` (`px-2.5`)
  * *Timeline Node Vertical Gap:* `10px` (`space-y-2.5`)
  * *Card Radius:* `8px` (`rounded-lg`) for message/info cards; `12px` (`rounded-xl`) for floating bottom composer; `5px` (`rounded`) for file chips and buttons.

---

## 4. Layout Architecture (4 Vertical Zones)

```text
┌──────────────────────────────────────────────────────────┐
│ ZONE A1: Top Bar                                         │
│ [ OPENCODE ]                          [ ⛶ ]  [ × ]      │
├──────────────────────────────────────────────────────────┤
│ ZONE A2: Session Sub-Header                              │
│ ● :4096  perbaiki card pada mobile view....   [⚙] [🕒] [+]│
├──────────────────────────────────────────────────────────┤
│                                                          │
│ ZONE B / C: Scrollable Viewport (Empty State OR Stream)  │
│                                                          │
│   ┌──────────────────────────────────────────────────┐   │
│   │ 4:37 PM                                          │   │
│   │ [ </> SkillCard.tsx ]                            │   │
│   │ perbaiki card pada mobile view. ketika isi card  │   │
│   │ melebihi card layout...                          │   │
│   └──────────────────────────────────────────────────┘   │
│                                                          │
│   ●  Thinking  >                                         │
│   ●  Read  SkillCard.tsx                                 │
│   ●  Bash  Find card grid classes                        │
│      ┌──────────────────────────────────────────────┐    │
│      │ IN   grep -n "gsap-skill-card"               │    │
│      │ OUT  11: import { SkillCard } from ...       │    │
│      └──────────────────────────────────────────────┘    │
│   ●  Root cause: grid/flex items keep min-width:auto     │
│      so long badges force card wider than column.        │
│                                                          │
├──────────────────────────────────────────────────────────┤
│ ZONE D: Floating Bottom Composer                         │
│ ┌──────────────────────────────────────────────────────┐ │
│ │ ctrl+shift+o to focus • @ to mention files...        │ │
│ │                                                      │ │
│ │ [+] [/ build] │ [📄 .env ×] [deepseek-free] [⚡Auto] [↑]│
│ └──────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────┘
```

---

## 5. Component Specifications (Mapped to Reference Screenshots)

### 5.1 Zone A: Top Bar & Session Sub-Header
* **Top Bar (`32px` height):**
  * Left: Active view label `OPENCODE` in `#FAFAFA` with a `2px` solid `#FAFAFA` bottom underline indicator.
  * Right: Pop-out to Editor Tab icon button (`[⛶]`, triggers `opencode.openInEditorTab`) and Close/Hide sidebar button (`[×]`).
* **Session Sub-Header (`34px` height, `border-b border-[#27272A]`):**
  * Left: Server status indicator dot (`6px` `#FAFAFA` when connected) + muted port label (`:4096`) + active session title (`truncate flex-1 min-w-0`, e.g., `Untitled` or first prompt summary).
  * Right Action Cluster (icon buttons `24x24px`, `#71717A` hover `#FAFAFA`):
    1. **Open Config (`⚙`):** Opens `./opencode.json` or `~/.config/opencode/opencode.json`.
    2. **Session History (`🕒`):** Opens popover/dropdown of recent OpenCode workspace sessions to resume.
    3. **New Session (`+`):** Creates a clean OpenCode session immediately.

### 5.2 Zone B: Empty State (When Session Has 0 Messages)
Mirrors the centered onboarding layout from the reference screenshot in pure monochrome:
1. **Brand Emblem & Greeting (Centered):**
   * Crisp white (`#FAFAFA`) geometric pixel/terminal mascot icon (`36x36px`) paired with `OpenCode` wordmark (`16px` semi-bold `#FAFAFA`).
   * Two-line muted subtitle (`12.5px`, `#71717A`):
     > *Ready to code?*  
     > *Let's write something worth deploying.*
2. **Dismissible Mode Info Card (`bg-[#141416] border border-[#27272A] rounded-lg p-3.5`):**
   * Header row: `⚡ Auto mode is enabled` (or `Ask mode is active`) in `#FAFAFA` on the left, `×` dismiss icon in `#71717A` on the right.
   * Body (`12px`, `#A1A1AA`, `leading-relaxed`): Explains whether OpenCode will execute tool calls automatically or prompt for confirmation before running commands and file edits.
   * Footer link: Underlined `Configure opencode.json` in `#D4D4D8`.
3. **Starter Prompt Chips:**
   * 2–3 full-width subtle interactive rows (`bg-[#141416]/60 hover:bg-[#1E1E22] border border-[#27272A] rounded-md px-3 py-2 text-left text-xs text-[#D4D4D8]`) for 1-click prompt execution.

### 5.3 Zone C: Vertical Execution Timeline & Message Stream
1. **User Message Card:**
   * Timestamp (`4:37 PM`, `11px`, `#71717A`) aligned top-right above or inside the card.
   * Container: `bg-[#141416] border border-[#27272A] rounded-lg p-3`.
   * Attached Context Pills row at top of card: `inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#1E1E22] border border-[#3F3F46] font-mono text-[11px] text-[#FAFAFA]` (e.g., `</> SkillCard.tsx` or `</> SkillCard.tsx#L10-25`).
   * Prompt text below in `#D4D4D8` (`13px`).
2. **Assistant Timeline Nodes (Left Gutter `16px` with `6px` Status Dot):**
   * **Collapsible `Thinking` Row:**
     * Muted dot (`#71717A`) + label `Thinking` + chevron `>` (`#71717A`). Clicking expands a recessed block (`border-l border-[#27272A] pl-3 text-xs text-[#A1A1AA]`).
   * **Compact Tool Row (`Read`, `Edit`, `Glob`, `Grep`):**
     * Solid white dot (`#FAFAFA`) + bold tool name (`Read` in `#FAFAFA`) + monochrome file target (`SkillCard.tsx (lines 375-404)` in `#A1A1AA` hover `#FAFAFA` underline; clicking opens the file in VS Code at that line).
   * **Expandable Command / Output Card (`Bash`):**
     * Solid white dot (`#FAFAFA`) + `Bash` + task description (`Find card grid classes`).
     * Embedded recessed terminal box (`bg-[#050505] border border-[#27272A] rounded-md p-2.5 font-mono text-[11px]`):
       - `IN` label (`#71717A`, `10px` uppercase) + executed command (`#FAFAFA`).
       - `OUT` label (`#71717A`, `10px` uppercase) + truncated stdout/stderr (`#A1A1AA`, max-height `180px` with vertical scroll).
   * **Assistant Narrative & Code Blocks:**
     * Solid white dot aligned with the first line of prose (`#D4D4D8`).
     * Inline code spans styled as `bg-[#141416] border border-[#27272A] px-1.5 py-0.5 rounded font-mono text-[12px] text-[#FAFAFA]`.
     * Fenced code blocks rendered in `bg-[#050505] border border-[#27272A] rounded-lg` with a top bar showing language label (`#71717A`) and `Copy` button (`#D4D4D8` hover `#FAFAFA`).
3. **Inline Permission Request Card (When `Ask` Mode Intercepts a Tool):**
   * Container: `bg-[#141416] border border-[#FAFAFA]/40 rounded-lg p-3 my-2`.
   * Header: Shield icon + `Permission Required: <toolName>` (`#FAFAFA`, `12px` semi-bold).
   * Command/Target preview in `bg-[#050505] border border-[#27272A] rounded px-2.5 py-1.5 font-mono text-[11px] text-[#FAFAFA]`.
   * Action Button Row:
     - **Allow:** `bg-[#FAFAFA] text-[#09090B] hover:bg-[#E4E4E7] font-medium px-2.5 py-1 rounded text-xs`
     - **Allow Always:** `bg-[#1E1E22] text-[#FAFAFA] border border-[#3F3F46] hover:bg-[#27272A] px-2.5 py-1 rounded text-xs`
     - **Reject:** `bg-transparent text-[#A1A1AA] border border-[#27272A] hover:text-[#FAFAFA] hover:border-[#52525B] px-2.5 py-1 rounded text-xs`

### 5.4 Zone D: Floating Bottom Composer
Docked at the bottom of the sidebar with `8px` outer margin (`mx-2 mb-2`), floating above the timeline scroll area:
* **Container:** `bg-[#141416] border border-[#27272A] focus-within:border-[#E4E4E7] rounded-xl transition-colors`.
* **Textarea:** Borderless transparent input (`px-3 pt-2.5 pb-1.5 text-[13px] text-[#FAFAFA] placeholder:text-[#71717A]`), auto-resizing from 2 to 8 rows.
* **Floating `@` File Autocomplete Popover:**
  * Positioned directly above the composer (`bg-[#141416] border border-[#3F3F46] rounded-lg shadow-2xl max-h-48 overflow-y-auto`).
  * Selected row highlighted with `bg-[#27272A] text-[#FAFAFA]`.
* **Bottom Control Toolbar (`px-2.5 py-2 flex flex-wrap items-center justify-between gap-1.5`):**
  * **Left Group:**
    1. **`+` Attach Button:** Triggers `@` file picker (`w-6 h-6 rounded hover:bg-[#1E1E22] text-[#A1A1AA] hover:text-[#FAFAFA]`).
    2. **Agent Mode Pill (`[/ build]` / `[/ plan]`):** Compact selector pill (`bg-[#1E1E22] border border-[#3F3F46] rounded px-2 py-0.5 text-[11px] font-mono text-[#FAFAFA]`).
    3. **Hairline Divider:** `w-[1px] h-3.5 bg-[#27272A]`.
    4. **Active / Attached Context Chips:** Dismissible monochrome chips (`bg-[#1E1E22] border border-[#27272A] rounded px-1.5 py-0.5 font-mono text-[11px] text-[#D4D4D8]`) showing file icon, filename (e.g. `.env` or `SkillCard.tsx#L10-25`), and `×` remove button.
  * **Secondary / Overflow Row or Compact Pill — Model Switcher:**
    - Displays active `opencode.json` model (e.g., `deepseek-free` or `claude-sonnet-4`) in a compact pill (`bg-[#1E1E22] text-[#A1A1AA] hover:text-[#FAFAFA] rounded px-2 py-0.5 text-[11px] font-mono truncate max-w-[140px]`).
  * **Right Group:**
    1. **Permission Toggle (`⚡ Auto` / `Ask`):** Toggled via click or `Shift+Tab`. When `Auto` is active, renders with crisp white contrast (`bg-[#FAFAFA] text-[#09090B]` or bright white icon + label).
    2. **Submit / Stop Button (`26x26px rounded-md`):**
       - *Idle / Ready:* `bg-[#FAFAFA] text-[#09090B] hover:bg-[#E4E4E7]` with upward arrow icon (`↑`); `opacity-35` when input is empty.
       - *Busy / Streaming:* `bg-[#27272A] text-[#FAFAFA] border border-[#52525B]` with stop square icon (`■`).

---

## 6. Keyboard Shortcuts & Interaction Flows

| Shortcut | Context | Action |
| :--- | :--- | :--- |
| `Ctrl+Shift+O` (`Cmd+Shift+O`) | Global VS Code | Focuses the OpenCode Secondary Sidebar and places cursor in composer |
| `Ctrl+L` (`Cmd+L`) | Editor Text Focus | Attaches selected lines as `@file#Lstart-end` context chip and focuses chat |
| `@` | Composer Textarea | Opens fuzzy workspace file autocomplete (`↑`/`↓` navigate, `Enter`/`Tab` attach, `Esc` close) |
| `Shift+Tab` | Composer Textarea | Toggles permission mode between **Ask** and **Auto-Accept** (`⚡ Auto`) |
| `Enter` | Composer Textarea | Submits prompt (when `@` menu is closed) |
| `Shift+Enter` | Composer Textarea | Inserts newline in prompt |

---

## 7. Responsive & Anti-Overflow Guardrails

To prevent horizontal clipping inside narrow VS Code sidebars (as highlighted in the reference screenshot's own prompt):
1. Every flex/grid item containing file paths, model names, or session titles **must** include `min-w-0` alongside `truncate`.
2. All `<pre>` blocks (`Bash` `IN`/`OUT` logs and Markdown code blocks) **must** enforce `max-w-full overflow-x-auto` so long stack traces scroll horizontally inside their container rather than widening the timeline column.
3. The composer toolbar uses `flex-wrap` so model pills and context chips wrap cleanly onto a secondary row when the sidebar is resized below `320px`.
