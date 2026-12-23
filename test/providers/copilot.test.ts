import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ProviderContext } from '../../src/types.js';
import { copilotProvider } from '../../src/providers/copilot.js';

describe('copilotProvider', () => {
  it('parses session.shutdown metrics, workspace count, and Orca quota readings', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'ai-status-copilot-'));
    try {
      const s1 = path.join(tmpHome, '.copilot', 'session-state', 'sess-1');
      const s2 = path.join(tmpHome, '.copilot', 'session-state', 'sess-2');
      await fs.mkdir(s1, { recursive: true });
      await fs.mkdir(s2, { recursive: true });

      await fs.writeFile(
        path.join(s1, 'workspace.yaml'),
        'id: sess-1\nupdated_at: 2026-12-23T02:38:43.671Z\n'
      );
      await fs.writeFile(
        path.join(s2, 'workspace.yaml'),
        'id: sess-2\nupdated_at: 2026-12-22T10:00:00.000Z\n'
      );
      await fs.writeFile(
        path.join(s1, 'events.jsonl'),
        [
          JSON.stringify({
            type: 'session.shutdown',
            timestamp: '2026-12-23T02:40:00.000Z',
            data: {
              totalPremiumRequests: 7,
              totalNanoAiu: 1_179_756_000,
              totalApiDurationMs: 55_940,
              tokenDetails: {
                input: { tokenCount: 14_423 },
                cache_read: { tokenCount: 95_488 },
                cache_write: { tokenCount: 0 },
                output: { tokenCount: 5_836 },
              },
              modelMetrics: {
                'mai-code-1.1-flash': {
                  requests: { count: 9, cost: 7 },
                  usage: { inputTokens: 109_911, outputTokens: 5_836, cacheReadTokens: 95_488 },
                },
              },
            },
          }),
        ].join('\n')
      );

      const ctx: ProviderContext = {
        homeDir: tmpHome,
        platform: 'darwin',
        now: new Date('2026-12-23T10:30:00Z'),
        querySqlite: async () => [],
        orcaReadings: {
          copilot: [
            {
              provider: 'copilot',
              account: 'default',
              metric: 'AIC',
              windowMinutes: 43200,
              recordedAt: '2026-12-23T10:00:00Z',
              usedPercent: 5,
              resetsAt: '2027-01-01T00:00:00Z',
            },
          ],
        },
      };

      const result = await copilotProvider.collect(ctx);

      expect(result.detected).toBe(true);
      expect(result.status).toBe('ok');
      expect(result.sessions).toBe(2);
      expect(result.tokens?.inputTokens).toBe(14_423);
      expect(result.tokens?.outputTokens).toBe(5_836);
      expect(result.tokens?.cachedInputTokens).toBe(95_488);
      expect(result.tokens?.totalTokens).toBe(115_747);
      expect(result.quotas[0]).toMatchObject({ label: 'Premium (AIC)', usedPercent: 5 });
      expect(result.models[0]).toMatchObject({
        model: 'mai-code-1.1-flash',
        requests: 9,
        totalTokens: 115_747,
      });
      expect(result.extraMetrics.some((m) => m.label === 'Premium Requests' && m.value === '7')).toBe(true);
    } finally {
      await fs.rm(tmpHome, { recursive: true, force: true });
    }
  });
});
