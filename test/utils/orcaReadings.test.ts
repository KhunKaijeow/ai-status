import { describe, expect, it } from 'vitest';
import {
  orcaReadingsToQuotaWindows,
  parseOrcaUsageReadings,
} from '../../src/utils/orcaReadings.js';

describe('orcaReadings parser', () => {
  it('extracts latest points per provider, account, and metric', () => {
    const raw = {
      version: 1,
      series: {
        'local|codex|default|session': {
          windowMinutes: 300,
          points: [
            [1797993026, 8, 1798009614],
            [1797995156, 14, 1798009612],
          ],
        },
        'local|codex|default|weekly': {
          windowMinutes: 10080,
          points: [[1797994420, 6, 1798441385]],
        },
        'local|copilot|default|AIC': {
          windowMinutes: 43200,
          points: [[1797995147, 5, 1798761600]],
        },
        'local|antigravity|default|3p-5h': {
          windowMinutes: 300,
          points: [[1797993029, 0, null]],
        },
      },
    };

    const parsed = parseOrcaUsageReadings(raw);

    expect(parsed.codex).toHaveLength(2);
    expect(parsed.codex[0]).toMatchObject({
      provider: 'codex',
      account: 'default',
      metric: 'session',
      windowMinutes: 300,
      usedPercent: 14,
    });
    expect(parsed.codex[0].resetsAt).toBe(new Date(1798009612 * 1000).toISOString());

    expect(parsed.copilot).toHaveLength(1);
    expect(parsed.copilot[0]).toMatchObject({
      metric: 'AIC',
      usedPercent: 5,
      windowMinutes: 43200,
    });

    expect(parsed.antigravity).toHaveLength(1);
    expect(parsed.antigravity[0].resetsAt).toBeUndefined();
  });

  it('deduplicates multi-account readings by picking the freshest account per metric or labeling multiple active accounts', () => {
    const raw = {
      version: 1,
      series: {
        'local|antigravity|default|gemini-weekly': {
          windowMinutes: 10080,
          points: [[1797993029, 6, 1798510651]],
        },
        'local|antigravity|acct-2|gemini-weekly': {
          windowMinutes: 10080,
          points: [[1797996093, 34, 1798107245]],
        },
      },
    };

    const parsed = parseOrcaUsageReadings(raw);
    const quotas = orcaReadingsToQuotaWindows(parsed.antigravity ?? []);

    expect(quotas).toHaveLength(1);
    expect(quotas[0].usedPercent).toBe(34);
    expect(quotas[0].label).toBe('Gemini Weekly');
    expect(quotas[0].source).toBe('orca-readings');
  });

  it('handles malformed or empty payloads safely', () => {
    expect(parseOrcaUsageReadings(null)).toEqual({});
    expect(parseOrcaUsageReadings({ series: 'bad' })).toEqual({});
    expect(parseOrcaUsageReadings({ series: { badkey: { points: [] } } })).toEqual({});
  });
});
