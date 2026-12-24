import type { QuotaView } from '../types.js';

export function quotaViewPercent(usedPercent: number, view: QuotaView): number {
  if (!Number.isFinite(usedPercent)) return 0;
  const used = Math.min(100, Math.max(0, usedPercent));
  return view === 'remaining' ? 100 - used : used;
}

export function formatTokens(count: number): string {
  const safe = Math.max(0, Number.isFinite(count) ? count : 0);
  if (safe >= 1_000_000_000) {
    return `${trimTrailingZeros((safe / 1_000_000_000).toFixed(2))}B`;
  }
  if (safe >= 1_000_000) {
    return `${trimTrailingZeros((safe / 1_000_000).toFixed(1))}M`;
  }
  if (safe >= 1_000) {
    return `${trimTrailingZeros((safe / 1_000).toFixed(1))}K`;
  }
  return Math.round(safe).toString();
}

function trimTrailingZeros(value: string): string {
  return value.replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
}

export function formatNumber(value: number): string {
  if (!Number.isFinite(value)) {
    return '0';
  }
  return Math.round(value).toLocaleString('en-US');
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) {
    return '0%';
  }
  const clamped = Math.min(100, Math.max(0, value));
  return `${Math.round(clamped)}%`;
}

export function formatDurationMs(durationMs: number): string {
  const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  }
  return `${seconds}s`;
}

export function formatRelativeReset(resetsAtIso: string | undefined, now: Date = new Date()): string {
  if (!resetsAtIso) {
    return '';
  }
  const resetMs = Date.parse(resetsAtIso);
  if (Number.isNaN(resetMs)) {
    return '';
  }
  const diffMs = resetMs - now.getTime();
  if (diffMs <= 0) {
    return 'reset';
  }
  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `in ${days}d ${hours}h` : `in ${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `in ${hours}h ${minutes}m` : `in ${hours}h`;
  }
  return `in ${Math.max(1, minutes)}m`;
}

export function formatRelativeTime(isoTimestamp: string | undefined, now: Date = new Date()): string {
  if (!isoTimestamp) {
    return 'unknown';
  }
  const targetMs = Date.parse(isoTimestamp);
  if (Number.isNaN(targetMs)) {
    return 'unknown';
  }
  const diffSec = Math.max(0, Math.floor((now.getTime() - targetMs) / 1000));
  if (diffSec < 60) {
    return 'just now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin}m ago`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays}d ago`;
}

export function formatWindowLabel(windowMinutes?: number): string {
  if (!windowMinutes || windowMinutes <= 0) {
    return '';
  }
  if (windowMinutes % 1440 === 0) {
    return `${windowMinutes / 1440}d`;
  }
  if (windowMinutes % 60 === 0) {
    return `${windowMinutes / 60}h`;
  }
  return `${windowMinutes}m`;
}

export function quotaStatusEmoji(
  percent: number,
  warningThreshold = 75,
  criticalThreshold = 90
): string {
  const clamped = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
  if (clamped >= criticalThreshold) {
    return '🔴';
  }
  if (clamped >= warningThreshold) {
    return '🟡';
  }
  return '🟢';
}
