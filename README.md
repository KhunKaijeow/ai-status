# AI Status (VS Code Extension)

**AI Status** is a lightweight, local-first TypeScript VS Code extension that inspects AI coding tools installed on your machine and displays their token consumption, session counts, model breakdowns, and rate-limit quotas directly inside VS Code.

No API keys, cloud polling, or native Node bindings are required — everything is read locally and read-only from each tool's standard local state files and SQLite databases.

## Features

- **Hover-First Status Bar**: Displays a compact `AI (N)` summary item alongside separate per-tool status bar items (e.g., `Codex 14%`, `Agy 36%`, `Copilot 5%`) with warning (`≥ 75%`) and critical (`≥ 90%`) highlights. Hovering over any tool immediately opens its dedicated `MarkdownString` tooltip with explicit-sized rounded SVG progress bars, reset countdowns, tokens, models, and Refresh / Dashboard links.
- **Hover-First Explorer Sidebar (`AI Status`)**: Clean flat list of detected AI tools (no nested expanding required) — hover any tool item to immediately view its complete per-tool usage breakdown, quota bars, and model shares.
- **Compact-by-Default Webview Dashboard (`AI Status: Open Dashboard`)**: Groups Quota-Tracked and Local Activity tools into sleek compact cards; hovering any card smoothly reveals a viewport-clamped floating detail popover with rounded CSS progress bars, stacked token breakdown bars, and per-model usage bars (click a card to pin).
- **Quick-Pick Summary (`AI Status: Show Summary`)**: Keyboard-friendly summary menu with drill-down into quotas, tokens, models, and local data sources.
- **Zero Native Binary Dependencies**: Bundled with `esbuild` (~45 KB) and reads SQLite databases safely via `sqlite3 -readonly -json`.

## Supported Local AI Tools & Metrics

| Tool | Local Data Sources | Metrics Displayed |
| --- | --- | --- |
| **Codex** | `~/.codex/state_5.sqlite`, `~/.codex/sessions/**/*.jsonl`, Orca readings fallback | 5h Session & Weekly rate-limit % with reset countdown, plan type, total threads, total tokens, per-model token/thread breakdown, latest session tokens |
| **Claude Code** | `~/.claude/stats-cache.json`, `~/.claude/projects/*/*.jsonl`, Orca readings (if present) | Total tokens (input, output, cache read, cache creation), sessions, messages, tool calls, estimated cost, per-model breakdown |
| **Antigravity** | `~/Library/Application Support/orca/orca-usage-readings.json`, `~/.gemini/antigravity/{conversations,brain}`, `~/.gemini/antigravity-cli` | Gemini 5h & Weekly quotas, 3rd-Party 5h & Weekly quotas with reset countdowns, local conversations & brain workspaces, tracked accounts |
| **GitHub Copilot** | `~/.copilot/session-state/*/{workspace.yaml,events.jsonl}`, `~/.copilot/data.db`, Orca readings | Monthly Premium (AIC), Chat, & Completions quota %, total tokens (input/output/cached), sessions, messages, premium requests, API duration, per-model requests/tokens |
| **Gemini CLI** | `~/.gemini/tmp/*/chats/session-*.{jsonl,json}`, `~/.gemini/settings.json` | Sessions, distinct projects, messages, token & per-model totals (when recorded), last active time |
| **Orca** | `~/Library/Application Support/orca/{orca-stats.json,agent-session-domain.db,orca-usage-readings.json,orca-usage-worktree-history.json}` | Total agents spawned, total agent runtime, PRs created, active sessions, worktrees, tracked quota feeds |
| **Cursor** | `~/.cursor/ai-tracking/ai-code-tracking.db`, `~/.cursor/projects/*` | Scored commits, AI vs. human attributed lines, conversation summaries, tracked projects |
| **OpenCode** | `~/.local/share/opencode/opencode.db` | Sessions, messages, last active timestamp (supports both `session_v2`/`session_message` and legacy `session`/`message` schemas) |

## Commands

- `AI Status: Show Summary` (`aiStatus.showQuickPick`) — Triggered when clicking the status bar item.
- `AI Status: Open Dashboard` (`aiStatus.openDashboard`) — Opens the interactive dashboard panel.
- `AI Status: Refresh Usage` (`aiStatus.refresh`) — Immediately rescans all enabled local AI tools.

## Configuration

| Setting | Default | Description |
| --- | --- | --- |
| `aiStatus.refreshIntervalSeconds` | `60` | Automatic background refresh interval in seconds (minimum `10`). |
| `aiStatus.statusBarMode` | `"compact"` | `"compact"` shows top quota chips; `"detailed"` adds total token count. |
| `aiStatus.enabledProviders` | All 8 providers | Subset of providers to inspect. |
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
```

To test interactively in VS Code, open this folder in VS Code and press `F5` (or run `code --extensionDevelopmentPath=.`) to launch an Extension Development Host window.
