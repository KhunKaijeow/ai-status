import * as path from 'node:path';
import type {
  ExtraMetric,
  ModelUsage,
  ProviderContext,
  QuotaWindow,
  TokenUsage,
  ToolUsage,
  UsageProvider,
} from '../types.js';
import {
  findFilesRecursive,
  pathExists,
  pickLatestIso,
  readJsonLines,
  resolveJsonlScanLimits,
  selectRecentFiles,
} from '../utils/fs.js';
import { formatNumber, formatPercent, formatTokens } from '../utils/format.js';
import { readCodexAccountQuota } from './codexQuota.js';

interface ThreadSummaryRow extends Record<string, unknown> {
  thread_count: number;
  total_tokens: number;
  max_updated_at: number | null;
}

interface ModelSummaryRow extends Record<string, unknown> {
  model: string | null;
  session_count: number;
  total_tokens: number;
}

interface RawRateWindow {
  used_percent?: number;
  window_minutes?: number;
  resets_at?: number;
}

interface RawTokenUsage {
  input_tokens?: number;
  cached_input_tokens?: number;
  output_tokens?: number;
  reasoning_output_tokens?: number;
  total_tokens?: number;
}

interface RolloutScanResult {
  quotas: QuotaWindow[];
  plan?: string;
  latestTimestamp?: string;
  recentSessionTokens?: TokenUsage;
  rolloutCount: number;
}

