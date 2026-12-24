import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type {
  ExtraMetric,
  ModelUsage,
  ProviderContext,
  TokenUsage,
  ToolUsage,
  UsageProvider,
} from '../types.js';
import {
  listDirEntries,
  pathExists,
  pickLatestIso,
  readJsonLines,
  resolveJsonlScanLimits,
  safeStat,
  selectRecentFiles,
  describeHistoryCoverage,
} from '../utils/fs.js';
import { formatDurationMs, formatNumber, formatPercent, formatTokens } from '../utils/format.js';
import { orcaReadingsToQuotaWindows } from '../utils/orcaReadings.js';

interface RawCopilotEvent {
  type?: string;
  timestamp?: string;
  data?: Record<string, unknown>;
}

interface ContextUsageRow extends Record<string, unknown> {
  row_count: number;
  max_ts: number | null;
}

async function extractWorkspaceUpdatedAt(workspaceYamlPath: string): Promise<string | undefined> {
  try {
    const raw = await fs.readFile(workspaceYamlPath, 'utf8');
    const match = raw.match(/^updated_at:\s*(.+)$/m) ?? raw.match(/^created_at:\s*(.+)$/m);
    return match ? match[1].trim() : undefined;
  } catch {
    return undefined;
  }
}

export const copilotProvider: UsageProvider = {
  id: 'copilot',
  name: 'GitHub Copilot',
  needsOrcaReadings: true,

  async collect(ctx: ProviderContext): Promise<ToolUsage> {
    const copilotDir = path.join(ctx.homeDir, '.copilot');
    const sessionStateDir = path.join(copilotDir, 'session-state');
    const dataDbPath = path.join(copilotDir, 'data.db');

    const [dirExists, dbExists, sessionEntries] = await Promise.all([
      pathExists(copilotDir),
      pathExists(dataDbPath),
      listDirEntries(sessionStateDir),
    ]);

    const readings = ctx.orcaReadings.copilot ?? [];
    const quotas = orcaReadingsToQuotaWindows(readings);

    const sessionDirs = sessionEntries.filter((name) => !name.startsWith('.'));
    const detected = dirExists || dbExists || sessionDirs.length > 0 || quotas.length > 0;

    if (!detected) {
      return {
        id: 'copilot',
        name: 'GitHub Copilot',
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
    if (sessionDirs.length > 0) {
      dataSources.push('~/.copilot/session-state');
    }
    if (quotas.length > 0) {
      dataSources.push('orca-usage-readings.json');
    }

    let inputTokens = 0;
    let outputTokens = 0;
    let cachedInputTokens = 0;
    let cacheCreationTokens = 0;
    let totalPremiumRequests = 0;
    let totalApiDurationMs = 0;
    let totalMessages = 0;
    let lastActiveAt: string | undefined;

    const modelTotals = new Map<
      string,
      { input: number; output: number; cached: number; requests: number }
    >();

    const limits = resolveJsonlScanLimits(ctx.scanLimits);
    const validSessionDirs: Array<{ dirPath: string; mtimeMs: number }> = [];
    const candidateEventFiles: string[] = [];

    for (let i = 0; i < sessionDirs.length; i += 32) {
      const batch = sessionDirs.slice(i, i + 32);
      const checked = await Promise.all(
        batch.map(async (dirName) => {
          const dirPath = path.join(sessionStateDir, dirName);
          const st = await safeStat(dirPath);
          return st && st.isDirectory ? { dirPath, mtimeMs: st.mtimeMs } : null;
        })
      );
      for (const item of checked) {
        if (item) {
          validSessionDirs.push(item);
          lastActiveAt = pickLatestIso([lastActiveAt, new Date(item.mtimeMs).toISOString()]);
          candidateEventFiles.push(path.join(item.dirPath, 'events.jsonl'));
        }
      }
    }

    const recentSessionsByDir = [...validSessionDirs]
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
      .slice(0, limits.maxFiles);
    for (const sess of recentSessionsByDir) {
      const yamlUpdated = await extractWorkspaceUpdatedAt(path.join(sess.dirPath, 'workspace.yaml'));
      lastActiveAt = pickLatestIso([lastActiveAt, yamlUpdated]);
    }

    const selectedEvents = await selectRecentFiles(candidateEventFiles, limits);
    if (selectedEvents.latestMtimeMs !== undefined) {
      lastActiveAt = pickLatestIso([lastActiveAt, new Date(selectedEvents.latestMtimeMs).toISOString()]);
    }

    for (const entry of selectedEvents.files) {
      const load = async (): Promise<RawCopilotEvent[]> => {
        const events = await readJsonLines<RawCopilotEvent>(entry.filePath, { maxBytes: entry.stat.size });
        return events.map(({ type, timestamp, data }) => ({
          type,
          timestamp,
          data: data && {
            totalPremiumRequests: data.totalPremiumRequests,
            totalApiDurationMs: data.totalApiDurationMs,
            outputTokens: data.outputTokens,
            model: data.model,
            tokenDetails: data.tokenDetails,
            modelMetrics: data.modelMetrics,
          },
        }));
      };
      const events = await (ctx.historyCache?.read(entry, load) ?? load());
      if (events.length === 0) {
        continue;
      }

      let shutdownEvent: RawCopilotEvent | undefined;
      let latestCheckpointPremium = 0;
      let fallbackOutputTokens = 0;
      const fallbackModels = new Map<string, { output: number; requests: number }>();

      for (const ev of events) {
        if (ev.timestamp) {
          lastActiveAt = pickLatestIso([lastActiveAt, ev.timestamp]);
        }
        const data = ev.data;
        if (!data) {
          continue;
        }
        if (ev.type === 'session.shutdown') {
          shutdownEvent = ev;
        } else if (ev.type === 'session.usage_checkpoint') {
          if (typeof data.totalPremiumRequests === 'number') {
            latestCheckpointPremium = Math.max(latestCheckpointPremium, data.totalPremiumRequests);
          }
        } else if (ev.type === 'assistant.message') {
          totalMessages += 1;
          const out = typeof data.outputTokens === 'number' ? data.outputTokens : 0;
          fallbackOutputTokens += out;
          if (typeof data.model === 'string' && data.model) {
            const m = fallbackModels.get(data.model) ?? { output: 0, requests: 0 };
            m.output += out;
            m.requests += 1;
            fallbackModels.set(data.model, m);
          }
        }
      }

      if (shutdownEvent?.data) {
        const d = shutdownEvent.data;
        totalPremiumRequests += typeof d.totalPremiumRequests === 'number' ? d.totalPremiumRequests : 0;
        totalApiDurationMs += typeof d.totalApiDurationMs === 'number' ? d.totalApiDurationMs : 0;

        const details = d.tokenDetails as
          | Record<string, { tokenCount?: number } | undefined>
          | undefined;
        if (details) {
          inputTokens += details.input?.tokenCount ?? 0;
          outputTokens += details.output?.tokenCount ?? 0;
          cachedInputTokens += details.cache_read?.tokenCount ?? 0;
          cacheCreationTokens += details.cache_write?.tokenCount ?? 0;
        }

        const metrics = d.modelMetrics as
          | Record<
              string,
              {
                requests?: { count?: number };
                usage?: { inputTokens?: number; outputTokens?: number; cacheReadTokens?: number };
              }
            >
          | undefined;
        if (metrics) {
          for (const [modelName, m] of Object.entries(metrics)) {
            const agg = modelTotals.get(modelName) ?? { input: 0, output: 0, cached: 0, requests: 0 };
            agg.input += m.usage?.inputTokens ?? 0;
            agg.output += m.usage?.outputTokens ?? 0;
            agg.cached += m.usage?.cacheReadTokens ?? 0;
            agg.requests += m.requests?.count ?? 0;
            modelTotals.set(modelName, agg);
          }
        }
      } else {
        totalPremiumRequests += latestCheckpointPremium;
        outputTokens += fallbackOutputTokens;
        for (const [modelName, m] of fallbackModels.entries()) {
          const agg = modelTotals.get(modelName) ?? { input: 0, output: 0, cached: 0, requests: 0 };
          agg.output += m.output;
          agg.requests += m.requests;
          modelTotals.set(modelName, agg);
        }
      }
    }

    if (dbExists) {
      const dbRows = await ctx.querySqlite<ContextUsageRow>(
        dataDbPath,
        'SELECT count(*) AS row_count, max(ts_ms) AS max_ts FROM session_context_usage;'
      );
      if (dbRows[0] && Number(dbRows[0].row_count ?? 0) > 0) {
        dataSources.push('~/.copilot/data.db');
        if (dbRows[0].max_ts) {
          lastActiveAt = pickLatestIso([lastActiveAt, new Date(Number(dbRows[0].max_ts)).toISOString()]);
        }
      }
    }

    lastActiveAt = pickLatestIso([lastActiveAt, ...readings.map((r) => r.recordedAt)]);

    const grandTotalTokens = inputTokens + outputTokens + cachedInputTokens + cacheCreationTokens;
    const tokens: TokenUsage | undefined =
      grandTotalTokens > 0
        ? {
            totalTokens: grandTotalTokens,
            inputTokens,
            outputTokens,
            cachedInputTokens,
            cacheCreationTokens,
          }
        : undefined;

    const models: ModelUsage[] = Array.from(modelTotals.entries())
      .map(([model, agg]) => {
        // Copilot modelMetrics.usage.inputTokens already includes cacheReadTokens when >= cacheReadTokens.
        const uncachedInput = agg.input >= agg.cached ? agg.input - agg.cached : agg.input;
        return {
          model,
          totalTokens: uncachedInput + agg.cached + agg.output,
          inputTokens: uncachedInput || undefined,
          outputTokens: agg.output || undefined,
          cachedInputTokens: agg.cached || undefined,
          requests: agg.requests || undefined,
        };
      })
      .sort((a, b) => b.totalTokens - a.totalTokens);

    const extraMetrics: ExtraMetric[] = [];
    extraMetrics.push({
      label: 'Token and Model Coverage',
      value: describeHistoryCoverage(selectedEvents, 'Local event logs'),
    });
    if (totalPremiumRequests > 0) {
      extraMetrics.push({ label: 'Premium Requests', value: formatNumber(totalPremiumRequests) });
    }
    if (totalApiDurationMs > 0) {
      extraMetrics.push({ label: 'API Time', value: formatDurationMs(totalApiDurationMs) });
    }

    const primaryQuota = quotas[0];
    const summaryParts: string[] = [];
    if (primaryQuota) {
      summaryParts.push(`${primaryQuota.label} ${formatPercent(primaryQuota.usedPercent)}`);
    }
    if (tokens) {
      summaryParts.push(`${formatTokens(tokens.totalTokens)} tokens`);
    }
    if (sessionDirs.length > 0) {
      summaryParts.push(`${formatNumber(sessionDirs.length)} sessions`);
    }

    return {
      id: 'copilot',
      name: 'GitHub Copilot',
      detected: true,
      status: summaryParts.length > 0 ? 'ok' : 'idle',
      summary: summaryParts.join(' · ') || 'Installed (no usage yet)',
      sessions: sessionDirs.length || undefined,
      messages: totalMessages || undefined,
      tokens,
      quotas,
      models,
      extraMetrics,
      lastActiveAt,
      dataSources,
    };
  },
};
