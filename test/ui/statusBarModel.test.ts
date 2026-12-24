import { describe, expect, it } from 'vitest';
import type { ExtensionConfig, UsageSnapshot } from '../../src/types.js';
import { buildStatusBarItem, buildStatusBarItems } from '../../src/ui/statusBarModel.js';

const baseConfig: ExtensionConfig = {
  refreshIntervalSeconds: 60,
  statusBarMode: 'compact',
  quotaView: 'used',
  showFiveHourUsage: false,
  showWeeklyUsage: false,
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
  it('opens the Dashboard on click and groups all reported quota windows in the hover', () => {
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

    expect(item.tooltipMarkdown).toContain('<table>');
    expect(item.tooltipMarkdown).toContain('&nbsp;&nbsp;');
    expect(item.tooltipMarkdown).toContain('**ChatGPT (Codex)**');
    expect(item.tooltipMarkdown).toContain('14%');
    expect(item.tooltipMarkdown).toContain('502.6M tok');
    expect(item.tooltipMarkdown).toContain('in 4h');
    expect(item.tooltipMarkdown).toContain('Antigravity');
    expect(item.tooltipMarkdown).toContain('34%');
    expect(item.tooltipMarkdown).toContain('Claude Code');
    expect(item.tooltipMarkdown).toContain('610K tok');
    expect(item.tooltipMarkdown).toContain('<img src="data:image/svg+xml;base64,');
    expect(item.tooltipMarkdown).toContain('command:aiStatus.openDashboard');
    const sections = item.tooltipMarkdown.split('\n\n---\n\n');
    const codex = sections.find((section) => section.includes('**ChatGPT (Codex)**'));
    expect(codex).toContain('5h Session');
    expect(codex).toContain('Weekly');
    expect(codex).toContain('6%');
    const antigravity = sections.find((section) => section.includes('**Antigravity**'));
    expect(antigravity).toContain('Gemini Weekly');
    expect(antigravity).toContain('34%');
  });

  it('keeps a single Status Bar item in detailed mode with concise peak quota inline', () => {
    const snapshot = makeSnapshot();
    snapshot.tools[1].quotas[0].windowMinutes = 43200;
    const items = buildStatusBarItems(
      snapshot,
      { ...baseConfig, statusBarMode: 'detailed' },
      new Date('2026-12-23T10:30:00Z')
    );

    expect(items).toHaveLength(1);
    expect(items[0].id).toBe('summary');
    expect(items[0].command).toBe('aiStatus.openDashboard');
    expect(items[0].text).toBe('$(dashboard) AI (3) │ Antigravity ▰▰▱▱▱');
    expect(items[0].tooltipMarkdown).toContain('Claude Code');
    expect(items[0].tooltipMarkdown).toContain('Codex');
  });

  it('still escalates the severity and icon when an inline quota is disabled', () => {
    const warnSnap = makeSnapshot();
    warnSnap.tools[0].quotas[0].usedPercent = 80;
    const warnItem = buildStatusBarItem(warnSnap, baseConfig, new Date('2026-12-23T10:30:00Z'));
    expect(warnItem.severity).toBe('warning');
    expect(warnItem.text).toBe('$(warning) AI (3)');
    expect(warnItem.tooltipMarkdown).toContain('#d29922');

    const critSnap = makeSnapshot();
    critSnap.tools[0].quotas[0].usedPercent = 94;
    const critItem = buildStatusBarItem(critSnap, baseConfig, new Date('2026-12-23T10:30:00Z'));
    expect(critItem.severity).toBe('critical');
    expect(critItem.text).toBe('$(error) AI (3)');
    expect(critItem.tooltipMarkdown).toContain('#f85149');
  });

  it('shows the highest matching usage per tool and supports independent window toggles', () => {
    const snapshot = makeSnapshot();
    snapshot.tools[0].quotas[0].windowMinutes = 300;
    snapshot.tools[0].quotas.push(
      { id: 'second-session', label: 'Second session', windowMinutes: 300, usedPercent: 21 },
      { id: 'daily', label: 'Daily', windowMinutes: 1440, usedPercent: 60 }
    );
    snapshot.tools[1].quotas.push(
      { id: 'gemini-5h', label: 'Gemini 5h', windowMinutes: 300, usedPercent: 0 }
    );

    const both = buildStatusBarItem(snapshot, {
      ...baseConfig, showFiveHourUsage: true, showWeeklyUsage: true,
    });
    expect(both.text).toBe('$(dashboard) AI (3) │ ChatGPT (Codex) 5h ▰▱▱▱▱ / Weekly ▰▱▱▱▱ │ Antigravity 5h ▱▱▱▱▱ / Weekly ▰▰▱▱▱');
    expect(both.ariaLabel).toContain('Antigravity: 5-hour quota 0% used, weekly quota 34% used');
    expect(both.tooltipMarkdown).toContain('Second session');
    expect(both.tooltipMarkdown).toContain('21%');

    const fiveHour = buildStatusBarItem(snapshot, { ...baseConfig, showFiveHourUsage: true });
    expect(fiveHour.text).toBe('$(dashboard) AI (3) │ ChatGPT (Codex) 5h ▰▱▱▱▱ │ Antigravity 5h ▱▱▱▱▱');

    const weekly = buildStatusBarItem(snapshot, { ...baseConfig, showWeeklyUsage: true });
    expect(weekly.text).toBe('$(dashboard) AI (3) │ ChatGPT (Codex) Weekly ▰▱▱▱▱ │ Antigravity Weekly ▰▰▱▱▱');
    expect(weekly.tooltipMarkdown).toContain('60%');
  });

  it('gives Copilot a separate group when its reported quota is monthly', () => {
    const snapshot = makeSnapshot();
    snapshot.tools.push({
      id: 'copilot', name: 'GitHub Copilot', detected: true, status: 'ok',
      summary: 'Premium requests', models: [], extraMetrics: [], dataSources: [],
      quotas: [
        { id: 'AIC', label: 'Premium (AIC)', windowMinutes: 43200, usedPercent: 22 },
        { id: 'Chat', label: 'Chat', windowMinutes: 43200, usedPercent: 12 },
      ],
    });
    const item = buildStatusBarItem(snapshot, { ...baseConfig, showWeeklyUsage: true });
    expect(item.text).toBe('$(dashboard) AI (4) │ ChatGPT (Codex) Weekly ▰▱▱▱▱ │ Antigravity Weekly ▰▰▱▱▱ │ Copilot Monthly ▰▱▱▱▱');
    const copilot = item.tooltipMarkdown.split('\n\n---\n\n').find((section) => section.includes('**GitHub Copilot**'));
    expect(copilot).toContain('Premium (AIC)');
    expect(copilot).toContain('Monthly');
    expect(copilot).toContain('22%');
    expect(copilot).toContain('Chat');
    expect(copilot).toContain('12%');
    expect(buildStatusBarItem(snapshot, baseConfig).text).toBe('$(dashboard) AI (4)');
  });

  it('shows remaining quota while alerts still follow used quota', () => {
    const snapshot = makeSnapshot();
    snapshot.tools[0].quotas[0].usedPercent = 92;
    const model = buildStatusBarItem(snapshot, {
      ...baseConfig, quotaView: 'remaining', showFiveHourUsage: true, showWeeklyUsage: true,
    });
    expect(model.severity).toBe('critical');
    expect(model.text).toContain('AI (3) Left │ ChatGPT (Codex) 5h ▰▱▱▱▱ / Weekly ▰▰▰▰▱');
    expect(model.ariaLabel).toContain('5-hour quota 8% remaining, weekly quota 94% remaining');
    expect(model.tooltipMarkdown).toContain('Remaining');
    expect(model.tooltipMarkdown).toContain('8%');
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
