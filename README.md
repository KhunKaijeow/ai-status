# AI Status (VS Code Extension)

**AI Status** is a lightweight, local-first TypeScript VS Code extension that inspects AI coding tools installed on your machine and displays their token consumption, session counts, model breakdowns, and rate-limit quotas directly inside VS Code.

AI Status refreshes local usage when VS Code starts. In a trusted workspace with **Allow Online Quota Checks** enabled in VS Code User Settings, the startup refresh also checks supported account quotas through each tool's signed-in CLI. The **Auto Refresh Live Quotas** setting controls later background quota checks.

## Install and get started

1. In VS Code 1.85 or newer, open the Command Palette and run **Extensions: Install from VSIX...**. Select `ai-status-0.1.0.vsix`. You can install it over an existing AI Status installation.
2. Run **AI Status: Open Dashboard** or click the **AI** item in the Status Bar.
3. To see live account quotas, use a trusted workspace and enable **AI Status: Allow Online Quota Checks** in **VS Code User Settings**. In the Dashboard's **CLI Setup** tab, use **Check status** for your provider and sign in if needed. Select **Refresh** to check the quotas immediately.

See [Development and verification](#development-and-verification) for building the VSIX from source.

## Features

- **Status Bar** shows five-segment quota bars such as `▰▱▱▱▱`, grouped by tool. Settings control the 5-hour and weekly bars, and other available periods such as Copilot's monthly quota can also appear. Hover for reported windows, percentages and reset times. Click to open the Dashboard.
- **Dashboard Overview** shows full-width cards grouped by quota tracking or local activity. Each card displays available quota windows, token and session totals, model breakdowns and data sources. Card details stack on narrow panels, and warning text wraps.
- **Dashboard Settings** lets you choose used or remaining quota, manage providers and configure the Status Bar, alert thresholds and refresh interval. The online permission opens in VS Code User Settings.
- **Explorer Sidebar (`AI Status`)**: Flat list of detected AI tools in the Explorer view — hover any tool item to inspect its complete per-tool breakdown, quota bars, and model shares without expanding nested tree nodes, or click to open the Dashboard.
- **Quick-Pick Summary (`AI Status: Show Summary`)**: Keyboard-friendly Command Palette menu with drill-down into quotas, tokens, models, and local data sources.
- **Fast & Bounded Local Scanning**: Bundled with `esbuild` with zero native Node dependencies, and caps JSONL history scanning (preferring the most recently modified files) so 60-second background refreshes stay fast even on large local histories.

## Supported Local AI Tools & Metrics

| Tool | Data sources | Metrics displayed |
| --- | --- | --- |
| **Codex** | `~/.codex/state_5.sqlite`, `~/.codex/sessions/**/*.jsonl`, signed-in Codex App Server | 5-hour and weekly quota with reset times, plan, threads, tokens, model breakdown and latest session tokens |
| **Claude Code** | `~/.claude/stats-cache.json`, `~/.claude/projects/*/*.jsonl`, optional Claude status line feed | 5-hour and weekly account quota when reported, tokens, sessions, messages, tool calls, estimated cost and model breakdown |
| **Antigravity** | `agy usage --json` (CLI 1.5.22+), `~/.gemini/antigravity/{conversations,brain}` | Account quota windows and resets when reported, local conversations and brain workspaces |
| **GitHub Copilot** | Signed-in Copilot CLI account quota RPC, `~/.copilot/session-state/*/{workspace.yaml,events.jsonl}`, `~/.copilot/data.db` | Monthly quota when reported, tokens, sessions, messages, premium requests, API duration and model breakdown |
| **Gemini CLI** | `~/.gemini/tmp/*/chats/session-*.{jsonl,json}`, `~/.gemini/settings.json` | Sessions, distinct projects, messages, token & per-model totals (when recorded), last active time |
| **Cursor** | `~/.cursor/ai-tracking/ai-code-tracking.db`, `~/.cursor/projects/*` | Scored commits, AI vs. human attributed lines, conversation summaries, tracked projects |
| **OpenCode** | `<XdgData>/opencode/opencode.db` | Sessions, messages, last active timestamp (supports both `session_v2`/`session_message` and legacy `session`/`message` schemas) |

## Cross-Platform Notes & Requirements

- **`sqlite3` CLI (`>= 3.33`)**: Required to read local SQLite databases in read-only JSON mode (`sqlite3 -readonly -json`) for **Codex** (`state_5.sqlite`), **Cursor** (`ai-code-tracking.db`), **OpenCode** (`opencode.db`), and **GitHub Copilot** (`data.db`).
  - **macOS**: Check the installed version with `sqlite3 --version`. AI Status also checks supported Homebrew locations.
  - **Linux**: Install via your package manager (e.g., `sudo apt install sqlite3`, `sudo dnf install sqlite`, or `sudo pacman -S sqlite`).
  - **Windows**: Install the WinGet package with `winget install SQLite.SQLite` or put the native executable at `%LOCALAPPDATA%\SQLite\sqlite3.exe`.
  - **Graceful Fallback**: If `sqlite3` (`>= 3.33`) is missing or fails to start, AI Status continues reading all JSON/JSONL/YAML sources normally and surfaces a non-intrusive status note in the Status Bar hover tooltip, Explorer sidebar, and Dashboard indicating which SQLite-backed tools have partial metrics.
- **Platform Data Paths**:
  - `<AppSupport>`: `~/Library/Application Support` (macOS), `$XDG_CONFIG_HOME` or `~/.config` (Linux), `%APPDATA%` (Windows).
  - `<XdgData>`: `$XDG_DATA_HOME` or `~/.local/share` (macOS/Linux), `%LOCALAPPDATA%` (Windows).
  - Dot-directories (`~/.codex`, `~/.claude`, `~/.copilot`, `~/.gemini`, `~/.cursor`) are resolved relative to the current user's home directory on all platforms.

## Commands

- `AI Status: Open Dashboard` (`aiStatus.openDashboard`) — Triggered when clicking the status bar item or any Explorer sidebar tool item.
- `AI Status: Show Summary` (`aiStatus.showQuickPick`) — Opens the Quick-Pick summary menu from the Command Palette.
- `AI Status: Rescan Local Tools` (`aiStatus.refresh`) — Checks all enabled tools again and updates the Status Bar, Explorer, and Dashboard. Also available in the Dashboard header and Explorer toolbar.
- `AI Status: Copy Claude Quota Status Line Setup` (`aiStatus.copyClaudeQuotaSetup`) — Copies the optional Claude Code quota setup. Also available in **CLI Setup** when Claude Code is enabled.

## Refresh and quota sources

| Action | Local usage | Live account quotas |
| --- | --- | --- |
| **Open VS Code** | Scans immediately at startup. | Checks supported providers at startup with online permission. |
| **Refresh** | Scans immediately, refreshes SQLite metrics and reuses cached parses of unchanged session files. | Checks supported providers immediately with online permission. |
| **Rescan Local Tools** | Performs a refresh after clearing the session file cache. | Checks supported providers immediately with online permission. |
| **Background interval** | Scans at the configured interval and reuses recent SQLite results for up to five minutes. | Checks Antigravity and Copilot at most once every five minutes when automatic live checks are enabled. |

Live checks require a trusted workspace and permission in VS Code User Settings. The Dashboard defers rendering while hidden and updates only its time labels when the underlying data is unchanged.

### CLI Setup

The **CLI Setup** tab explains how enabled providers supply quota data. **Install CLI** opens the provider's official instructions. **Sign in** opens its login command in a VS Code terminal. **Check status** checks supported installation locations and verifies sign-in where possible. Copilot sign-in verification queries its account quota and requires online quota permission.

- **Codex** reads account limits through Codex App Server at startup and on manual refresh. Local session records can also supply quota updates. After a recorded window passes its reset time, the Dashboard shows **Awaiting a fresh reading** and excludes that percentage from alerts.
- **Antigravity** uses the signed-in `agy` CLI. AI Status retries once if the command times out, the service is temporarily unavailable, or Windows Credential Manager denies access. An explicit sign-in error directs you to **CLI Setup**.
- **GitHub Copilot** uses the standalone signed-in Copilot CLI to query account quota.
- **Gemini CLI** provides local activity metrics. The Gemini model quota shown in the Antigravity card comes from Antigravity's signed-in CLI.

### Claude Code quota

Run **AI Status: Copy Claude Quota Status Line Setup** and merge the copied `statusLine` property into `~/.claude/settings.json`. The status line script requires `node` on PATH. If you already have a status line, keep it and pass the same JSON input to the bundled `resources/claude-quota-statusline.cjs` as well. Claude reports quota after an API response for supported plans. The bridge stores the latest quota and reset data in `~/.ai-status/claude-quota.json`, and AI Status skips expired windows during reads. Repeat setup if the extension's installed path changes.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `aiStatus.refreshIntervalSeconds` | `60` | Automatic background refresh interval in seconds (minimum `10`). |
| `aiStatus.statusBarMode` | `"compact"` | When no enabled 5-hour or weekly usage is available inline, `"compact"` displays `AI (N)` and highlights quota alerts. `"detailed"` can also display the highest other quota or total observed tokens. |
| `aiStatus.showFiveHourUsage` | `true` | Show each tool's 5-hour quota progress in the Status Bar. |
| `aiStatus.showWeeklyUsage` | `true` | Show each tool's weekly quota progress in the Status Bar. |
| `aiStatus.quotaView` | `"used"` | Show used or remaining quota in bars and summaries. Alerts continue to use the used percentage. |
| `aiStatus.enabledProviders` | All 7 providers | Subset of providers to inspect. Use `[]` to disable all providers. |
| `aiStatus.allowOnlineQuotaChecks` | `false` | Permit Codex, Antigravity and Copilot online quota checks in trusted workspaces. Set this in VS Code **User Settings**. |
| `aiStatus.autoRefreshLiveQuotas` | `false` | Permit periodic Antigravity and Copilot quota checks after granting online permission. Set this in **User Settings**. |
| `aiStatus.warningThresholdPercent` | `75` | Quota % threshold for warning highlight. |
| `aiStatus.criticalThresholdPercent` | `90` | Quota % threshold for critical highlight. |
| `aiStatus.showUndetectedProviders` | `false` | Include undetected tools in the dashboard and sidebar. |

### CLI security

CLI checks require a trusted VS Code workspace. Restricted Mode still supports local JSON and JSONL data. AI Status locates native executables in supported install directories, including the Windows per-user and WinGet package directories and standard Unix installation directories. It checks the resolved executable path and ignores custom executable overrides and arbitrary PATH entries.

CLI processes receive a limited set of system, account-directory, locale and proxy variables. The extension omits API tokens and runtime injection options from the inherited environment. Codex and Copilot quota requests use account APIs over their respective CLI connections without starting a model session.

## Development and verification

```bash
# Install dependencies
npm install

# Type-check with TypeScript
npm run typecheck

# Bundle the extension with esbuild (outputs dist/extension.js)
npm run build

# Run unit tests with Vitest
npm test

# Run full verification (typecheck + build + tests)
npm run check

# Package VSIX
npx --yes @vscode/vsce package --out ai-status-0.1.0.vsix
```

To test interactively after building, run `code --extensionDevelopmentPath=.` from the repository root to launch an Extension Development Host window.

## License

[MIT](LICENSE)
