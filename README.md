# DinoRoom

Multi-agent team chat for VS Code and compatible editors (Antigravity, Cursor, Windsurf, VSCodium). Run **Claude Code**, **Codex**, and **Antigravity (Gemini)** together inside one panel using your own official CLI subscriptions — no API keys extracted, no proxy servers required.

DinoRoom spawns the official `claude`, `codex`, and `agy` CLIs directly as child processes in your workspace.

---

## Key Features

- **Smart Routing & Effort Control**
  - Send a message without an `@mention` and a lightweight classifier evaluates complexity (`trivial` → `critical`), domain (`code`, `frontend`, `design`, `research`, `writing`, `marketing`, `planning`, `data`, `other`), and whether teamwork is needed.
  - Pickers in the composer toolbar let you adjust **Limit usage** (`Eco / Balanced / Max`), **Effort** (`Auto / Low / Medium / High / XHigh`), **Mode** (`Auto / Team / Brainstorm`), and **Access** (`Read only / Edits / Full access`).
  - For Antigravity (`agy`), pinned effort automatically selects the matching model slug variant (e.g. `-low`, `-medium`, `-high`, `-xhigh`) and skips `--effort` for models that do not accept it (such as `gemini-pro-orchestrator*`).
- **Team Mode & Selectable Team Lead**
  - In **Team** mode, choose **Auto** or pin a specific **Team lead** (`Gemini`, `Claude`, or `Codex`). The lead creates a plan of parallelizable tasks with non-overlapping scopes, delegates by strengths, and reviews the final result.
  - Optional **Autopilot** toggle (off by default) keeps iterating until the lead marks the goal reached, needs your decision, or reaches `dinoroom.team.maxIterations`.
  - Live **Run Board** tracks every task status and lets you jump straight to its output.
- **Brainstorm, Debate & Cross-Review**
  - `@claude`, `@codex`, `@gemini` address agents directly (parallel replies for multiple mentions).
  - `@all` (also `@tatca`, `@alll`) runs an independent brainstorm across all available agents followed by a moderator synthesis.
  - **Review** hands an answer to an agent from a *different* vendor for a read-only check; **Fix** sends remarks back to the author.
  - **Stronger** reruns a task one tier higher (ignoring any lower pinned effort).
- **Image Attachments for Visual Context**
  - Attach up to **4 images** per message (`PNG`, `JPEG`, `WebP`, `GIF`, up to **8 MB** each) by **pasting screenshots (`Ctrl+V`)**, **drag & drop**, or the **attach button**.
  - Images are stored outside chat history JSON (under extension storage `attachments/<conversationId>/`) and automatically cleaned up when a chat is deleted.
  - Passed natively to each CLI:
    - **Claude Code**: `--input-format stream-json` with base64 `image` content blocks + `--add-dir`.
    - **Codex CLI**: `--image <path>` flags + fallback path note.
    - **Antigravity (`agy`)**: `--add-dir <attachmentsDir>` + explicit path prompt so `agy` opens and inspects the image directly.
- **Real Turn-Only Code Diff**
  - Collapsible **Code Diff** card at the bottom of agent replies (collapsed by default) showing only changes made during *that* turn — pre-existing dirty edits are excluded automatically.
  - Works in both Git repositories and plain folders, with CRLF normalization for Windows.
- **Customizable Shared Prompt & User Title**
  - Click the note icon in the chat header to customize your **user title** (default: `CEO`) and the **shared team system prompt** with `{{agent}}`, `{{others}}`, `{{cwd}}`, and `{{user}}` placeholders.
  - Changes persist in VS Code User Settings (`dinoroom.userTitle`, `dinoroom.systemPrompt`) and apply to new chats/sessions.
- **Compact Status Strip & Quota Cards**
  - Header agent cards show remaining 5-hour and weekly subscription quotas, active pins, and a keyboard-accessible menu to inspect full quota details or pin a model (using the live `agy models` catalog for Gemini).
  - When an agent hits its subscription limit, colleagues automatically take over pending/failed work.
  - A compact status strip above the composer shows live running agent avatars, elapsed seconds, and a **needs you** jump button whenever a question, blocked report, or unresolved error awaits your action (hidden automatically when idle).
- **Windows-First Safety & Hardening**
  - Safe process spawning on Windows (`.exe`, `.cmd`, `.bat` shims unwrapped directly to `node.exe` or native executables — never `shell: true` with user input).
  - Full process-tree termination on **Stop** (`taskkill /T /F` on Windows).
  - Long `agy` prompts on Windows automatically stream over `stdin` to avoid the 32,767-char `CreateProcessW` limit.
  - Requires an open workspace folder before running any agent; respects VS Code Restricted Mode.
