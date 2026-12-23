import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ProviderContext } from '../../src/types.js';
import { claudeProvider } from '../../src/providers/claude.js';

function makeContext(homeDir: string): ProviderContext {
  return {
    homeDir,
    platform: 'darwin',
    now: new Date('2026-12-23T10:30:00Z'),
    querySqlite: async () => [],
    orcaReadings: {},
  };
}

describe('claudeProvider', () => {
  it('parses stats-cache.json and adds newer non-synthetic project JSONL usage', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-claude-'));
    try {
      const claudeDir = path.join(tmpHome, '.claude');
      const projDir = path.join(claudeDir, 'projects', '-Users-test-app');
      await fs.mkdir(projDir, { recursive: true });

      await fs.writeFile(
        path.join(claudeDir, 'stats-cache.json'),
        JSON.stringify({
          version: 2,
          lastComputedDate: '2026-05-03',
          totalSessions: 3,
          totalMessages: 51,
          dailyActivity: [
            { date: '2026-02-20', messageCount: 17, sessionCount: 1, toolCallCount: 3 },
            { date: '2026-03-04', messageCount: 34, sessionCount: 2, toolCallCount: 9 },
          ],
          modelUsage: {
            'claude-sonnet-4-6': {
              inputTokens: 100,
              outputTokens: 2000,
              cacheReadInputTokens: 300000,
              cacheCreationInputTokens: 40000,
              costUSD: 1.25,
            },
          },
        })
      );

      // Newer session after lastComputedDate
      const jsonl = [
        JSON.stringify({
          timestamp: '2026-06-02T09:23:45.934Z',
          message: { model: '<synthetic>', usage: { input_tokens: 999, output_tokens: 999 } },
        }),
        JSON.stringify({
          timestamp: '2026-06-02T09:25:00.000Z',
          message: {
            model: 'claude-sonnet-4-6',
            usage: {
              input_tokens: 500,
              output_tokens: 1000,
              cache_read_input_tokens: 2000,
              cache_creation_input_tokens: 500,
            },
          },
        }),
      ].join('\n');
      await fs.writeFile(path.join(projDir, 'session-1.jsonl'), jsonl);

      const result = await claudeProvider.collect(makeContext(tmpHome));

      expect(result.detected).toBe(true);
      expect(result.status).toBe('ok');
      expect(result.sessions).toBe(4);
      expect(result.messages).toBe(52);
      expect(result.tokens?.inputTokens).toBe(600);
      expect(result.tokens?.outputTokens).toBe(3000);
      expect(result.tokens?.cachedInputTokens).toBe(302000);
      expect(result.tokens?.cacheCreationTokens).toBe(40500);
      expect(result.tokens?.totalTokens).toBe(346100);
      expect(result.models[0].model).toBe('claude-sonnet-4-6');
      expect(result.extraMetrics.some((m) => m.label === 'Tool Calls' && m.value === '12')).toBe(true);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });
});
