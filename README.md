# AI Status (VS Code Extension)

**AI Status** is a lightweight, local-first TypeScript VS Code extension that inspects AI coding tools installed on your machine and displays their token consumption, session counts, model breakdowns, and rate-limit quotas directly inside VS Code.

AI Status refreshes local usage when VS Code starts. In a trusted workspace with **Allow Online Quota Checks** enabled in VS Code User Settings, the startup refresh also checks supported account quotas through each tool's signed-in CLI. The **Auto Refresh Live Quotas** setting controls later background quota checks.

## Features

- **Status Bar Usage Groups**: Shows quota progress as five-segment bars such as `▰▱▱▱▱`, grouped by tool with `│` separators. The 5-hour and weekly settings control inline display. Hover to see every reported window grouped by tool, with its percentage and reset time when available. Click to open the Dashboard.
- **Webview Dashboard (`AI Status: Open Dashboard`)**: Groups Quota-Tracked and Local Activity tools into cards that show all collected quota windows, token breakdowns, and per-model usage inline.
- **Explorer Sidebar (`AI Status`)**: Flat list of detected AI tools in the Explorer view — hover any tool item to inspect its complete per-tool breakdown, quota bars, and model shares without expanding nested tree nodes, or click to open the Dashboard.
- **Quick-Pick Summary (`AI Status: Show Summary`)**: Keyboard-friendly Command Palette menu with drill-down into quotas, tokens, models, and local data sources.
- **Fast & Bounded Local Scanning**: Bundled with `esbuild` with zero native Node dependencies, and caps JSONL history scanning (preferring the most recently modified files) so 60-second background refreshes stay fast even on large local histories.

## Supported Local AI Tools & Metrics

| Tool | Local Data Sources | Metrics Displayed |
| --- | --- | --- |
| **Codex** | `~/.codex/state_5.sqlite`, `~/.codex/sessions/**/*.jsonl` | 5h Session & Weekly rate-limit % with reset countdown, plan type, total threads, total tokens, per-model token/thread breakdown, latest session tokens |
| **Claude Code** | `~/.claude/stats-cache.json`, `~/.claude/projects/*/*.jsonl`, optional Claude status line feed | 5-hour and weekly account quota when reported, tokens, sessions, messages, tool calls, estimated cost and model breakdown |
| **Antigravity** | `agy usage --json` (CLI 1.5.22+), `~/.gemini/antigravity/{conversations,brain}` | Account quota windows and resets when reported, local conversations and brain workspaces |
| **GitHub Copilot** | Signed-in Copilot CLI account quota RPC, `~/.copilot/session-state/*/{workspace.yaml,events.jsonl}`, `~/.copilot/data.db` | Monthly quota when reported, tokens, sessions, messages, premium requests, API duration and model breakdown |
| **Gemini CLI** | `~/.gemini/tmp/*/chats/session-*.{jsonl,json}`, `~/.gemini/settings.json` | Sessions, distinct projects, messages, token & per-model totals (when recorded), last active time |
| **Cursor** | `~/.cursor/ai-tracking/ai-code-tracking.db`, `~/.cursor/projects/*` | Scored commits, AI vs. human attributed lines, conversation summaries, tracked projects |
| **OpenCode** | `<XdgData>/opencode/opencode.db` | Sessions, messages, last active timestamp (supports both `session_v2`/`session_message` and legacy `session`/`message` schemas) |

## Cross-Platform Notes & Requirements

- **`sqlite3` CLI (`>= 3.33`)**: Required to read local SQLite databases in read-only JSON mode (`sqlite3 -readonly -json`) for **Codex** (`state_5.sqlite`), **Cursor** (`ai-code-tracking.db`), **OpenCode** (`opencode.db`), and **GitHub Copilot** (`data.db`).
  - **macOS**: Pre-installed on modern macOS (`sqlite3 --version` should be `>= 3.33.0`).
  - **Linux**: Install via your package manager (e.g., `sudo apt install sqlite3`, `sudo dnf install sqlite`, or `sudo pacman -S sqlite`).
  - **Windows**: Install via `winget install SQLite.SQLite` (or `choco install sqlite`) and ensure `sqlite3.exe` is on `PATH`.
  - **Graceful Fallback**: If `sqlite3` (`>= 3.33`) is missing or fails to start, AI Status continues reading all JSON/JSONL/YAML sources normally and surfaces a non-intrusive status note in the Status Bar hover tooltip, Explorer sidebar, and Dashboard indicating which SQLite-backed tools have partial metrics.
- **Platform Data Paths**:
  - `<AppSupport>`: `~/Library/Application Support` (macOS), `$XDG_CONFIG_HOME` or `~/.config` (Linux), `%APPDATA%` (Windows).
  - `<XdgData>`: `$XDG_DATA_HOME` or `~/.local/share` (macOS/Linux), `%LOCALAPPDATA%` (Windows).
  - Dot-directories (`~/.codex`, `~/.claude`, `~/.copilot`, `~/.gemini`, `~/.cursor`) are resolved relative to the current user's home directory on all platforms.