function unixToIso(ts: number | null | undefined): string | undefined {
  if (!ts || !Number.isFinite(ts) || ts <= 0) {
    return undefined;
  }
  const ms = ts > 1e12 ? ts : ts * 1000;
  const date = new Date(ms);
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

async function scanRecentRollouts(
  sessionsDir: string,
  { scanLimits, historyCache }: ProviderContext
): Promise<RolloutScanResult> {
  const files = await findFilesRecursive(sessionsDir, (p) => p.endsWith('.jsonl'), 5);
  if (files.length === 0) {
    return { quotas: [], rolloutCount: 0 };
  }

  const limits = resolveJsonlScanLimits({ maxFiles: 12, ...scanLimits });
  const selected = await selectRecentFiles(files, limits);
  const quotas = new Map<string, QuotaWindow>();
  let plan: string | undefined;
  let latestTimestamp = selected.latestMtimeMs === undefined
    ? undefined
    : new Date(selected.latestMtimeMs).toISOString();
  let recentSessionTokens: TokenUsage | undefined;

  for (const file of selected.files) {
    const load = async () => {
      const lines = await readJsonLines<Record<string, unknown>>(file.filePath, { maxBytes: file.stat.size });
      return lines.filter((entry) =>
        entry?.type === 'event_msg' &&
        (entry.payload as Record<string, unknown> | undefined)?.type === 'token_count'
      );
    };
    const lines = await (historyCache?.read(file, load) ?? load());
    for (let i = lines.length - 1; i >= 0; i--) {
      const entry = lines[i];
      if (entry.type !== 'event_msg') {
        continue;
      }
      const payload = entry.payload as Record<string, unknown> | undefined;
      if (!payload || payload.type !== 'token_count') {
        continue;
      }

      if (typeof entry.timestamp === 'string') {
        latestTimestamp = pickLatestIso([latestTimestamp, entry.timestamp]);
      }

      if (!recentSessionTokens) {
        const info = payload.info as { total_token_usage?: RawTokenUsage } | undefined;
        const usage = info?.total_token_usage;
        if (usage && typeof usage.total_tokens === 'number') {
          recentSessionTokens = {
            totalTokens: usage.total_tokens,
            inputTokens: usage.input_tokens,
            outputTokens: usage.output_tokens,
            cachedInputTokens: usage.cached_input_tokens,
            reasoningTokens: usage.reasoning_output_tokens,
          };
        }
      }

      const limits = payload.rate_limits as { plan_type?: string; primary?: RawRateWindow; secondary?: RawRateWindow } | undefined;
      if (!limits) continue;
      const observedAt = typeof entry.timestamp === 'string' && Number.isFinite(Date.parse(entry.timestamp))
        ? entry.timestamp : new Date(file.stat.mtimeMs).toISOString();
      plan ??= limits.plan_type;
      for (const [window, fallback] of [[limits.primary, 300], [limits.secondary, 10080]] as const) {
        const usedPercent = window?.used_percent;
        if (typeof usedPercent !== 'number' || !Number.isFinite(usedPercent) || usedPercent < 0 || usedPercent > 100) continue;
        const windowMinutes = window?.window_minutes ?? fallback;
        const id = windowMinutes === 300 ? 'session' : windowMinutes === 10080 ? 'weekly' : String(windowMinutes);
        const label = windowMinutes === 300 ? '5h Session' : windowMinutes === 10080 ? 'Weekly' : windowMinutes + 'm';
        const previous = quotas.get(id)?.observedAt;
        if (previous && Date.parse(previous) >= Date.parse(observedAt)) continue;
        quotas.set(id, { id, label, windowMinutes, usedPercent, resetsAt: unixToIso(window?.resets_at), observedAt, source: 'codex-rollout' });
      }
    }
  }

  return { quotas: [...quotas.values()], plan, latestTimestamp, recentSessionTokens, rolloutCount: files.length };
}

export const codexProvider: UsageProvider = {
  id: 'codex',
  name: 'Codex',

  async collect(ctx: ProviderContext): Promise<ToolUsage> {
    const codexDir = path.join(ctx.homeDir, '.codex');
    const stateDbPath = path.join(codexDir, 'state_5.sqlite');
    const sessionsDir = path.join(codexDir, 'sessions');

    const [dirExists, dbExists, rolloutScan, live] = await Promise.all([
      pathExists(codexDir),
      pathExists(stateDbPath),
      scanRecentRollouts(sessionsDir, ctx),
      ctx.readLiveQuotas?.('codex', () => readCodexAccountQuota(ctx.homeDir, ctx.platform)),
    ]);

    const detected = dirExists || dbExists || rolloutScan.rolloutCount > 0 || Boolean(live?.quotas.length);

    if (!detected) {
      return {
        id: 'codex',
        name: 'Codex',
        detected: false,
        status: 'unavailable',
        summary: 'Not detected',
        quotas: [],
        models: [],
        extraMetrics: [],
        dataSources: [],
      };
    }

    const dataSources: string[] = [];
    let sessions: number | undefined;
    let totalTokens: number | undefined;
    let dbLatestIso: string | undefined;
    const models: ModelUsage[] = [];

    if (dbExists) {
      dataSources.push('~/.codex/state_5.sqlite');
      const [summaryRows, modelRows] = await Promise.all([
        ctx.querySqlite<ThreadSummaryRow>(
          stateDbPath,
          'SELECT count(*) AS thread_count, COALESCE(sum(tokens_used), 0) AS total_tokens, max(updated_at) AS max_updated_at FROM threads;'
        ),
        ctx.querySqlite<ModelSummaryRow>(
          stateDbPath,
          'SELECT model, count(*) AS session_count, COALESCE(sum(tokens_used), 0) AS total_tokens FROM threads WHERE model IS NOT NULL AND model != \'\' GROUP BY model ORDER BY total_tokens DESC LIMIT 8;'
        ),
      ]);

      if (summaryRows[0]) {
        sessions = Number(summaryRows[0].thread_count ?? 0);
        totalTokens = Number(summaryRows[0].total_tokens ?? 0);
        dbLatestIso = unixToIso(summaryRows[0].max_updated_at);
      }
      for (const row of modelRows) {
        if (row.model) {
          models.push({
            model: row.model,
            sessions: Number(row.session_count ?? 0),
            totalTokens: Number(row.total_tokens ?? 0),
          });
        }
      }
    }

    if (rolloutScan.rolloutCount > 0) {
      dataSources.push('~/.codex/sessions/*.jsonl');
    }

    const byId = new Map(rolloutScan.quotas.map((quota) => [quota.id, quota]));
    for (const quota of live?.quotas ?? []) {
      const local = byId.get(quota.id);
      if (!local?.observedAt || !quota.observedAt || Date.parse(quota.observedAt) >= Date.parse(local.observedAt)) {
        byId.set(quota.id, quota);
      }
    }
    const quotas: QuotaWindow[] = [];
    const pendingQuotas: NonNullable<ToolUsage['pendingQuotas']> = [];
    for (const quota of byId.values()) {
      if (quota.resetsAt && Date.parse(quota.resetsAt) <= ctx.now.getTime()) {
        pendingQuotas.push({ id: quota.id, label: quota.label, resetsAt: quota.resetsAt, observedAt: quota.observedAt });
      } else {
        quotas.push(quota);
      }
    }
    if (quotas.some((quota) => quota.source === 'Codex App Server')) dataSources.push('Codex App Server');

    const tokens: TokenUsage | undefined =
      totalTokens !== undefined
        ? { totalTokens }
        : rolloutScan.recentSessionTokens;

    const extraMetrics: ExtraMetric[] = [];
    if (rolloutScan.plan) {
      extraMetrics.push({ label: 'Plan', value: rolloutScan.plan });
    }
    if (rolloutScan.recentSessionTokens) {
      extraMetrics.push({
        label: 'Latest Session',
        value: `${formatTokens(rolloutScan.recentSessionTokens.totalTokens)} tok`,
      });
    }
    if (rolloutScan.rolloutCount > 0) {
      extraMetrics.push({ label: 'Rollout Logs', value: formatNumber(rolloutScan.rolloutCount) });
    }

    const primaryQuota = quotas[0];
    const summaryParts: string[] = [];
    if (primaryQuota) {
      summaryParts.push(`${primaryQuota.label} ${formatPercent(primaryQuota.usedPercent)}`);
    }
    if (tokens && tokens.totalTokens > 0) {
      summaryParts.push(`${formatTokens(tokens.totalTokens)} tokens`);
    }
    if (sessions !== undefined && sessions > 0) {
      summaryParts.push(`${formatNumber(sessions)} threads`);
    }

    const lastActiveAt = pickLatestIso([
      dbLatestIso,
      rolloutScan.latestTimestamp,
    ]);

    return {
      id: 'codex',
      name: 'Codex',
      detected: true,
      status: summaryParts.length > 0 ? 'ok' : 'idle',
      summary: summaryParts.join(' · ') || 'Installed (no usage yet)',
      plan: rolloutScan.plan,
      sessions: sessions ?? (rolloutScan.rolloutCount || undefined),
      tokens,
      quotas,
      ...(pendingQuotas.length ? { pendingQuotas } : {}),
      ...(live?.warning ? { warning: live.warning } : {}),
      models,
      extraMetrics,
      lastActiveAt,
      dataSources,
    };
  },
};
