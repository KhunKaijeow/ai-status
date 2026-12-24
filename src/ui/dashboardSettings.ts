import { ALL_PROVIDER_IDS, type ExtensionConfig } from '../types.js';

export function isDashboardSettingUpdate(key: unknown, value: unknown): key is keyof ExtensionConfig {
  switch (key) {
    case 'showFiveHourUsage':
    case 'showWeeklyUsage':
    case 'showUndetectedProviders':
    case 'autoRefreshLiveQuotas':
      return typeof value === 'boolean';
    case 'statusBarMode':
      return value === 'compact' || value === 'detailed';
    case 'quotaView':
      return value === 'used' || value === 'remaining';
    case 'enabledProviders':
      return Array.isArray(value) && value.every((id) => ALL_PROVIDER_IDS.some((provider) => provider === id))
        && new Set(value).size === value.length;
    case 'refreshIntervalSeconds':
      return typeof value === 'number' && Number.isFinite(value) && value >= 10 && value <= 3600;
    case 'warningThresholdPercent':
    case 'criticalThresholdPercent':
      return typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 100;
    default:
      return false;
  }
}
