import { describe, expect, it } from 'vitest';
import type { ExtensionConfig, UsageSnapshot } from '../../src/types.js';
import { buildStatusBarItem, buildStatusBarItems } from '../../src/ui/statusBarModel.js';

const baseConfig: ExtensionConfig = {
  refreshIntervalSeconds: 60,
  statusBarMode: 'compact',
  enabledProviders: ['codex', 'claude', 'antigravity', 'copilot'],
  warningThresholdPercent: 75,
  criticalThresholdPercent: 90,
  showUndetectedProviders: false,
};

function makeSnapshot(overrides: Partial<UsageSnapshot> = {}): UsageSnapshot {
  return {
    collectedAt: '2026-12-23T10:30:00Z',
    tools: [
      {
        id: 'codex',
        name: 'Codex',
        detected: true,
        status: 'ok',
        plan: 'plus',
        summary: '5h Session 14% · 502.6M tokens',
        sessions: 181,
        tokens: { totalTokens: 502_566_488 },
        quotas: [
          {
            id: 'session',
            label: '5h Session',
            usedPercent: 14,
            resetsAt: '2026-12-23T14:30:00Z',
          },
          {
            id: 'weekly',
            label: 'Weekly',
            usedPercent: 6,
            resetsAt: '2026-12-28T10:30:00Z',
          },
        ],
        models: [{ model: 'gpt-5.6-luna', totalTokens: 351_595_829, sessions: 29 }],
        extraMetrics: [],
        lastActiveAt: '2026-12-23T10:20:00Z',
        dataSources: ['~/.codex/state_5.sqlite'],
      },
      {
        id: 'antigravity',
        name: 'Antigravity',
        detected: true,
        status: 'ok',
        summary: 'Gemini Weekly 34%',
        sessions: 29,
        quotas: [
          {
            id: 'gemini-weekly',
            label: 'Gemini Weekly',
            usedPercent: 34,
            resetsAt: '2026-12-25T10:30:00Z',
          },
        ],
        models: [],
        extraMetrics: [],
        dataSources: [],
      },
      {
        id: 'claude',
        name: 'Claude Code',
        detected: true,
        status: 'ok',
        summary: '610K tokens · 3 sessions',
        sessions: 3,
        messages: 51,
        tokens: { totalTokens: 609_953, inputTokens: 132, outputTokens: 2998, cachedInputTokens: 557_060 },
        quotas: [],
        models: [{ model: 'claude-sonnet-4-6', totalTokens: 377_875 }],
        extraMetrics: [],
        dataSources: ['~/.claude/stats-cache.json'],
      },
    ],
    ...overrides,
  };
}

describe('buildStatusBarItem / buildStatusBarItems', () => {
  it('combines all AI tools into a single Status Bar item that opens Dashboard on click and shows a short 1-row-per-AI hover summary', () => {
    const items = buildStatusBarItems(
      makeSnapshot(),
      baseConfig,
      new Date('2026-12-23T10:30:00Z')
    );

    expect(items).toHaveLength(1);
    const item = items[0];

    expect(item.id).toBe('summary');
    expect(item.text).toBe('$(dashboard) AI (3)');
    expect(item.text).not.toMatch(/[█░]/);
    expect(item.ariaLabel).toBe('AI Status: 3 local tools detected');
    expect(item.command).toBe('aiStatus.openDashboard');

    // Short concise summary: one compact row per AI tool with crisp SVG bar and key %/metric
    expect(item.tooltipMarkdown).toContain('<table>');
    expect(item.tooltipMarkdown).toContain('&nbsp;&nbsp;');
    expect(item.tooltipMarkdown).toContain('Codex');
    expect(item.tooltipMarkdown).toContain('14%');
    expect(item.tooltipMarkdown).toContain('502.6M tok');
    expect(item.tooltipMarkdown).toContain('in 4h');
    expect(item.tooltipMarkdown).toContain('Antigravity');
    expect(item.tooltipMarkdown).toContain('34%');
    expect(item.tooltipMarkdown).toContain('Claude Code');
    expect(item.tooltipMarkdown).toContain('610K tok');
    expect(item.tooltipMarkdown).toContain('<img src="data:image/svg+xml;base64,');
    expect(item.tooltipMarkdown).toContain('command:aiStatus.openDashboard');
    // Should stay concise (1 row per AI, not expanding secondary quota windows into a wall of text)
    const trMatches = item.tooltipMarkdown.match(/<tr>/g) ?? [];
    // 1 header row + 3 AI tool rows = 4 rows total
    expect(trMatches).toHaveLength(4);
    expect(item.tooltipMarkdown).not.toContain('Weekly');
  });

  it('keeps a single Status Bar item in detailed mode with concise peak quota inline', () => {
    const items = buildStatusBarItems(
      makeSnapshot(),
      { ...baseConfig, statusBarMode: 'detailed' },
      new Date('2026-12-23T10:30:00Z')
    );

    expect(items).toHaveLength(1);
    expect(items[0].id).toBe('summary');
    expect(items[0].command).toBe('aiStatus.openDashboard');
    expect(items[0].text).toBe('$(dashboard) AI (3) · Agy 34%');
    expect(items[0].tooltipMarkdown).toContain('Claude Code');
    expect(items[0].tooltipMarkdown).toContain('Codex');
  });

  it('escalates single-item severity, icon, and peak badge when quota exceeds thresholds', () => {
    const warnSnap = makeSnapshot();
    warnSnap.tools[0].quotas[0].usedPercent = 80;
    const warnItem = buildStatusBarItem(warnSnap, baseConfig, new Date('2026-12-23T10:30:00Z'));
    expect(warnItem.severity).toBe('warning');
    expect(warnItem.text).toBe('$(warning) AI (3) · 80%');
    expect(warnItem.tooltipMarkdown).toContain('#d29922');

    const critSnap = makeSnapshot();
    critSnap.tools[0].quotas[0].usedPercent = 94;
    const critItem = buildStatusBarItem(critSnap, baseConfig, new Date('2026-12-23T10:30:00Z'));
    expect(critItem.severity).toBe('critical');
    expect(critItem.text).toBe('$(error) AI (3) · 94%');
    expect(critItem.tooltipMarkdown).toContain('#f85149');
  });

  it('falls back cleanly to a single summary item that opens Dashboard when no tools are detected', () => {
    const items = buildStatusBarItems(
      { collectedAt: '2026-12-23T10:30:00Z', tools: [] },
      baseConfig,
      new Date('2026-12-23T10:30:00Z')
    );
    expect(items).toHaveLength(1);
    expect(items[0].text).toContain('No AI tools');
    expect(items[0].command).toBe('aiStatus.openDashboard');
    expect(items[0].ariaLabel).toContain('No supported local AI tools');
    expect(items[0].severity).toBe('normal');
  });

  it('surfaces snapshot warnings non-intrusively in the hover tooltip without escalating status bar severity', () => {
    const snap = makeSnapshot({
      warnings: ['SQLite metrics unavailable for Codex: sqlite3 CLI (>= 3.33) not found in PATH.'],
    });
    const item = buildStatusBarItem(snap, baseConfig, new Date('2026-12-23T10:30:00Z'));

    expect(item.severity).toBe('normal');
    expect(item.text).toBe('$(dashboard) AI (3)');
    expect(item.tooltipMarkdown).toContain('sqlite3 CLI (&gt;= 3.33)');
  });
});
