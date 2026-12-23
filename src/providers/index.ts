import * as os from 'node:os';
import type {
  ProviderContext,
  ProviderId,
  SqliteQueryFn,
  ToolUsage,
  UsageProvider,
  UsageSnapshot,
} from '../types.js';
import { pathExists } from '../utils/fs.js';
import { loadOrcaUsageReadings } from '../utils/orcaReadings.js';
import {
  checkSqliteAvailability,
  querySqliteJsonDetailed,
  type SqliteAvailability,
} from '../utils/sqlite.js';
import { antigravityProvider } from './antigravity.js';
import { claudeProvider } from './claude.js';
import { codexProvider } from './codex.js';
import { copilotProvider } from './copilot.js';
import { cursorProvider } from './cursor.js';
import { geminiProvider } from './gemini.js';
import { opencodeProvider } from './opencode.js';
import { orcaProvider } from './orca.js';

export const DEFAULT_PROVIDERS: readonly UsageProvider[] = [
  codexProvider,
  claudeProvider,
  antigravityProvider,
  copilotProvider,
  geminiProvider,
  orcaProvider,
  cursorProvider,
  opencodeProvider,
];

export interface CollectUsageOptions {
  homeDir?: string;
  platform?: NodeJS.Platform;
  now?: Date;
  querySqlite?: SqliteQueryFn;
  checkSqlite?: () => Promise<SqliteAvailability>;
  enabledProviders?: ProviderId[];
  providers?: readonly UsageProvider[];
}

export async function collectAllUsage(options: CollectUsageOptions = {}): Promise<UsageSnapshot> {
  const homeDir = options.homeDir ?? os.homedir();
  const platform = options.platform ?? process.platform;
  const now = options.now ?? new Date();
  const allProviders = options.providers ?? DEFAULT_PROVIDERS;
  const useCheckedSqlite = !options.querySqlite || Boolean(options.checkSqlite);

  const enabledSet = options.enabledProviders ? new Set(options.enabledProviders) : null;
  const selected = enabledSet
    ? allProviders.filter((provider) => enabledSet.has(provider.id))
    : allProviders;

  const orcaReadings = await loadOrcaUsageReadings(homeDir, platform);

  let sqliteCheckPromise: Promise<SqliteAvailability> | undefined;
  const getSqliteAvailability = (): Promise<SqliteAvailability> => {
    if (!sqliteCheckPromise) {
      sqliteCheckPromise = options.checkSqlite ? options.checkSqlite() : checkSqliteAvailability();
    }
    return sqliteCheckPromise;
  };

  const sqliteAffectedProviders = new Map<ProviderId, { name: string; reason: string }>();

  const tools = await Promise.all(
    selected.map(async (provider): Promise<ToolUsage> => {
      const providerQuerySqlite: SqliteQueryFn = useCheckedSqlite
        ? async <T extends Record<string, unknown>>(dbPath: string, sql: string): Promise<T[]> => {
            if (!(await pathExists(dbPath))) {
              return [];
            }
            const status = await getSqliteAvailability();
            if (!status.available) {
              const reason = status.reason ?? 'sqlite3 CLI (>= 3.33) is unavailable.';
              sqliteAffectedProviders.set(provider.id, { name: provider.name, reason });
              return [];
            }
            if (options.querySqlite) {
              return options.querySqlite<T>(dbPath, sql);
            }
            const result = await querySqliteJsonDetailed<T>(dbPath, sql);
            if (result.spawnError) {
              sqliteAffectedProviders.set(provider.id, {
                name: provider.name,
                reason: result.spawnError,
              });
            }
            return result.rows;
          }
        : options.querySqlite!;

      const ctx: ProviderContext = {
        homeDir,
        platform,
        now,
        querySqlite: providerQuerySqlite,
        orcaReadings,
      };

      try {
        const tool = await provider.collect(ctx);
        const affected = sqliteAffectedProviders.get(provider.id);
        if (affected && !tool.warning) {
          return {
            ...tool,
            warning: `SQLite metrics unavailable (${affected.reason})`,
          };
        }
        return tool;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          id: provider.id,
          name: provider.name,
          detected: true,
          status: 'error',
          summary: `Error: ${message}`,
          quotas: [],
          models: [],
          extraMetrics: [],
          dataSources: [],
          error: message,
        };
      }
    })
  );

  const warnings: string[] = [];
  if (sqliteAffectedProviders.size > 0) {
    const affected = Array.from(sqliteAffectedProviders.values());
    const names = affected.map((item) => item.name).join(', ');
    const reason = affected[0].reason;
    warnings.push(
      `SQLite metrics unavailable for ${names}: ${reason} Install sqlite3 >= 3.33 to enable full local DB stats.`
    );
  }

  return {
    collectedAt: now.toISOString(),
    tools,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}
