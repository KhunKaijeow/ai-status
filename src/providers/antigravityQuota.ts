import { execFile } from 'node:child_process';
import * as path from 'node:path';
import { promisify } from 'node:util';
import type { QuotaWindow } from '../types.js';
import { findExecutable } from '../utils/executable.js';
import type { LiveQuotaResult } from '../utils/liveQuotas.js';

const run = promisify(execFile);

export function parseAntigravityQuota(raw: unknown): QuotaWindow[] {
  const envelope = raw as { status?: string; command?: { data?: { groups?: unknown } }; groups?: unknown } | null;
  if (!envelope || (envelope.status && envelope.status !== 'SUCCESS')) return [];
  const groups = envelope.command?.data?.groups ?? envelope.groups;
  if (!Array.isArray(groups)) return [];
  const quotas: QuotaWindow[] = [];
  for (const group of groups) {
    if (!Array.isArray(group?.buckets)) continue;
    const name = typeof group.name === 'string' ? group.name : 'Antigravity';
    for (const bucket of group.buckets) {
      const fraction = bucket?.remaining_fraction;
      if (typeof bucket?.id !== 'string' || typeof fraction !== 'number' ||
          !Number.isFinite(fraction) || fraction < 0 || fraction > 1) continue;
      const minutes = bucket.window === '5h' ? 300 : bucket.window === 'weekly' ? 10080 : undefined;
      const label = minutes === 300 ? '5h' : minutes === 10080 ? 'Weekly'
        : typeof bucket.name === 'string' ? bucket.name : 'Quota';
      const reset = typeof bucket.reset_time === 'string' ? Date.parse(bucket.reset_time) : NaN;
      quotas.push({
        id: bucket.id, label: `${name} ${label}`, usedPercent: (1 - fraction) * 100,
        windowMinutes: minutes, resetsAt: reset > 0 ? new Date(reset).toISOString() : undefined,
        source: 'agy usage',
      });
    }
  }
  return quotas;
}

export async function readAntigravityQuota(homeDir: string, platform: NodeJS.Platform): Promise<LiveQuotaResult> {
  const executable = await findExecutable('agy', platform, [path.join(homeDir, '.gemini', 'bin')]);
  if (!executable) return { quotas: [], warning: 'Install Antigravity CLI to check account quotas.' };
  try {
    const { stdout } = await run(executable, ['usage', '--json'], {
      cwd: homeDir, timeout: 8_000, maxBuffer: 512 * 1024, windowsHide: true,
    });
    const quotas = parseAntigravityQuota(JSON.parse(stdout));
    return quotas.length ? { quotas } : { quotas, warning: 'Antigravity CLI returned no percentage quotas for this account.' };
  } catch {
    return { quotas: [], warning: 'Antigravity quota unavailable. Check your CLI version and sign-in.' };
  }
}