- **Languages**
  - Full UI and agent instructions in **Vietnamese** (`vi`, default), **English** (`en`), and **Russian** (`ru`), or `auto` following VS Code's display language.

---

## Prerequisites & Installation

You need at least one official CLI installed and signed in on your machine:

- [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code) (`claude`)
- [Codex CLI](https://github.com/openai/codex) (`codex`)
- Antigravity CLI (`agy`)

Any subset works — DinoRoom forms a team from the agents it detects. If a CLI is outside `PATH`, set its path in **User Settings** (`dinoroom.agents.*.path`).

### Install from VSIX (or Marketplace / Open VSX once published)

1. Open the **Extensions** view (`Ctrl+Shift+X`).
2. Click `...` → **Install from VSIX...** (or run `Extensions: Install from VSIX...` from the Command Palette).
3. Select `dinoroom.vsix` and reload the window if prompted.

### Build from Source

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run package   # creates dinoroom.vsix
```

For quick UI preview without VS Code, serve the repository root locally and open `preview/index.html` (supports `?theme=light`, `?empty=1`, `?team=1`, `?quota=1`, `?untrusted=1`, `?lang=en|ru|vi`).

---

## Access Modes

Defaults are intentionally conservative: **Read only** access and **Autopilot off**.

| Mode | Claude Code | Codex CLI | Antigravity (`agy`) |
| --- | --- | --- | --- |
| **Read only** | `dontAsk` + read-only allowlist (Read/Grep/Glob, safe git/read commands; no `find`) | `sandbox_mode=read-only` + `approval_policy=never` | `--mode plan` (no shell) |
| **Edits** | `--permission-mode auto` | `workspace-write` + network | `--dangerously-skip-permissions --sandbox` |
| **Full access** | `bypassPermissions` | `danger-full-access` + `approval_policy=never` | `--dangerously-skip-permissions` |

Brainstorms, debates, reviews, and team planning always run read-only. In Restricted Mode or when no workspace folder is open, DinoRoom blocks all agent runs.

---

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `dinoroom.language` | `"vi"` | UI and agent instruction language (`vi`, `en`, `ru`, or `auto`). |
| `dinoroom.userTitle` | `"CEO"` | How agents address you in prompts and chat transcripts. |
| `dinoroom.systemPrompt` | `""` | Custom shared team prompt (`""` uses the built-in template). Supports `{{agent}}`, `{{others}}`, `{{cwd}}`, `{{user}}`. |
| `dinoroom.agents.{claude,codex,gemini}.enabled` | `true` | Enable or disable each CLI agent. |
| `dinoroom.agents.{claude,codex,gemini}.path` | `claude` / `codex` / `agy` | Binary path (`scope: "application"` — User Settings only). |
| `dinoroom.agents.claude.chrome` | `false` | Pass `--chrome` to Claude Code for Claude in Chrome. |
| `dinoroom.team.maxIterations` | `5` | Max autopilot iterations per team run. |
| `dinoroom.team.maxHandoffs` | `6` | Max consecutive `@mention` handoffs between agents (`0` disables). |
| `dinoroom.routing.classifier` | `"llm"` | `"llm"` (cheap classifier call) or `"heuristic"` (keyword-only, zero calls). |
| `dinoroom.routing.affinity` | built-in map | Preferred agent order per task domain. |
| `dinoroom.models` | built-in map | Model and default effort per complexity tier for each agent. |
| `dinoroom.strengths` | `{}` | Override built-in agent strength descriptions used by the router and lead. |

---

## Roadmap

- **Telegram bridge**: code is retained in the repository but currently **disabled** (`TELEGRAM_FEATURE = false`) with all commands, settings, UI buttons, and network polling turned off. It will be re-enabled in a future release after reviewing remote **Full access** safety.
- **Git worktree isolation**: running parallel team tasks in separate worktrees instead of sharing one working tree.

---

## License & Credits

Released under the [MIT License](LICENSE).

- UI components adapted from [SenUI](https://senui.app) (MIT, bundled under `src/webview/vendor/senui/LICENSE`).
- Brand SVG icons from [vnlogos](https://github.com/RinNguyens/vnlogos) (MIT, bundled under `src/webview/vendor/vnlogos/LICENSE`).
