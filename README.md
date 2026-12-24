# AI Status (VS Code Extension)

**AI Status** is a lightweight, local-first TypeScript VS Code extension that inspects AI coding tools installed on your machine and displays their token consumption, session counts, model breakdowns, and rate-limit quotas directly inside VS Code.

No API keys, cloud polling, or native Node bindings are required — everything is read locally and read-only from each tool's standard local state files and SQLite databases.

## Features

- **Status Bar Usage Groups**: Shows quota progress as five-segment bars such as `▰▱▱▱▱`, grouped by tool with `│` separators. The 5-hour and weekly settings control inline display. Hover to see every reported window grouped by tool, with its percentage and reset time when available. Click to open the Dashboard.
- **Click-to-Detail Webview Dashboard (`AI Status: Open Dashboard`)**: Groups Quota-Tracked and Local Activity tools into compact cards. Click any card (or press `Enter` / `Space`) to expand its full-width inline detail panel with rounded CSS quota bars, stacked token breakdown bars, and per-model usage bars; click again, click **Close**, or press `Escape` to dismiss.
- **Explorer Sidebar (`AI Status`)**: Flat list of detected AI tools in the Explorer view — hover any tool item to inspect its complete per-tool breakdown, quota bars, and model shares without expanding nested tree nodes, or click to open the Dashboard.
- **Quick-Pick Summary (`AI Status: Show Summary`)**: Keyboard-friendly Command Palette menu with drill-down into quotas, tokens, models, and local data sources.
- **Fast & Bounded Local Scanning**: Bundled with `esbuild` with zero native Node dependencies, and caps JSONL history scanning (preferring the most recently modified files) so 60-second background refreshes stay fast even on large local histories.

## Supported Local AI Tools & Metrics

| Tool | Local Data Sources | Metrics Displayed |
| --- | --- | --- |
| **Codex** | `~/.codex/state_5.sqlite`, `~/.codex/sessions/**/*.jsonl`, Orca readings fallback | 5h Session & Weekly rate-limit % with reset countdown, plan type, total threads, total tokens, per-model token/thread breakdown, latest session tokens |
| **Claude Code** | `~/.claude/stats-cache.json`, `~/.claude/projects/*/*.jsonl`, Orca readings (if present) | Total tokens (input, output, cache read, cache creation), sessions, messages, tool calls, estimated cost, per-model breakdown |
| **Antigravity** | `<AppSupport>/orca/orca-usage-readings.json`, `~/.gemini/antigravity/{conversations,brain}`, `~/.gemini/antigravity-cli` | Gemini 5h & Weekly quotas, 3rd-Party 5h & Weekly quotas with reset countdowns, local conversations & brain workspaces, tracked accounts |
| **GitHub Copilot** | `~/.copilot/session-state/*/{workspace.yaml,events.jsonl}`, `~/.copilot/data.db`, Orca readings | Monthly Premium (AIC), Chat, & Completions quota %, total tokens (input/output/cached), sessions, messages, premium requests, API duration, per-model requests/tokens |
| **Gemini CLI** | `~/.gemini/tmp/*/chats/session-*.{jsonl,json}`, `~/.gemini/settings.json` | Sessions, distinct projects, messages, token & per-model totals (when recorded), last active time |
| **Orca** | `<AppSupport>/orca/{orca-stats.json,agent-session-domain.db,orca-usage-readings.json,orca-usage-worktree-history.json}` | Total agents spawned, total agent runtime, PRs created, active sessions, worktrees, tracked quota feeds |
| **Cursor** | `~/.cursor/ai-tracking/ai-code-tracking.db`, `~/.cursor/projects/*` | Scored commits, AI vs. human attributed lines, conversation summaries, tracked projects |
| **OpenCode** | `<XdgData>/opencode/opencode.db` | Sessions, messages, last active timestamp (supports both `session_v2`/`session_message` and legacy `session`/`message` schemas) |

## Cross-Platform Notes & Requirements

- **`sqlite3` CLI (`>= 3.33`)**: Required to read local SQLite databases in read-only JSON mode (`sqlite3 -readonly -json`) for **Codex** (`state_5.sqlite`), **Cursor** (`ai-code-tracking.db`), **OpenCode** (`opencode.db`), **Orca** (`agent-session-domain.db`), and **GitHub Copilot** (`data.db`).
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
- `AI Status: Rescan Local Tools` (`aiStatus.refresh`) — Checks all enabled tools again and updates the Status Bar, Explorer, and Dashboard. Also available in the Dashboard header and Explorer toolbar. Orca is detected by its application or CLI in supported locations, so retained Orca data alone does not keep it in the tool list.

## Configuration

Background scans reuse bounded in-memory usage data from unchanged Codex, Claude Code, Copilot, and Gemini CLI session files. **Rescan Local Tools** clears the history cache before reading again.

Successful SQLite query results are reused for up to five minutes while quota sources continue to refresh at the normal interval. **Rescan Local Tools** also refreshes SQLite data immediately.

The Dashboard defers rendering while hidden and updates only its time labels when the underlying data is unchanged.

Open the Dashboard's **Settings** tab to edit any AI Status setting. Changes are saved to VS Code as you edit. **Rescan Local Tools** is available from either Dashboard tab.

| Setting | Default | Description |
| --- | --- | --- |
| `aiStatus.refreshIntervalSeconds` | `60` | Automatic background refresh interval in seconds (minimum `10`). |
| `aiStatus.statusBarMode` | `"compact"` | When no enabled 5-hour or weekly usage is available inline, `"compact"` displays `AI (N)` and highlights quota alerts. `"detailed"` can also display the highest other quota or total observed tokens. |
| `aiStatus.showFiveHourUsage` | `true` | Show each tool's 5-hour quota progress in the Status Bar. |
| `aiStatus.showWeeklyUsage` | `true` | Show each tool's weekly quota progress in the Status Bar. |
| `aiStatus.quotaView` | `"used"` | Show used or remaining quota in bars and summaries. Alerts continue to use the used percentage. |
| `aiStatus.enabledProviders` | All 8 providers | Subset of providers to inspect. Use `[]` to disable all providers. Orca quota readings are loaded only when an enabled provider uses them. |
| `aiStatus.warningThresholdPercent` | `75` | Quota % threshold for warning highlight. |
| `aiStatus.criticalThresholdPercent` | `90` | Quota % threshold for critical highlight. |
| `aiStatus.showUndetectedProviders` | `false` | Include undetected tools in the dashboard and sidebar. |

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
