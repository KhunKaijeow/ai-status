import * as os from 'node:os';
import type {
  ProviderContext,
  ProviderId,
  SqliteQueryFn,
  ToolUsage,
  UsageProvider,
  UsageSnapshot,
} from '../types.js';
import { loadOrcaUsageReadings } from '../utils/orcaReadings.js';
import { querySqliteJson } from '../utils/sqlite.js';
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
  enabledProviders?: ProviderId[];
  providers?: readonly UsageProvider[];
}

export async function collectAllUsage(options: CollectUsageOptions = {}): Promise<UsageSnapshot> {
  const homeDir = options.homeDir ?? os.homedir();
  const platform = options.platform ?? process.platform;
  const now = options.now ?? new Date();
  const querySqlite = options.querySqlite ?? querySqliteJson;
  const allProviders = options.providers ?? DEFAULT_PROVIDERS;

  const enabledSet = options.enabledProviders ? new Set(options.enabledProviders) : null;
  const selected = enabledSet
    ? allProviders.filter((provider) => enabledSet.has(provider.id))
    : allProviders;

  const orcaReadings = await loadOrcaUsageReadings(homeDir, platform);

  const ctx: ProviderContext = {
    homeDir,
    platform,
    now,
    querySqlite,
    orcaReadings,
  };

  const tools = await Promise.all(
    selected.map(async (provider): Promise<ToolUsage> => {
      try {
        return await provider.collect(ctx);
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

  return {
    collectedAt: now.toISOString(),
    tools,
  };
}
