<div align="center">

<img src="media/icon.png" alt="DinoRoom" width="108" height="108" />

# DinoRoom

**Multi-agent AI team chat for VS Code & compatible editors.**  
Orchestrate **Claude Code**, **Codex CLI**, and **Antigravity (`agy`)** together in one panel using your own official CLI subscriptions — **no API keys extracted, no proxy servers.**

[![Version](https://img.shields.io/badge/version-0.1.2-f59e0b?style=flat-square)](https://github.com/trunghai1312000/dino-room/releases)
[![VS Code](https://img.shields.io/badge/VS%20Code-%5E1.95.0-007acc?style=flat-square&logo=visualstudiocode&logoColor=white)](https://code.visualstudio.com/)
[![License](https://img.shields.io/badge/license-MIT-22c55e?style=flat-square)](LICENSE)
[![Agents](https://img.shields.io/badge/CLIs-Claude%20%C2%B7%20Codex%20%C2%B7%20Antigravity-6366f1?style=flat-square)](#-prerequisites)
[![Languages](https://img.shields.io/badge/i18n-EN%20%7C%20VI%20%7C%20RU-64748b?style=flat-square)](#-configuration)

[Features](#-features) · [How It Works](#-how-it-works) · [Modes & Mentions](#-modes--mentions) · [Quick Start](#-quick-start) · [Safety](#-safety--access-modes) · [Configuration](#-configuration) · [Roadmap](#-roadmap)

</div>

<br />

<div align="center">
<table>
  <tr>
    <td align="center" width="50%">
      <img src="media/screenshot-chat-dark.png" alt="DinoRoom Dark Theme — Smart Routing, Code Diff, and Cross-Review" width="380" />
      <br />
      <sub><b>Dark Theme</b> · Smart routing, turn-only Code Diff &amp; cross-vendor review</sub>
    </td>
    <td align="center" width="50%">
      <img src="media/screenshot-team-light.png" alt="DinoRoom Light Theme — Team Mode, Run Board, and Status Strip" width="380" />
      <br />
      <sub><b>Light Theme</b> · Team Lead plan, live Run Board &amp; Status Strip</sub>
    </td>
  </tr>
</table>
</div>

---

## ✨ Features

Works natively in **VS Code**, **Antigravity**, **Cursor**, **Windsurf**, and **VSCodium** by spawning the official `claude`, `codex`, and `agy` CLIs directly inside your workspace.

<table>
  <tr>
    <td width="50%" valign="top">
      <b>🧭 Smart Routing &amp; Effort Control</b><br />
      A lightweight classifier scores complexity (<code>trivial → critical</code>) and domain to pick the right agent automatically. Fine-tune <b>Usage</b>, <b>Effort</b> (<code>Auto → XHigh</code>), <b>Mode</b>, and <b>Access</b> right from the composer toolbar.
    </td>
    <td width="50%" valign="top">
      <b>👥 Team Mode &amp; Selectable Lead</b><br />
      Pick <b>Auto</b> or pin <b>Claude</b>, <b>Codex</b>, or <b>Gemini</b> as Team Lead. The lead splits work into non-overlapping scopes, tracks progress on the live <b>Run Board</b>, and reviews the final result.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>💡 Brainstorm &amp; Cross-Vendor Review</b><br />
      Run <code>@all</code> for parallel opinions plus a moderator synthesis. Click <b>Review</b> to have a <i>different vendor</i> audit the output read-only, <b>Fix</b> to send remarks back, or <b>Stronger</b> to escalate one tier.
    </td>
    <td width="50%" valign="top">
      <b>🖼️ Native Image Attachments</b><br />
      Paste screenshots (<code>Ctrl+V</code>), drag &amp; drop, or attach up to 4 images per message (<code>PNG</code>, <code>JPEG</code>, <code>WebP</code>, <code>GIF</code>, ≤ 8 MB). Passed natively to Claude, Codex, and Antigravity.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>🧩 Turn-Only Code Diff</b><br />
      Collapsible diff card at the bottom of replies showing <i>only</i> lines changed during that turn — pre-existing dirty edits stay out. Works in Git repos and plain folders, with CRLF normalization.
    </td>
    <td width="50%" valign="top">
      <b>📝 Custom Shared Prompt &amp; Title</b><br />
      Click the header note icon to edit your user title (default: <code>CEO</code>) and the shared team prompt using <code>{{agent}}</code>, <code>{{others}}</code>, <code>{{cwd}}</code>, and <code>{{user}}</code> placeholders.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>📊 Live Quotas &amp; Failover</b><br />
      Header cards track 5-hour and weekly subscription quotas, let you pin models via click or keyboard (live <code>agy models</code> catalog for Gemini), and automatically hand off tasks when an agent hits its limit.
    </td>
    <td width="50%" valign="top">
      <b>🛡️ Windows-First Safety</b><br />
      Direct shim resolution without <code>shell: true</code> user input, full process-tree kill (<code>taskkill /T /F</code>) on Stop, <code>stdin</code> prompt streaming for long <code>agy</code> runs, and Restricted Mode guards.
    </td>
  </tr>
</table>

---

## 🔄 How It Works

```mermaid
flowchart LR
    U["You<br/>Prompt · @mentions · Images"] --> R["DinoRoom<br/>Router & Orchestrator"]
    R --> C["Claude Code<br/>claude CLI"]
    R --> X["Codex CLI<br/>codex CLI"]
    R --> G["Antigravity<br/>agy CLI"]
    C & X & G --> O["Run Board · Code Diff<br/>Cross-Review · Status Strip"]
```

- For **Antigravity (`agy`)**, pinned effort automatically maps to the matching model slug suffix (e.g., `-low`, `-medium`, `-high`, `-xhigh`) and skips `--effort` for models that reject it (such as `gemini-pro-orchestrator*`).
- A compact **Status Strip** appears above the composer while agents run, showing active avatars, elapsed seconds, and a **needs you** jump button whenever a question or error awaits your action (auto-hidden when idle).
- Full UI and agent instructions in **Vietnamese** (`vi`, default), **English** (`en`), and **Russian** (`ru`), or `auto` following VS Code.

---

## 💬 Modes & Mentions

| Input / Action | Behavior | Execution Access |
| --- | --- | --- |
| Plain message *(Auto)* | Router picks the best agent, model tier, and effort | Composer Access picker |
| `@claude` · `@codex` · `@gemini` | Direct message (multiple mentions run in parallel) | Composer Access picker |
| `@all` *(or `@tatca`, `@alll`)* | Independent brainstorm from every available agent + moderator synthesis | Always **Read only** |
| **Team** mode | Lead plans non-overlapping tasks, delegates, tracks Run Board, and checks results | Plan: **Read only** · Tasks: Composer picker |
| **Autopilot** toggle | Repeats plan → execute → verify until done or `dinoroom.team.maxIterations` (default: **off**) | Composer Access picker |
| **Review** / **Fix** / **Stronger** | Cross-vendor audit / send remarks back to author / rerun one tier higher | Review: **Read only** |

---

## 🔍 Feature Deep-Dives

### Image Attachments

Attach up to **4 images** per message (`PNG`, `JPEG`, `WebP`, `GIF`, max **8 MB** each) via `Ctrl+V` clipboard paste, drag & drop, or the composer attach button. Files are saved under extension storage (`attachments/<conversationId>/`) outside chat history JSON and deleted automatically when you remove the chat.

| Agent | How images are passed |
| --- | --- |
| **Claude Code** | `--input-format stream-json` with base64 `image` blocks before text + `--add-dir` |
| **Codex CLI** | Native `--image <path>` flags + fallback path note |
| **Antigravity (`agy`)** | `--add-dir <attachmentsDir>` + explicit path prompt so `agy` inspects each image directly |

### Customizable Prompt & User Title

Click the note icon in the chat header to open the built-in prompt editor popover. Settings persist in VS Code User Settings:

- `dinoroom.userTitle` — how agents address you in transcripts and instructions (default: `"CEO"`).
- `dinoroom.systemPrompt` — custom shared team prompt (`""` uses the built-in template). Supports `{{agent}}`, `{{others}}`, `{{cwd}}`, and `{{user}}`.

### Windows-First Safety & Hardening

- Unwraps `.cmd` / `.bat` shims directly to `node.exe` or native executables — never invokes `shell: true` with user input.
- Terminates the full child process tree on **Stop** (`taskkill /T /F` on Windows).
- Streams long `agy` prompts over `stdin` to stay safely under Windows' 32,767-char `CreateProcessW` limit.
- Blocks all agent runs when no workspace folder is open or when VS Code is in Restricted Mode.

---

## 🚀 Quick Start

### Prerequisites

Install and sign in to at least one official CLI (any subset works — DinoRoom forms a team from the agents it detects):

- [Claude Code CLI](https://docs.anthropic.com/en/docs/claude-code) (`claude`)
- [Codex CLI](https://github.com/openai/codex) (`codex`)
- Antigravity CLI (`agy`)

If a CLI lives outside your `PATH`, set its executable path in **User Settings** (`dinoroom.agents.*.path`).

### Install from VSIX

1. Open the **Extensions** view (`Ctrl+Shift+X`).
2. Click **`...`** → **Install from VSIX...** (or run `Extensions: Install from VSIX...` from the Command Palette).
3. Select `dinoroom.vsix` and reload the window if prompted.

### Build from Source

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run package   # outputs dinoroom.vsix
```

To preview the UI outside VS Code, serve the repository root locally and open `preview/index.html` (supports `?theme=light`, `?empty=1`, `?team=1`, `?quota=1`, `?untrusted=1`, `?lang=en|vi|ru`, `?showcase=chat|team`).

---

## 🛡️ Safety & Access Modes

> [!IMPORTANT]
> Defaults are intentionally conservative: **Read only** access and **Autopilot off**. Brainstorms, debates, reviews, and team planning always run read-only. In Restricted Mode or without an open workspace folder, DinoRoom blocks all agent executions.

| Mode | Claude Code | Codex CLI | Antigravity (`agy`) |
| --- | --- | --- | --- |
| **Read only** *(default)* | `dontAsk` + read-only allowlist (Read/Grep/Glob, safe git/read commands; no `find`) | `sandbox_mode=read-only` + `approval_policy=never` | `--mode plan` (no shell) |
| **Edits** | `--permission-mode auto` | `workspace-write` + network | `--dangerously-skip-permissions --sandbox` |
| **Full access** | `bypassPermissions` | `danger-full-access` + `approval_policy=never` | `--dangerously-skip-permissions` |

---

## ⚙️ Configuration

| Setting | Default | Description |
| --- | --- | --- |
| `dinoroom.language` | `"vi"` | UI and agent instruction language (`vi`, `en`, `ru`, or `auto`). |
| `dinoroom.userTitle` | `"CEO"` | How agents address you in prompts and chat transcripts. |
| `dinoroom.systemPrompt` | `""` | Custom shared team prompt (`""` uses built-in template). Supports `{{agent}}`, `{{others}}`, `{{cwd}}`, `{{user}}`. |
| `dinoroom.agents.{claude,codex,gemini}.enabled` | `true` | Enable or disable each CLI agent. |
| `dinoroom.agents.{claude,codex,gemini}.path` | `claude` / `codex` / `agy` | Binary path (`scope: "application"` — User Settings only). |

<details>
<summary><b>Advanced routing, team &amp; model settings</b></summary>

<br />

| Setting | Default | Description |
| --- | --- | --- |
| `dinoroom.agents.claude.chrome` | `false` | Pass `--chrome` to Claude Code for Claude in Chrome. |
| `dinoroom.team.maxIterations` | `5` | Max autopilot iterations per team run (`1–30`). |
| `dinoroom.team.maxHandoffs` | `6` | Max consecutive `@mention` handoffs between agents (`0` disables). |
| `dinoroom.routing.classifier` | `"llm"` | `"llm"` (lightweight classifier call) or `"heuristic"` (keyword-only, zero calls). |
| `dinoroom.routing.affinity` | built-in map | Preferred agent order per task domain. |
| `dinoroom.models` | built-in map | Model and default effort per complexity tier for each agent. |
| `dinoroom.strengths` | `{}` | Override built-in agent strength descriptions used by the router and lead. |

</details>

---

## 🗺️ Roadmap

- **Telegram bridge** — source code is retained but currently **disabled** (`TELEGRAM_FEATURE = false`), with all commands, settings, UI controls, and network polling turned off. It will be re-enabled only after a dedicated remote **Full access** safety review.
- **Git worktree isolation** — run parallel team tasks in isolated worktrees instead of sharing a single working tree.

---

## 📄 License & Credits

Released under the [MIT License](LICENSE).

- UI components adapted from [SenUI](https://senui.app) (MIT — `src/webview/vendor/senui/LICENSE`).
- Brand SVG icons from [vnlogos](https://github.com/RinNguyens/vnlogos) (MIT — `src/webview/vendor/vnlogos/LICENSE`).