## Commands

- `AI Status: Open Dashboard` (`aiStatus.openDashboard`) — Triggered when clicking the status bar item or any Explorer sidebar tool item.
- `AI Status: Show Summary` (`aiStatus.showQuickPick`) — Opens the Quick-Pick summary menu from the Command Palette.
- `AI Status: Rescan Local Tools` (`aiStatus.refresh`) — Checks all enabled tools again and updates the Status Bar, Explorer, and Dashboard. Also available in the Dashboard header and Explorer toolbar.

## Configuration

To enable Claude Code quota, run **AI Status: Copy Claude Quota Status Line Setup** and merge the copied `statusLine` property into `~/.claude/settings.json`. The command requires `node` on PATH. If you already have a status line, keep it and integrate the bundled `resources/claude-quota-statusline.cjs` as an additional consumer of the same JSON input instead of replacing your configuration. Claude reports quota after an API response for supported plans. The bridge keeps only the latest reported quota and reset data in `~/.ai-status/claude-quota.json` and discards expired windows during reads. Repeat setup if the extension's installed path changes.

Background scans reuse bounded in-memory usage data from unchanged Codex, Claude Code, Copilot, and Gemini CLI session files. **Rescan Local Tools** clears the history cache before reading again.

Successful SQLite query results are reused for up to five minutes while quota sources continue to refresh at the normal interval. **Rescan Local Tools** also refreshes SQLite data immediately.

The Dashboard defers rendering while hidden and updates only its time labels when the underlying data is unchanged.

Open the Dashboard's **Settings** tab to edit AI Status settings. **Refresh** updates usage and SQLite metrics immediately while reusing cached parses of unchanged session files. **Rescan Local Tools** also clears the session file cache before refreshing.

The **CLI Setup** tab explains which quota sources use a CLI. **Install CLI** opens the provider's official instructions, and **Sign in** opens its login command in a VS Code terminal in a trusted workspace. **Check status** checks for a supported installation and verifies sign-in where possible. Copilot sign-in verification uses its account quota check, so it also requires the online quota permission in VS Code User Settings.

When a Codex quota window passes its reset time, AI Status marks it as awaiting a fresh reading and excludes the old percentage from alerts. **Rescan Local Tools** can read the current account limits through Codex App Server in a trusted workspace when **Allow Online Quota Checks** is enabled in VS Code User Settings. Starting a new Codex request can also provide an updated reading through the local session files.

| Setting | Default | Description |
| --- | --- | --- |
| `aiStatus.refreshIntervalSeconds` | `60` | Automatic background refresh interval in seconds (minimum `10`). |
| `aiStatus.statusBarMode` | `"compact"` | When no enabled 5-hour or weekly usage is available inline, `"compact"` displays `AI (N)` and highlights quota alerts. `"detailed"` can also display the highest other quota or total observed tokens. |
| `aiStatus.showFiveHourUsage` | `true` | Show each tool's 5-hour quota progress in the Status Bar. |
| `aiStatus.showWeeklyUsage` | `true` | Show each tool's weekly quota progress in the Status Bar. |
| `aiStatus.quotaView` | `"used"` | Show used or remaining quota in bars and summaries. Alerts continue to use the used percentage. |
| `aiStatus.enabledProviders` | All 7 providers | Subset of providers to inspect. Use `[]` to disable all providers. |
| `aiStatus.allowOnlineQuotaChecks` | `false` | Set in VS Code **User Settings** to permit Copilot and Antigravity online quota checks in trusted workspaces. This also applies to **Rescan Local Tools**. |
| `aiStatus.autoRefreshLiveQuotas` | `false` | Set in **User Settings** to refresh online quotas in the background at most once every five minutes after granting permission. |

| `aiStatus.warningThresholdPercent` | `75` | Quota % threshold for warning highlight. |
| `aiStatus.criticalThresholdPercent` | `90` | Quota % threshold for critical highlight. |
| `aiStatus.showUndetectedProviders` | `false` | Include undetected tools in the dashboard and sidebar. |

### CLI security

CLI checks require a trusted VS Code workspace. Restricted Mode still supports local JSON and JSONL data. AI Status locates native executables in supported install directories, including the Windows per-user and WinGet package directories and standard Unix installation directories. It checks the resolved executable path and ignores custom executable overrides and arbitrary PATH entries.

CLI processes receive a limited set of system, account-directory, locale and proxy variables. API tokens and runtime injection options from the extension host's environment are omitted. Sign in to the standalone Copilot CLI or Antigravity CLI directly. Copilot quota checks query the existing account without starting a model session.

## Development & Verification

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
npx --yes @vscode/vsce package
```

To test interactively in VS Code, open this folder in VS Code and press `F5` (or run `code --extensionDevelopmentPath=.`) to launch an Extension Development Host window.

## License

[MIT](LICENSE)
