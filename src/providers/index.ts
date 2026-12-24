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
import {
  checkSqliteAvailability,
  querySqliteJsonDetailed,
  type SqliteAvailability,
  type SqliteMetricsCache,
  type SqliteQueryResult,
} from '../utils/sqlite.js';
import { antigravityProvider } from './antigravity.js';
import { claudeProvider } from './claude.js';
import { codexProvider } from './codex.js';
import { copilotProvider } from './copilot.js';
import { cursorProvider } from './cursor.js';
import { geminiProvider } from './gemini.js';
import { opencodeProvider } from './opencode.js';

export const DEFAULT_PROVIDERS: readonly UsageProvider[] = [
  codexProvider,
  claudeProvider,
  antigravityProvider,
  copilotProvider,
  geminiProvider,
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
  historyCache?: ProviderContext['historyCache'];
  sqliteMetricsCache?: SqliteMetricsCache;
  readLiveQuotas?: ProviderContext['readLiveQuotas'];
  canRunCli?: () => boolean;
}

export async function collectAllUsage(options: CollectUsageOptions = {}): Promise<UsageSnapshot> {
  const canRunCli = options.canRunCli ?? (() => true);
  const homeDir = options.homeDir ?? os.homedir();
  const platform = options.platform ?? process.platform;
  const now = options.now ?? new Date();
  const allProviders = options.providers ?? DEFAULT_PROVIDERS;
  const useCheckedSqlite = !options.querySqlite || Boolean(options.checkSqlite);

  const enabledSet = options.enabledProviders ? new Set(options.enabledProviders) : null;
  const selected = enabledSet
    ? allProviders.filter((provider) => enabledSet.has(provider.id))
    : allProviders;


  let sqliteCheckPromise: Promise<SqliteAvailability> | undefined;
  const getSqliteAvailability = (): Promise<SqliteAvailability> => {
    if (!sqliteCheckPromise) {
      sqliteCheckPromise = options.checkSqlite ? options.checkSqlite() : checkSqliteAvailability();
    }
    return sqliteCheckPromise;
  };

  const sqliteAffectedProviders = new Map<ProviderId, { name: string; reasons: Set<string> }>();

  const tools = await Promise.all(
    selected.map(async (provider): Promise<ToolUsage> => {
      const sqliteReasons = new Set<string>();
      const querySqlite: SqliteQueryFn = useCheckedSqlite
        ? async <T extends Record<string, unknown>>(dbPath: string, sql: string): Promise<T[]> => {
            const load = async (): Promise<SqliteQueryResult<T>> => {
              if (!(await pathExists(dbPath))) return { rows: [] };
              if (!canRunCli()) return { rows: [] };
              const status = await getSqliteAvailability();
              if (!canRunCli()) return { rows: [] };
              if (!status.available) {
                return { rows: [], spawnError: status.reason ?? 'sqlite3 CLI (>= 3.33) is unavailable.' };
              }
              if (options.querySqlite) return { rows: await options.querySqlite<T>(dbPath, sql) };
              return querySqliteJsonDetailed<T>(dbPath, sql);
            };
            const result = await (options.sqliteMetricsCache?.read(dbPath, sql, load) ?? load());
            if (result.spawnError) {
              sqliteReasons.add(result.spawnError);
            }
            if (result.queryError) {
              sqliteReasons.add(result.queryError);
            }
            return result.rows;
          }
        : options.querySqlite!;
      const providerQuerySqlite: SqliteQueryFn = (dbPath, sql) =>
        canRunCli() ? querySqlite(dbPath, sql) : Promise.resolve([]);
      const readLiveQuotas = options.readLiveQuotas;

      const ctx: ProviderContext = {
        homeDir,
        platform,
        now,
        querySqlite: providerQuerySqlite,
        historyCache: options.historyCache,
        readLiveQuotas: readLiveQuotas && ((id, load) => {
          const restricted = { quotas: [], warning: 'Live quota checks require a trusted workspace.' };
          return canRunCli()
            ? readLiveQuotas(id, () => canRunCli() ? load() : Promise.resolve(restricted))
            : Promise.resolve(restricted);
        }),
      };

      try {
        const tool = await provider.collect(ctx);
        if (sqliteReasons.size > 0) {
          sqliteAffectedProviders.set(provider.id, { name: provider.name, reasons: sqliteReasons });
          const sqliteWarning = `SQLite metrics may be incomplete (${Array.from(sqliteReasons).sort().join(' ')})`;
          return {
            ...tool,
            warning: tool.warning ? `${tool.warning} ${sqliteWarning}` : sqliteWarning,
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
  options.historyCache?.finishScan();

  const warnings: string[] = [];
  if (!canRunCli() && selected.length > 0) {
    warnings.push('Restricted Mode: AI Status can read local files, but CLI quota and SQLite checks are disabled.');
  }
  if (sqliteAffectedProviders.size > 0) {
    for (const provider of selected) {
      const affected = sqliteAffectedProviders.get(provider.id);
      if (affected) {
        warnings.push(`SQLite metrics may be incomplete for ${affected.name}: ${Array.from(affected.reasons).sort().join(' ')}`);
      }
    }
  }

  return {
    collectedAt: now.toISOString(),
    tools,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}
