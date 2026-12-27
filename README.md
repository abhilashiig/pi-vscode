# Pi Coding Agent for VS Code (`pi-vscode`)

A full-featured VS Code extension for **[Pi (`earendil-works/pi`)](https://github.com/earendil-works/pi)** inspired by the Claude Code, Codex, and Antigravity VS Code extensions.

## One-Line Install

**macOS / Linux:**
```bash
curl -fsSL https://raw.githubusercontent.com/abhilashiig/pi-vscode/main/install.sh | sh
```

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/abhilashiig/pi-vscode/main/install.ps1 | iex
```

To target Cursor, VS Code Insiders, or VSCodium:
```bash
curl -fsSL https://raw.githubusercontent.com/abhilashiig/pi-vscode/main/install.sh | sh -s -- --editor cursor
```

The installer downloads the latest prebuilt `.vsix` from GitHub Releases when available, or automatically builds and installs from source.

## Highlights

- **Works without Pi CLI installed**: Bundles `@earendil-works/pi-coding-agent` and runs it via VS Code's built-in Node runtime (`ELECTRON_RUN_AS_NODE=1`), while optionally letting you switch to a system-installed `pi` binary at any time.
- **100% Pi CLI compatible**: Speaks Pi's official `--mode rpc` JSONL protocol and shares `~/.pi/agent/` and `<workspace>/.pi/` directly — sessions, credentials, extensions, skills, prompt templates, `AGENTS.md` rules, `models.json`, and `mcp.json` stay completely in sync between terminal `pi` and VS Code.
- **Dual Chat Experience**:
  - **Dedicated Agent Chat Panel** (Activity Bar sidebar + openable as a side-by-side Editor Tab): streaming markdown, collapsible thinking blocks, live tool call cards with inline `edit` diffs & clickable file links, `@file` mentions, image paste/upload, `!bash` direct execution, streaming Steer / Follow-up queue controls, session history switcher (resume CLI sessions!), and context/cost meter.
  - **Native VS Code `@pi` Chat Participant**: mention `@pi` right inside VS Code's built-in Chat panel with `/new`, `/compact`, `/model`, `/thinking`, `/status`, `/commands`, `/reload`, `#file` references, and full extension command forwarding.
- **First-Class Pi Extensions in Chat**:
  - Live `/` autocomplete for extension commands, `/skill:...` skills, and prompt templates via `get_commands`.
  - Full RPC Extension UI subprotocol support: interactive `select`, `confirm`, `input`, and `editor` cards rendered right in chat (with native VS Code QuickPick/dialog fallback for `@pi`), plus `notify`, `setStatus`, `setWidget`, `setTitle`, and `set_editor_text`.
- **Complete Built-in Pi Settings & Management Center**:
  - **Providers & Auth**: Focused list of major providers (Anthropic, OpenAI, OpenAI Codex, Google Gemini, GitHub Copilot, OpenRouter, OpenCode Zen, OpenCode Go, Radius) plus first-class **Custom OpenAI-Compatible API** provider management (`models.json`) for Ollama, vLLM, LM Studio, LiteLLM, or any OpenAI-format endpoint, with API key / `!command` storage and one-click OAuth login.
  - **Models & Custom Endpoints**: Default model/thinking/cache-warming settings + visual & JSON editor for `models.json` (Ollama, vLLM, LiteLLM, Azure Foundry, custom gateways).
  - **Rules & System Prompts**: Edit Global (`~/.pi/agent/AGENTS.md`, `APPEND_SYSTEM.md`, `SYSTEM.md`) and Project (`AGENTS.md`, `.pi/APPEND_SYSTEM.md`, `.pi/SYSTEM.md`) directly in-panel or open in VS Code editor.
  - **Extensions & Packages**: Toggle built-in extensions (`mcp`, `codemode`, `tool-search`, `llama.cpp`), install/remove/update npm/git/local Pi packages, browse & scaffold local extensions, skills, and prompt templates.
  - **MCP Servers**: Add/toggle/remove Global & Project stdio & streamable HTTP MCP servers, configure exposure (`codemode`, `deferred`, `direct`, `hidden`), OAuth login, and run diagnostics (`pi mcp list`).
  - **General & Runtime**: Tools, compaction, retries, transport, queue delivery modes, project trust, and VS Code runtime mode.

## Quick Start (Development)

```bash
cd pi-vscode
npm install --ignore-scripts
npm --prefix webview-ui install
npm run build
```

Press **F5** in VS Code to launch an Extension Development Host with `pi-vscode` loaded, or package a `.vsix`:

```bash
npm run package
code --install-extension pi-vscode-0.1.0.vsix
```

## Pulling Upstream Pi Changes

See `UPSTREAM_SYNC.md` in the repository root for syncing with new releases or unreleased `main` commits from `https://github.com/earendil-works/pi`.

```bash
# Pull latest published @earendil-works/pi-coding-agent & run live RPC compat checks
npm run sync-pi

# Or pull & build directly from https://github.com/earendil-works/pi (main, tag, or commit)
npm run sync-pi -- --source github --ref main
```
