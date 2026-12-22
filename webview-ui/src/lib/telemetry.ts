/**
 * Session-wide telemetry helpers (speed aggregation, formatting, ANSI cleanup).
 */

// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, '');
}

export interface TurnTimingSample {
  prefillTokens: number;
  prefillDurationMs: number;
  decodeTokens: number;
  decodeDurationMs: number;
  ttftMs: number;
}

export interface SessionSpeedStats {
  turnsMeasured: number;
  totalPrefillTokens: number;
  totalPrefillMs: number;
  totalDecodeTokens: number;
  totalDecodeMs: number;
  totalTtftMs: number;
  avgPrefillTokPerSec: number | null;
  avgDecodeTokPerSec: number | null;
  avgTtftMs: number | null;
}

export function createEmptySpeedStats(): SessionSpeedStats {
  return {
    turnsMeasured: 0,
    totalPrefillTokens: 0,
    totalPrefillMs: 0,
    totalDecodeTokens: 0,
    totalDecodeMs: 0,
    totalTtftMs: 0,
    avgPrefillTokPerSec: null,
    avgDecodeTokPerSec: null,
    avgTtftMs: null,
  };
}

/**
 * Accumulates a completed assistant turn into session-wide averages.
 * Weighted by total tokens / total duration across the entire session.
 */
export function recordTurnSample(prev: SessionSpeedStats, sample: TurnTimingSample): SessionSpeedStats {
  const validPrefill = sample.prefillTokens > 0 && sample.prefillDurationMs >= 10;
  const validDecode = sample.decodeTokens > 0 && sample.decodeDurationMs >= 10;

  if (!validPrefill && !validDecode) {
    return prev;
  }

  const turnsMeasured = prev.turnsMeasured + 1;
  const totalPrefillTokens = prev.totalPrefillTokens + (validPrefill ? sample.prefillTokens : 0);
  const totalPrefillMs = prev.totalPrefillMs + (validPrefill ? sample.prefillDurationMs : 0);
  const totalDecodeTokens = prev.totalDecodeTokens + (validDecode ? sample.decodeTokens : 0);
  const totalDecodeMs = prev.totalDecodeMs + (validDecode ? sample.decodeDurationMs : 0);
  const totalTtftMs = prev.totalTtftMs + (sample.ttftMs > 0 ? sample.ttftMs : 0);

  return {
    turnsMeasured,
    totalPrefillTokens,
    totalPrefillMs,
    totalDecodeTokens,
    totalDecodeMs,
    totalTtftMs,
    avgPrefillTokPerSec: totalPrefillMs > 0 ? totalPrefillTokens / (totalPrefillMs / 1000) : prev.avgPrefillTokPerSec,
    avgDecodeTokPerSec: totalDecodeMs > 0 ? totalDecodeTokens / (totalDecodeMs / 1000) : prev.avgDecodeTokPerSec,
    avgTtftMs: turnsMeasured > 0 && totalTtftMs > 0 ? totalTtftMs / turnsMeasured : prev.avgTtftMs,
  };
}

export function formatCompactTokens(tokens: number): string {
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(2)}M`;
  }
  if (tokens >= 1_000) {
    return `${(tokens / 1_000).toFixed(tokens >= 100_000 ? 0 : 1)}k`;
  }
  return String(Math.round(tokens));
}

export function formatUsd(cost: number): string {
  if (!Number.isFinite(cost) || cost <= 0) {
    return '$0.00';
  }
  if (cost < 0.01) {
    return `$${cost.toFixed(4)}`;
  }
  if (cost < 1) {
    return `$${cost.toFixed(3)}`;
  }
  return `$${cost.toFixed(2)}`;
}

export function formatSpeed(tokPerSec: number | null): string {
  if (tokPerSec === null || !Number.isFinite(tokPerSec) || tokPerSec <= 0) {
    return '—';
  }
  if (tokPerSec >= 1000) {
    return `${(tokPerSec / 1000).toFixed(1)}k tok/s`;
  }
  if (tokPerSec >= 100) {
    return `${Math.round(tokPerSec)} tok/s`;
  }
  return `${tokPerSec.toFixed(1)} tok/s`;
}
