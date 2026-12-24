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

interface GeminiTokenPayload {
  input?: number;
  output?: number;
  cached?: number;
  thoughts?: number;
  total?: number;
}

interface GeminiMessage {
  id?: string;
  type?: string;
  model?: string;
  timestamp?: string;
  tokens?: GeminiTokenPayload;
}

function extractMessagesFromRecord(record: Record<string, unknown>): GeminiMessage[] {
  const setObj = record.$set as Record<string, unknown> | undefined;
  if (setObj && Array.isArray(setObj.messages)) {
    return setObj.messages as GeminiMessage[];
  }
  if (Array.isArray(record.messages)) {
    return record.messages as GeminiMessage[];
  }
  if (record.type === 'user' || record.type === 'gemini' || record.tokens) {
    return [record as unknown as GeminiMessage];
  }
  return [];
}

export const geminiProvider: UsageProvider = {
  id: 'gemini',
  name: 'Gemini CLI',

  async collect(ctx: ProviderContext): Promise<ToolUsage> {
    const geminiDir = path.join(ctx.homeDir, '.gemini');
    const tmpDir = path.join(geminiDir, 'tmp');
    const settingsPath = path.join(geminiDir, 'settings.json');

    const [dirExists, hasSettings, sessionFiles] = await Promise.all([
      pathExists(geminiDir),
      pathExists(settingsPath),
      findFilesRecursive(
        tmpDir,
        (p) => {
          const base = path.basename(p);
          return base.startsWith('session-') && (base.endsWith('.jsonl') || base.endsWith('.json'));
        },
        4
      ),
    ]);

    const detected = hasSettings || sessionFiles.length > 0 || (dirExists && (await pathExists(tmpDir)));
    if (!detected) {
      return {
        id: 'gemini',
        name: 'Gemini CLI',
        detected: false,
        status: 'unavailable',
        summary: 'Not detected',
        quotas: [],
        models: [],
        extraMetrics: [],
        dataSources: [],
      };
    }

    const projects = new Set<string>();
    let totalMessages = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    let cachedInputTokens = 0;
    let reasoningTokens = 0;
    let totalTokens = 0;
    let lastActiveAt: string | undefined;

    const modelTotals = new Map<string, { input: number; output: number; cached: number; total: number }>();

    for (const filePath of sessionFiles) {
      const rel = path.relative(tmpDir, filePath);
      const projectKey = rel.split(path.sep)[0];
      if (projectKey) {
        projects.add(projectKey);
      }
    }

    const limits = resolveJsonlScanLimits(ctx.scanLimits);
    const selectedFiles = await selectRecentFiles(sessionFiles, limits);
    if (selectedFiles.latestMtimeMs !== undefined) {
      lastActiveAt = pickLatestIso([
        lastActiveAt,
        new Date(selectedFiles.latestMtimeMs).toISOString(),
      ]);
    }

    for (const entry of selectedFiles.files) {
      const { filePath, stat } = entry;
      const load = async () => {
        let finalMessages: GeminiMessage[] = [];
        let updatedAt: string | undefined;
        if (filePath.endsWith('.jsonl')) {
          const lines = await readJsonLines<Record<string, unknown>>(filePath, {
            maxBytes: stat.size,
          });
          for (const line of lines) {
            if (typeof line.lastUpdated === 'string') {
              updatedAt = pickLatestIso([updatedAt, line.lastUpdated]);
            }
            const setObj = line.$set as Record<string, unknown> | undefined;
            if (setObj && typeof setObj.lastUpdated === 'string') {
              updatedAt = pickLatestIso([updatedAt, setObj.lastUpdated]);
            }
            const extracted = extractMessagesFromRecord(line);
            if (setObj && Array.isArray(setObj.messages)) {
              // $set.messages replaces the session snapshot in Gemini CLI logs
              finalMessages = extracted;
            } else if (extracted.length > 0) {
              finalMessages.push(...extracted);
            }
          }
        } else {
          const doc = await readJsonFile<Record<string, unknown>>(filePath, {
            maxBytes: stat.size,
          });
          if (doc) {
            if (typeof doc.lastUpdated === 'string') {
              updatedAt = doc.lastUpdated;
            }
            finalMessages = extractMessagesFromRecord(doc);
          }
        }
        const messages = finalMessages.map(({ timestamp, model, tokens }) => ({ timestamp, model, tokens }));
        return messages.length || updatedAt ? [{ messages, updatedAt }] : [];
      };
      const [session] = await (ctx.historyCache?.read(entry, load) ?? load());
      if (!session) continue;
      lastActiveAt = pickLatestIso([lastActiveAt, session.updatedAt]);

      totalMessages += session.messages.length;
      for (const msg of session.messages) {
        if (msg.timestamp) {
          lastActiveAt = pickLatestIso([lastActiveAt, msg.timestamp]);
        }
        if (!msg.tokens) {
          continue;
        }
        const inp = msg.tokens.input ?? 0;
        const out = msg.tokens.output ?? 0;
        const cached = msg.tokens.cached ?? 0;
        const thoughts = msg.tokens.thoughts ?? 0;
        const tot = msg.tokens.total ?? inp + out + cached + thoughts;

        inputTokens += inp;
        outputTokens += out;
        cachedInputTokens += cached;
        reasoningTokens += thoughts;
        totalTokens += tot;

        const modelName = msg.model ?? 'gemini';
        const agg = modelTotals.get(modelName) ?? { input: 0, output: 0, cached: 0, total: 0 };
        agg.input += inp;
        agg.output += out;
        agg.cached += cached;
        agg.total += tot;
        modelTotals.set(modelName, agg);
      }
    }

    const tokens: TokenUsage | undefined =
      totalTokens > 0
        ? {
            totalTokens,
            inputTokens,
            outputTokens,
            cachedInputTokens,
            reasoningTokens: reasoningTokens || undefined,
          }
        : undefined;

    const models: ModelUsage[] = Array.from(modelTotals.entries())
      .map(([model, agg]) => ({
        model,
        totalTokens: agg.total,
        inputTokens: agg.input || undefined,
        outputTokens: agg.output || undefined,
        cachedInputTokens: agg.cached || undefined,
      }))
      .sort((a, b) => b.totalTokens - a.totalTokens);

    const extraMetrics: ExtraMetric[] = [];
    extraMetrics.push({
      label: 'Token and Model Coverage',
      value: describeHistoryCoverage(selectedFiles, 'Local session logs'),
    });
    if (projects.size > 0) {
      extraMetrics.push({ label: 'Projects', value: formatNumber(projects.size) });
    }

    const summaryParts: string[] = [];
    if (tokens) {
      summaryParts.push(`${formatTokens(tokens.totalTokens)} tokens`);
    }
    if (sessionFiles.length > 0) {
      summaryParts.push(`${formatNumber(sessionFiles.length)} sessions`);
    }
    if (projects.size > 0) {
      summaryParts.push(`${formatNumber(projects.size)} projects`);
    }

    const dataSources: string[] = [];
    if (sessionFiles.length > 0) {
      dataSources.push('~/.gemini/tmp/*/chats');
    } else if (hasSettings) {
      dataSources.push('~/.gemini/settings.json');
    }

    return {
      id: 'gemini',
      name: 'Gemini CLI',
      detected: true,
      status: summaryParts.length > 0 ? 'ok' : 'idle',
      summary: summaryParts.join(' · ') || 'Installed (no sessions yet)',
      sessions: sessionFiles.length || undefined,
      messages: totalMessages || undefined,
      tokens,
      quotas: [],
      models,
      extraMetrics,
      lastActiveAt,
      dataSources,
    };
  },
};
