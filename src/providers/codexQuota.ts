import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import type { QuotaWindow } from '../types.js';
import { cliEnvironment, findInstalledCli } from '../utils/executable.js';
import type { LiveQuotaResult } from '../utils/liveQuotas.js';

interface RateWindow {
  usedPercent?: number;
  windowDurationMins?: number;
  resetsAt?: number;
}

interface RateBucket {
  limitId?: string;
  limitName?: string;
  primary?: RateWindow | null;
  secondary?: RateWindow | null;
}

export function parseCodexAccountQuota(result: unknown, observedAt: Date): QuotaWindow[] {
  const account = result as { rateLimits?: RateBucket; rateLimitsByLimitId?: Record<string, RateBucket> } | null;
  const byId = account?.rateLimitsByLimitId;
  const buckets = byId && Object.keys(byId).length > 0
    ? Object.entries(byId)
    : account?.rateLimits ? [[account.rateLimits.limitId ?? 'codex', account.rateLimits] as const] : [];
  return buckets.flatMap(([bucketId, bucket]) =>
    ([['primary', 'session'], ['secondary', 'weekly']] as const).flatMap(([slot, fallbackId]) => {
      const window = bucket?.[slot];
      const used = window?.usedPercent;
      if (typeof used !== 'number' || !Number.isFinite(used) || used < 0 || used > 100) return [];
      const duration = window?.windowDurationMins ?? (fallbackId === 'session' ? 300 : 10080);
      const minutes = Number.isFinite(duration) && duration > 0 ? duration : undefined;
      const period = minutes === 300 ? '5h Session' : minutes === 10080 ? 'Weekly'
        : typeof minutes === 'number' && minutes > 0 ? `${minutes}m` : 'Quota';
      const reset = new Date(Number(window?.resetsAt) * 1000);
      const standardId = minutes === 300 ? 'session' : minutes === 10080 ? 'weekly' : String(minutes);
      return [{
        id: bucketId === 'codex' && minutes !== undefined ? standardId : `${bucketId}:${slot}`,
        label: bucketId === 'codex' ? period : `${bucket.limitName || bucketId} · ${period}`,
        usedPercent: used,
        windowMinutes: minutes ?? undefined,
        resetsAt: reset.getTime() > 0 ? reset.toISOString() : undefined,
        observedAt: observedAt.toISOString(),
        source: 'Codex App Server',
      }];
    })
  );
}

export async function requestCodexAccountQuota(child: ChildProcessByStdio<Writable, Readable, null>): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<unknown>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Codex quota request timed out')), 8_000);
      child.once('error', reject);
      child.once('exit', () => reject(new Error('Codex App Server exited')));
      child.stdin.on('error', reject);
      child.stdout.setEncoding('utf8');
      let buffer = '';
      let bytes = 0;
      const send = (message: object) => { child.stdin.write(JSON.stringify(message) + '\n'); };
      child.stdout.on('data', (chunk: string) => {
        bytes += Buffer.byteLength(chunk);
        if (bytes > 512 * 1024) {
          reject(new Error('Codex quota output limit exceeded'));
          return;
        }
        buffer += chunk;
        let newline: number;
        while ((newline = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, newline);
          buffer = buffer.slice(newline + 1);
          if (!line.trim()) continue;
          try {
            const message = JSON.parse(line);
            if (message?.id !== 1 && message?.id !== 2) continue;
            if (message.error) {
              reject(new Error('Codex account quota request failed'));
              return;
            }
            if (message.id === 1) {
              send({ method: 'initialized' });
              send({ id: 2, method: 'account/rateLimits/read' });
            } else {
              resolve(message.result);
              return;
            }
          } catch {
            reject(new Error('Invalid Codex App Server response'));
            return;
          }
        }
      });
      send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'ai_status', version: '0.1.0' } } });
    });
  } finally {
    clearTimeout(timer);
    child.stdin.destroy();
    child.stdout.destroy();
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
}

export async function readCodexAccountQuota(homeDir: string, platform: NodeJS.Platform): Promise<LiveQuotaResult> {
  const executable = await findInstalledCli('codex', homeDir, platform);
  if (!executable) return { quotas: [], warning: 'Install Codex CLI to refresh ChatGPT quota without starting a chat.' };
  try {
    const child = spawn(executable, ['-c', 'model_provider="openai"', 'app-server'], {
      cwd: homeDir, env: cliEnvironment(platform), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
    });
    const quotas = parseCodexAccountQuota(await requestCodexAccountQuota(child), new Date());
    return quotas.length ? { quotas } : { quotas, warning: 'Codex App Server did not return quota for this account.' };
  } catch {
    return { quotas: [], warning: 'Live Codex quota unavailable. Check Codex CLI version and ChatGPT sign-in.' };
  }
}
