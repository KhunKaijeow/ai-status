export type ProviderId =
  | 'codex'
  | 'claude'
  | 'antigravity'
  | 'copilot'
  | 'gemini'
  | 'orca'
  | 'cursor'
  | 'opencode';

export const ALL_PROVIDER_IDS: readonly ProviderId[] = [
  'codex',
  'claude',
  'antigravity',
  'copilot',
  'gemini',
  'orca',
  'cursor',
  'opencode',
] as const;

export interface QuotaWindow {
  id: string;
  label: string;
  usedPercent: number;
  windowMinutes?: number;
  resetsAt?: string;
  accountLabel?: string;
  source?: string;
}

export interface TokenUsage {
  totalTokens: number;
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
  cacheCreationTokens?: number;
  reasoningTokens?: number;
}

export interface ModelUsage {
  model: string;
  totalTokens: number;
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
  sessions?: number;
  requests?: number;
  costUsd?: number;
}

export interface ExtraMetric {
  label: string;
  value: string;
}

export type ToolStatus = 'ok' | 'idle' | 'unavailable' | 'error';

export interface ToolUsage {
  id: ProviderId;
  name: string;
  detected: boolean;
  status: ToolStatus;
  summary: string;
  plan?: string;
  sessions?: number;
  messages?: number;
  tokens?: TokenUsage;
  quotas: QuotaWindow[];
  models: ModelUsage[];
  extraMetrics: ExtraMetric[];
  lastActiveAt?: string;
  dataSources: string[];
  warning?: string;
  error?: string;
}

export interface UsageSnapshot {
  collectedAt: string;
  tools: ToolUsage[];
  warnings?: string[];
}

export interface OrcaReadingPoint {
  provider: string;
  account: string;
  metric: string;
  windowMinutes: number;
  recordedAt: string;
  usedPercent: number;
  resetsAt?: string;
}

export type OrcaReadingsMap = Record<string, OrcaReadingPoint[]>;

export type SqliteQueryFn = <T extends Record<string, unknown>>(
  dbPath: string,
  sql: string
) => Promise<T[]>;

export interface JsonlScanLimits {
  maxFiles: number;
  maxFileBytes: number;
  maxTotalBytes?: number;
}

export interface ProviderContext {
  homeDir: string;
  platform: NodeJS.Platform;
  now: Date;
  querySqlite: SqliteQueryFn;
  orcaReadings: OrcaReadingsMap;
  scanLimits?: Partial<JsonlScanLimits>;
  historyCache?: import('./utils/historyCache.js').HistoryCache;
}

export interface UsageProvider {
  readonly id: ProviderId;
  readonly name: string;
  readonly needsOrcaReadings?: boolean;
  collect(ctx: ProviderContext): Promise<ToolUsage>;
}

export type QuotaView = 'used' | 'remaining';

export interface ExtensionConfig {
  refreshIntervalSeconds: number;
  statusBarMode: 'compact' | 'detailed';
  quotaView: QuotaView;
  showFiveHourUsage: boolean;
  showWeeklyUsage: boolean;
  enabledProviders: ProviderId[];
  warningThresholdPercent: number;
  criticalThresholdPercent: number;
  showUndetectedProviders: boolean;
}
