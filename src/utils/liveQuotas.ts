import { setTimeout as delay } from 'node:timers/promises';
import type { ProviderId, QuotaWindow } from '../types.js';

export interface LiveQuotaResult {
  quotas: QuotaWindow[];
  warning?: string;
  retryable?: boolean;
}

export type ReadLiveQuotas = (
  provider: ProviderId, load: () => Promise<LiveQuotaResult>
) => Promise<LiveQuotaResult>;

export function readUserQuotaPreferences(
  inspect: (key: 'allowOnlineQuotaChecks' | 'autoRefreshLiveQuotas') => { globalValue?: unknown } | undefined
) {
  const allowOnlineQuotaChecks = inspect('allowOnlineQuotaChecks')?.globalValue === true;
  return {
    allowOnlineQuotaChecks,
    autoRefreshLiveQuotas: allowOnlineQuotaChecks && inspect('autoRefreshLiveQuotas')?.globalValue === true,
  };
}

const REFRESH_MS = 5 * 60 * 1000;

export class LiveQuotaCache {
  private readonly entries = new Map<ProviderId, { time: number; result: LiveQuotaResult }>();

  async read(
    provider: ProviderId,
    load: () => Promise<LiveQuotaResult>,
    mode: 'disabled' | 'manual' | 'automatic' | 'cached',
    now: Date
  ): Promise<LiveQuotaResult> {
    if (mode === 'disabled') {
      this.entries.delete(provider);
      return { quotas: [] };
    }
    const time = now.getTime();
    let entry = this.entries.get(provider);
    if (mode === 'manual' || (mode === 'automatic' && (!entry || time - entry.time >= REFRESH_MS))) {
      let result = await load();
      if (result.retryable && result.quotas.length === 0) {
        await delay(1_000);
        result = await load();
      }
      entry = { time, result };
      this.entries.set(provider, entry);
    }
    if (!entry) return { quotas: [] };
    const { result } = entry;
    const quotas = result.quotas.filter(({ resetsAt }) => !resetsAt || Date.parse(resetsAt) > time);
    const warning = result.warning ?? (quotas.length && time - entry.time >= REFRESH_MS
      ? 'Quota values are from the last successful check. Rescan Local Tools to update them.'
      : undefined);
    return { quotas, warning };
  }
}
