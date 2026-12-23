import { describe, expect, it } from 'vitest';
import type { ExtensionConfig, UsageSnapshot } from '../../src/types.js';
import { buildStatusBarItems } from '../../src/ui/statusBarModel.js';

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

describe('buildStatusBarItems', () => {
  it('builds a summary item plus separate per-tool items with focused hover tooltips', () => {
    const items = buildStatusBarItems(
      makeSnapshot(),
      baseConfig,
      new Date('2026-12-23T10:30:00Z')
    );

    const summary = items.find((i) => i.id === 'summary');
    const codex = items.find((i) => i.id === 'tool:codex');
    const agy = items.find((i) => i.id === 'tool:antigravity');

    expect(summary).toBeDefined();
    expect(summary?.text).toBe('$(dashboard) AI (3)');
    expect(summary?.tooltipMarkdown).toContain('| Tool | Usage | Details |');
    expect(summary?.tooltipMarkdown).toContain('Codex');
    expect(summary?.tooltipMarkdown).toContain('Claude Code');
    expect(summary?.tooltipMarkdown).toContain('command:aiStatus.openDashboard');

    expect(codex).toBeDefined();
    expect(codex?.text).toBe('$(pulse) Codex 14%');
    expect(codex?.text).not.toMatch(/[█░]/);
    expect(codex?.tooltipMarkdown).toContain('### **Codex**');
    expect(codex?.tooltipMarkdown).toContain('<img src="data:image/svg+xml;base64,');
    expect(codex?.tooltipMarkdown).toContain('width="96" height="8"');
    expect(codex?.tooltipMarkdown).toContain('502.6M');
    expect(codex?.tooltipMarkdown).toContain('in 4h');
    expect(codex?.tooltipMarkdown).not.toContain('Antigravity');

    expect(agy).toBeDefined();
    expect(agy?.text).toBe('$(pulse) Agy 34%');
    expect(agy?.tooltipMarkdown).toContain('### **Antigravity**');
    expect(agy?.tooltipMarkdown).not.toContain('Codex');
  });

  it('escalates per-tool and summary severity when quota exceeds thresholds', () => {
    const warnSnap = makeSnapshot();
    warnSnap.tools[0].quotas[0].usedPercent = 80;
    const warnItems = buildStatusBarItems(warnSnap, baseConfig, new Date('2026-12-23T10:30:00Z'));
    expect(warnItems.find((i) => i.id === 'tool:codex')?.severity).toBe('warning');
    expect(warnItems.find((i) => i.id === 'tool:antigravity')?.severity).toBe('normal');
    expect(warnItems.find((i) => i.id === 'summary')?.severity).toBe('warning');

    const critSnap = makeSnapshot();
    critSnap.tools[0].quotas[0].usedPercent = 94;
    const critItems = buildStatusBarItems(critSnap, baseConfig, new Date('2026-12-23T10:30:00Z'));
    expect(critItems.find((i) => i.id === 'tool:codex')?.severity).toBe('critical');
    expect(critItems.find((i) => i.id === 'tool:codex')?.tooltipMarkdown).toContain('🔴');
  });

  it('falls back cleanly to a single summary item when no tools are detected', () => {
    const items = buildStatusBarItems(
      { collectedAt: '2026-12-23T10:30:00Z', tools: [] },
      baseConfig,
      new Date('2026-12-23T10:30:00Z')
    );
    expect(items).toHaveLength(1);
    expect(items[0].text).toContain('No AI tools');
    expect(items[0].severity).toBe('normal');
  });
});
