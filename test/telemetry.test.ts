import { describe, expect, it } from 'vitest';
import { generateSessionNameFromPrompt, sanitizeGeneratedSessionName } from '../src/pi/sessionStore';
import {
  createEmptySpeedStats,
  formatCompactTokens,
  formatSpeed,
  formatUsd,
  recordTurnSample,
  stripAnsi,
} from '../webview-ui/src/lib/telemetry';

describe('telemetry helpers', () => {
  it('strips ANSI escape sequences cleanly from extension status/widget text', () => {
    expect(stripAnsi('\x1b[32mreview-loop\x1b[0m: \x1b[1;33mRound 2/5\x1b[0m')).toBe(
      'review-loop: Round 2/5',
    );
  });

  it('computes weighted session-wide average decode and prefill speed across multiple turns', () => {
    let stats = createEmptySpeedStats();
    // Turn 1: 1000 prefill tokens in 500ms (2000 tok/s), 100 output tokens in 2000ms (50 tok/s)
    stats = recordTurnSample(stats, {
      prefillTokens: 1000,
      prefillDurationMs: 500,
      decodeTokens: 100,
      decodeDurationMs: 2000,
      ttftMs: 500,
    });
    // Turn 2: 3000 prefill tokens in 1500ms (2000 tok/s), 300 output tokens in 2000ms (150 tok/s)
    stats = recordTurnSample(stats, {
      prefillTokens: 3000,
      prefillDurationMs: 1500,
      decodeTokens: 300,
      decodeDurationMs: 2000,
      ttftMs: 1500,
    });

    expect(stats.turnsMeasured).toBe(2);
    // Total prefill: 4000 tokens / 2.0s = 2000 tok/s
    expect(stats.avgPrefillTokPerSec).toBeCloseTo(2000, 1);
    // Total decode: 400 tokens / 4.0s = 100 tok/s
    expect(stats.avgDecodeTokPerSec).toBeCloseTo(100, 1);
    // Avg TTFT: (500 + 1500) / 2 = 1000ms
    expect(stats.avgTtftMs).toBeCloseTo(1000, 1);
  });

  it('formats tokens, USD cost, and speeds cleanly', () => {
    expect(formatCompactTokens(42500)).toBe('42.5k');
    expect(formatCompactTokens(1_250_000)).toBe('1.25M');
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(0.0042)).toBe('$0.0042');
    expect(formatUsd(0.145)).toBe('$0.145');
    expect(formatUsd(2.345)).toBe('$2.35');
    expect(formatSpeed(85.4)).toBe('85.4 tok/s');
    expect(formatSpeed(1520)).toBe('1.5k tok/s');
  });

  it('auto-generates clean, concise session names from prompts', () => {
    expect(generateSessionNameFromPrompt('fix OAuth login redirect bug in @src/auth/login.ts')).toBe(
      'Fix OAuth login redirect bug in login.ts',
    );
    expect(generateSessionNameFromPrompt('/review-loop check the payment service')).toBe(
      'Review-loop: check the payment service',
    );
    const longTitle = generateSessionNameFromPrompt(
      'Refactor the entire database migration pipeline so that rollbacks are atomic and logged cleanly across all microservices',
    );
    expect(longTitle.length).toBeLessThanOrEqual(52);
    expect(longTitle.endsWith('…')).toBe(true);
  });

  it('sanitizes LLM-generated session titles cleanly', () => {
    expect(sanitizeGeneratedSessionName('"Fix OAuth Callback Redirect."')).toBe('Fix OAuth Callback Redirect');
    expect(sanitizeGeneratedSessionName('<think>internal</think>\nTitle: **Add Dark Mode Toggle**!')).toBe(
      'Add Dark Mode Toggle',
    );
    expect(sanitizeGeneratedSessionName('   \n  ')).toBeNull();
  });
});
