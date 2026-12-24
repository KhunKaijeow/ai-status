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
  findFilesRecursive,
  pathExists,
  pickLatestIso,
  readJsonFile,
  readJsonLines,
  resolveJsonlScanLimits,
  selectRecentFiles,
  describeHistoryCoverage,
} from '../utils/fs.js';
import { formatNumber, formatTokens } from '../utils/format.js';
import { orcaReadingsToQuotaWindows } from '../utils/orcaReadings.js';

interface ClaudeStatsCache {
  lastComputedDate?: string;
  totalSessions?: number;
  totalMessages?: number;
  dailyActivity?: Array<{
    date?: string;
    messageCount?: number;
    sessionCount?: number;
    toolCallCount?: number;
  }>;
  modelUsage?: Record<
    string,
    {
      inputTokens?: number;
      outputTokens?: number;
      cacheReadInputTokens?: number;
      cacheCreationInputTokens?: number;
      costUSD?: number;
      webSearchRequests?: number;
    }
  >;
}

interface RawClaudeMessageLine {
  timestamp?: string;
  message?: {
    model?: string;
    usage?: {
      input_tokens?: number;
      output_tokens?: number;
      cache_read_input_tokens?: number;
      cache_creation_input_tokens?: number;
    };
  };
}

interface MutableModelTotals {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  cacheCreationTokens: number;
  costUsd: number;
}

function getOrCreateModel(
  map: Map<string, MutableModelTotals>,
  model: string
): MutableModelTotals {
  let entry = map.get(model);
  if (!entry) {
    entry = {
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
      cacheCreationTokens: 0,
      costUsd: 0,
    };
    map.set(model, entry);
  }
  return entry;
}

