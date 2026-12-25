import { spawn, type ChildProcessByStdio } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { createMessageConnection, ErrorCodes, ResponseError, StreamMessageReader, StreamMessageWriter } from 'vscode-jsonrpc/node';
import type { QuotaWindow } from '../types.js';
import { cliEnvironment, findInstalledCli } from '../utils/executable.js';
import type { LiveQuotaResult } from '../utils/liveQuotas.js';

const QUOTA_LABELS: Record<string, string> = {
  premium_interactions: 'Premium (AIC)',
  chat: 'Chat',
  completions: 'Completions',
};

export function parseCopilotQuota(raw: unknown): QuotaWindow[] {
  const snapshots = (raw as { quotaSnapshots?: unknown } | null)?.quotaSnapshots;
  if (!snapshots || typeof snapshots !== 'object' || Array.isArray(snapshots)) return [];
  const quotas: QuotaWindow[] = [];
  for (const [id, value] of Object.entries(snapshots)) {
    const remaining = value?.remainingPercentage;
    if (value?.entitlementRequests === -1 || typeof remaining !== 'number' ||
        !Number.isFinite(remaining) || remaining < 0 || remaining > 100) continue;
    const reset = typeof value.resetDate === 'string' ? Date.parse(value.resetDate) : NaN;
    quotas.push({
      id, label: Object.hasOwn(QUOTA_LABELS, id) ? QUOTA_LABELS[id] : id.replace(/[_-]/g, ' '),
      usedPercent: 100 - remaining, windowMinutes: 43200,
      resetsAt: Number.isFinite(reset) ? new Date(reset).toISOString() : undefined,
      source: 'Copilot CLI account.getQuota',
    });
  }
  return quotas;
}

type QuotaProcess = ChildProcessByStdio<Writable, Readable, null>;

export async function requestCopilotQuota(child: QuotaProcess, timeoutMs = 8_000): Promise<unknown> {
  const rpc = createMessageConnection(new StreamMessageReader(child.stdout), new StreamMessageWriter(child.stdin));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let receivedBytes = 0;
  const closed = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Copilot quota request timed out')), timeoutMs);
    child.once('error', reject);
    child.once('exit', () => reject(new Error('Copilot CLI exited')));
    child.stdout.on('data', (chunk: Buffer) => {
      receivedBytes += chunk.length;
      if (receivedBytes > 512 * 1024) reject(new Error('Copilot quota output limit exceeded'));
    });
  });

  const query = async () => {
    rpc.listen();
    try {
      await rpc.sendRequest('connect', {});
    } catch (error) {
      if (!(error instanceof ResponseError) ||
          (error.code !== ErrorCodes.MethodNotFound && error.message !== 'Unhandled method connect')) throw error;
      await rpc.sendRequest('ping', {});
    }
    return rpc.sendRequest('account.getQuota', {});
  };

  try {
    return await Promise.race([closed, query()]);
  } finally {
    clearTimeout(timer);
    rpc.dispose();
    child.stdin.destroy();
    child.stdout.destroy();
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
  }
}

export async function readCopilotQuota(
  homeDir: string, platform: NodeJS.Platform, canRun = () => true,
): Promise<LiveQuotaResult & { signedIn?: boolean }> {
  const executable = await findInstalledCli('copilot', homeDir, platform);
  if (!executable) {
    return { quotas: [], warning: 'Copilot quota requires the standalone GitHub Copilot CLI. Install it, sign in, then rescan.' };
  }
  if (!canRun()) return { quotas: [] };
  try {
    // Only use the account RPC against the signed-in CLI, without opening a model session.
    const child = spawn(executable, ['--headless', '--no-auto-update', '--stdio'], {
      cwd: homeDir, env: cliEnvironment(platform), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
    });
    const quotas = parseCopilotQuota(await requestCopilotQuota(child));
    return quotas.length ? { quotas } : { quotas, warning: 'GitHub Copilot CLI returned no percentage quotas for this account.' };
  } catch (error) {
    if (error instanceof ResponseError && /authenticat|sign(?:ed)?[ -]?in|log(?:ged)?[ -]?in/i.test(error.message)) {
      return { quotas: [], signedIn: false, warning: 'Sign in with the standalone Copilot CLI, then rescan to read your account quota.' };
    }
    return { quotas: [], warning: 'Copilot quota unavailable. Check your CLI version and sign-in.' };
  }
}
