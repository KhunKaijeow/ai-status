import { describe, expect, it } from 'vitest';
import {
  formatDurationMs,
  formatNumber,
  formatPercent,
  formatRelativeReset,
  formatRelativeTime,
  formatTokens,
  formatWindowLabel,
  quotaStatusEmoji,
} from '../../src/utils/format.js';

describe('format utils', () => {
  it('formats token counts compactly across magnitudes', () => {
    expect(formatTokens(0)).toBe('0');
    expect(formatTokens(950)).toBe('950');
    expect(formatTokens(1_540)).toBe('1.5K');
    expect(formatTokens(12_340)).toBe('12.3K');
    expect(formatTokens(502_566_488)).toBe('502.6M');
    expect(formatTokens(1_250_000_000)).toBe('1.25B');
  });

  it('formats integer counts with separators', () => {
    expect(formatNumber(181)).toBe('181');
    expect(formatNumber(12450)).toBe('12,450');
  });

  it('clamps and formats percentages', () => {
    expect(formatPercent(14)).toBe('14%');
    expect(formatPercent(33.6)).toBe('34%');
    expect(formatPercent(-5)).toBe('0%');
    expect(formatPercent(120)).toBe('100%');
  });

  it('formats durations from milliseconds', () => {
    expect(formatDurationMs(45_000)).toBe('45s');
    expect(formatDurationMs(435_844)).toBe('7m 16s');
    expect(formatDurationMs(3_725_000)).toBe('1h 2m');
  });

  it('formats relative reset countdowns and past resets', () => {
    const now = new Date('2026-12-23T10:00:00Z');
    expect(formatRelativeReset('2026-12-23T12:30:00Z', now)).toBe('in 2h 30m');
    expect(formatRelativeReset('2026-12-25T16:00:00Z', now)).toBe('in 2d 6h');
    expect(formatRelativeReset('2026-12-23T10:25:00Z', now)).toBe('in 25m');
    expect(formatRelativeReset('2026-12-23T09:00:00Z', now)).toBe('reset');
  });

  it('formats relative past activity timestamps', () => {
    const now = new Date('2026-12-23T10:00:00Z');
    expect(formatRelativeTime('2026-12-23T09:59:40Z', now)).toBe('just now');
    expect(formatRelativeTime('2026-12-23T09:42:00Z', now)).toBe('18m ago');
    expect(formatRelativeTime('2026-12-23T06:00:00Z', now)).toBe('4h ago');
    expect(formatRelativeTime('2026-12-20T10:00:00Z', now)).toBe('3d ago');
  });

  it('formats window minutes into readable labels', () => {
    expect(formatWindowLabel(300)).toBe('5h');
    expect(formatWindowLabel(10080)).toBe('7d');
    expect(formatWindowLabel(43200)).toBe('30d');
    expect(formatWindowLabel(60)).toBe('1h');
  });

  it('picks semantic quota status emoji based on thresholds', () => {
    expect(quotaStatusEmoji(20, 75, 90)).toBe('🟢');
    expect(quotaStatusEmoji(75, 75, 90)).toBe('🟡');
    expect(quotaStatusEmoji(92, 75, 90)).toBe('🔴');
  });
});
