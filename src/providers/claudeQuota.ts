import * as path from 'node:path';
import type { QuotaWindow } from '../types.js';
import { readJsonFile } from '../utils/fs.js';

interface StatusLineSnapshot {
  observedAt?: number;
  rate_limits?: Record<string, { used_percentage?: number; resets_at?: number }>;
}

const WINDOWS = [
  { key: 'five_hour', label: '5h Session', minutes: 300 },
  { key: 'seven_day', label: 'Weekly', minutes: 10080 },
] as const;

export async function readClaudeQuota(homeDir: string, now: Date): Promise<QuotaWindow[]> {
  const snapshot = await readJsonFile<StatusLineSnapshot>(path.join(homeDir, '.ai-status', 'claude-quota.json'), {
    maxBytes: 8 * 1024,
  });
  const observedAt = snapshot?.observedAt;
  if (typeof observedAt !== 'number' || !Number.isFinite(observedAt) || observedAt > now.getTime()) return [];
  const quotas: QuotaWindow[] = [];
  for (const { key, label, minutes } of WINDOWS) {
    const value = snapshot?.rate_limits?.[key];
    const usedPercent = value?.used_percentage;
    const reset = new Date(Number(value?.resets_at) * 1000);
    if (typeof usedPercent !== 'number' || !Number.isFinite(usedPercent) || usedPercent < 0 || usedPercent > 100 ||
        !(reset > now) || now.getTime() - observedAt >= minutes * 60_000) continue;
    quotas.push({
      id: key, label, windowMinutes: minutes, usedPercent,
      resetsAt: reset.toISOString(), source: 'Claude Code status line',
    });
  }
  return quotas;
}