export const claudeProvider: UsageProvider = {
  id: 'claude',
  name: 'Claude Code',
  needsOrcaReadings: true,

  async collect(ctx: ProviderContext): Promise<ToolUsage> {
    const claudeDir = path.join(ctx.homeDir, '.claude');
    const statsPath = path.join(claudeDir, 'stats-cache.json');
    const projectsDir = path.join(claudeDir, 'projects');

    const [dirExists, statsCache, jsonlFiles] = await Promise.all([
      pathExists(claudeDir),
      readJsonFile<ClaudeStatsCache>(statsPath),
      findFilesRecursive(projectsDir, (p) => p.endsWith('.jsonl'), 4),
    ]);

    const orcaQuotas = orcaReadingsToQuotaWindows(ctx.orcaReadings.claude ?? []);
    const detected = dirExists || statsCache !== null || jsonlFiles.length > 0 || orcaQuotas.length > 0;

    if (!detected) {
      return {
        id: 'claude',
        name: 'Claude Code',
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
    const modelMap = new Map<string, MutableModelTotals>();
    let totalSessions = 0;
    let totalMessages = 0;
    let totalToolCalls = 0;
    let lastActiveAt: string | undefined;
    let cutoffMs = -Infinity;

    if (statsCache) {
      dataSources.push('~/.claude/stats-cache.json');
      totalSessions = statsCache.totalSessions ?? 0;
      totalMessages = statsCache.totalMessages ?? 0;

      if (statsCache.lastComputedDate) {
        const parsed = Date.parse(`${statsCache.lastComputedDate}T23:59:59.999Z`);
        if (!Number.isNaN(parsed)) {
          cutoffMs = parsed;
        }
      }

      for (const day of statsCache.dailyActivity ?? []) {
        totalToolCalls += day.toolCallCount ?? 0;
        if (day.date) {
          lastActiveAt = pickLatestIso([lastActiveAt, `${day.date}T00:00:00.000Z`]);
        }
      }

      for (const [model, usage] of Object.entries(statsCache.modelUsage ?? {})) {
        const agg = getOrCreateModel(modelMap, model);
        agg.inputTokens += usage.inputTokens ?? 0;
        agg.outputTokens += usage.outputTokens ?? 0;
        agg.cachedInputTokens += usage.cacheReadInputTokens ?? 0;
        agg.cacheCreationTokens += usage.cacheCreationInputTokens ?? 0;
        agg.costUsd += usage.costUSD ?? 0;
      }
    }

    let historyCoverage: string | undefined;
    if (jsonlFiles.length > 0) {
      dataSources.push('~/.claude/projects/*.jsonl');
      const limits = resolveJsonlScanLimits(ctx.scanLimits);
      const selected = await selectRecentFiles(jsonlFiles, {
        ...limits,
        minMtimeMs: cutoffMs,
      });
      historyCoverage = describeHistoryCoverage(
        selected,
        statsCache ? 'Stats cache and newer project logs' : 'Local project logs'
      );

      for (const entry of selected.files) {
        const load = async (): Promise<RawClaudeMessageLine[]> => {
          const lines = await readJsonLines<RawClaudeMessageLine>(entry.filePath, { maxBytes: entry.stat.size });
          return lines.map(({ timestamp, message }) => ({
            timestamp,
            message: message && { model: message.model, usage: message.usage },
          }));
        };
        const lines = await (ctx.historyCache?.read(entry, load) ?? load());
        let sessionHasNewUsage = false;
        for (const line of lines) {
          const tsMs = line.timestamp ? Date.parse(line.timestamp) : NaN;
          if (!Number.isNaN(tsMs)) {
            lastActiveAt = pickLatestIso([lastActiveAt, new Date(tsMs).toISOString()]);
            if (tsMs <= cutoffMs) {
              continue;
            }
          }
          const msg = line.message;
          if (!msg || !msg.usage) {
            continue;
          }
          const model = msg.model ?? 'unknown';
          if (model === '<synthetic>') {
            continue;
          }
          const input = msg.usage.input_tokens ?? 0;
          const output = msg.usage.output_tokens ?? 0;
          const cacheRead = msg.usage.cache_read_input_tokens ?? 0;
          const cacheCreate = msg.usage.cache_creation_input_tokens ?? 0;
          if (input + output + cacheRead + cacheCreate === 0) {
            continue;
          }

          const agg = getOrCreateModel(modelMap, model);
          agg.inputTokens += input;
          agg.outputTokens += output;
          agg.cachedInputTokens += cacheRead;
          agg.cacheCreationTokens += cacheCreate;
          totalMessages += 1;
          sessionHasNewUsage = true;
        }
        if (sessionHasNewUsage) {
          totalSessions += 1;
        }
      }
    }

    let inputTokens = 0;
    let outputTokens = 0;
    let cachedInputTokens = 0;
    let cacheCreationTokens = 0;
    let totalCostUsd = 0;

    const models: ModelUsage[] = [];
    for (const [model, agg] of modelMap.entries()) {
      const modelTotal =
        agg.inputTokens + agg.outputTokens + agg.cachedInputTokens + agg.cacheCreationTokens;
      inputTokens += agg.inputTokens;
      outputTokens += agg.outputTokens;
      cachedInputTokens += agg.cachedInputTokens;
      cacheCreationTokens += agg.cacheCreationTokens;
      totalCostUsd += agg.costUsd;

      models.push({
        model,
        totalTokens: modelTotal,
        inputTokens: agg.inputTokens,
        outputTokens: agg.outputTokens,
        cachedInputTokens: agg.cachedInputTokens,
        costUsd: agg.costUsd > 0 ? agg.costUsd : undefined,
      });
    }
    models.sort((a, b) => b.totalTokens - a.totalTokens);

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

    const extraMetrics: ExtraMetric[] = [];
    if (historyCoverage || statsCache) {
      extraMetrics.push({
        label: 'Token and Model Coverage',
        value: historyCoverage ?? 'Local stats cache',
      });
    }
    if (totalToolCalls > 0) {
      extraMetrics.push({ label: 'Tool Calls', value: formatNumber(totalToolCalls) });
    }
    if (totalCostUsd > 0) {
      extraMetrics.push({ label: 'Estimated Cost', value: `$${totalCostUsd.toFixed(2)}` });
    }
    if (orcaQuotas.length > 0) {
      dataSources.push('orca-usage-readings.json');
    }

    const summaryParts: string[] = [];
    if (tokens) {
      summaryParts.push(`${formatTokens(tokens.totalTokens)} tokens`);
    }
    if (totalSessions > 0) {
      summaryParts.push(`${formatNumber(totalSessions)} sessions`);
    }
    if (totalMessages > 0) {
      summaryParts.push(`${formatNumber(totalMessages)} msgs`);
    }

    return {
      id: 'claude',
      name: 'Claude Code',
      detected: true,
      status: summaryParts.length > 0 || orcaQuotas.length > 0 ? 'ok' : 'idle',
      summary: summaryParts.join(' · ') || 'Installed (no usage yet)',
      sessions: totalSessions || undefined,
      messages: totalMessages || undefined,
      tokens,
      quotas: orcaQuotas,
      models,
      extraMetrics,
      lastActiveAt,
      dataSources,
    };
  },
};
