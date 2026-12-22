import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Coins, FoldVertical, Gauge, Layers, Zap } from 'lucide-react';
import { formatCompactTokens, formatSpeed, formatUsd, SessionSpeedStats } from '../lib/telemetry';
import { postToHost, SessionStats } from '../lib/vscode';

interface SessionStatsBarProps {
  stats?: SessionStats;
  speed: SessionSpeedStats;
  modelContextWindow?: number;
}

export const SessionStatsBar: React.FC<SessionStatsBarProps> = ({ stats, speed, modelContextWindow }) => {
  const [expanded, setExpanded] = useState(false);

  const totalInput = stats?.tokens.input ?? 0;
  const totalOutput = stats?.tokens.output ?? 0;
  const totalCacheRead = stats?.tokens.cacheRead ?? 0;
  const totalCacheWrite = stats?.tokens.cacheWrite ?? 0;
  const totalPromptTokens = totalInput + totalCacheRead + totalCacheWrite;
  const cacheHitPercent = totalPromptTokens > 0 ? Math.round((totalCacheRead / totalPromptTokens) * 100) : 0;
  const totalCost = stats?.cost ?? 0;

  const ctxTokens = stats?.contextUsage?.tokens ?? null;
  const ctxWindow = stats?.contextUsage?.contextWindow ?? modelContextWindow ?? 0;
  const ctxPercent =
    stats?.contextUsage?.percent !== null && stats?.contextUsage?.percent !== undefined
      ? Math.min(100, Math.max(0, stats.contextUsage.percent))
      : ctxTokens !== null && ctxWindow > 0
        ? Math.min(100, (ctxTokens / ctxWindow) * 100)
        : 0;

  const hasAnyStats =
    totalInput > 0 ||
    totalOutput > 0 ||
    totalCost > 0 ||
    ctxWindow > 0 ||
    speed.turnsMeasured > 0;

  if (!hasAnyStats) {
    return null;
  }

  const barLevel = ctxPercent >= 88 ? 'danger' : ctxPercent >= 70 ? 'warn' : 'ok';

  return (
    <div className="pi-stats-bar-wrap">
      <button
        type="button"
        className="pi-stats-bar"
        onClick={() => setExpanded((v) => !v)}
        title="Click to inspect full session token usage, cost, and speed stats"
      >
        <div className="pi-stats-items">
          {/* Session Total Cost (Kilo Code style) */}
          <span className="pi-stat-chip cost" title="Total session cost across all turns">
            <Coins size={11} />
            <span>{formatUsd(totalCost)}</span>
          </span>

          {/* Context Window Progress */}
          {ctxWindow > 0 && (
            <span
              className="pi-stat-chip ctx"
              title={`Context window: ${ctxTokens !== null ? ctxTokens.toLocaleString() : '0'} / ${ctxWindow.toLocaleString()} tokens (${Math.round(ctxPercent)}%)`}
            >
              <span className="pi-ctx-meter">
                <span className={`pi-ctx-meter-fill ${barLevel}`} style={{ width: `${ctxPercent}%` }} />
              </span>
              <span>
                {ctxTokens !== null ? formatCompactTokens(ctxTokens) : '0'}/{formatCompactTokens(ctxWindow)} (
                {Math.round(ctxPercent)}%)
              </span>
            </span>
          )}

          {/* Session Avg Decode Speed */}
          {speed.avgDecodeTokPerSec !== null && (
            <span className="pi-stat-chip" title="Session average decode (output) speed">
              <Zap size={11} />
              <span>{formatSpeed(speed.avgDecodeTokPerSec)}</span>
            </span>
          )}

          {/* Session Avg Prefill Speed */}
          {speed.avgPrefillTokPerSec !== null && (
            <span
              className="pi-stat-chip"
              title="Session average effective prefill speed (uncached prompt tokens ÷ TTFT, excludes cacheRead hits)"
            >
              <Gauge size={11} />
              <span>{formatSpeed(speed.avgPrefillTokPerSec)} prefill</span>
            </span>
          )}
        </div>

        <span className="pi-stats-chevron">
          {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </span>
      </button>

      {expanded && (
        <div className="pi-stats-details">
          <div className="pi-stats-grid">
            <div className="pi-stats-cell">
              <span className="pi-hint">Session Tokens</span>
              <div className="pi-stats-val">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                  <ArrowUp size={10} /> {formatCompactTokens(totalInput)}
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, marginLeft: 8 }}>
                  <ArrowDown size={10} /> {formatCompactTokens(totalOutput)}
                </span>
              </div>
            </div>

            <div className="pi-stats-cell">
              <span className="pi-hint">Prompt Cache (R / W)</span>
              <div className="pi-stats-val">
                {formatCompactTokens(totalCacheRead)} / {formatCompactTokens(totalCacheWrite)}
                {totalCacheRead > 0 && (
                  <span className="pi-hint" style={{ marginLeft: 5 }}>
                    ({cacheHitPercent}% hit)
                  </span>
                )}
              </div>
            </div>

            <div className="pi-stats-cell">
              <span className="pi-hint">Session Total Cost</span>
              <div className="pi-stats-val">{formatUsd(totalCost)}</div>
            </div>

            <div className="pi-stats-cell">
              <span className="pi-hint">Context Window</span>
              <div className="pi-stats-val">
                {ctxTokens !== null ? ctxTokens.toLocaleString() : '0'} / {ctxWindow.toLocaleString()} (
                {Math.round(ctxPercent)}%)
              </div>
            </div>

            <div className="pi-stats-cell">
              <span className="pi-hint">Avg Decode Speed</span>
              <div className="pi-stats-val">{formatSpeed(speed.avgDecodeTokPerSec)}</div>
            </div>

            <div className="pi-stats-cell">
              <span className="pi-hint">Avg Prefill Speed</span>
              <div className="pi-stats-val">
                {formatSpeed(speed.avgPrefillTokPerSec)}
                {speed.avgTtftMs !== null && (
                  <span className="pi-hint" style={{ marginLeft: 5 }}>
                    ({speed.avgTtftMs >= 1000 ? `${(speed.avgTtftMs / 1000).toFixed(2)}s` : `${Math.round(speed.avgTtftMs)}ms`} TTFT)
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="pi-stats-footer">
            <span className="pi-hint" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Layers size={11} />
              Session totals ({stats?.assistantMessages ?? 0} assistant turns
              {speed.turnsMeasured > 0 ? ` · ${speed.turnsMeasured} timed` : ''})
            </span>
            <button
              type="button"
              className="pi-btn"
              onClick={() => {
                setExpanded(false);
                postToHost({ type: 'compact' });
              }}
              title="Summarize older conversation history to free up context window"
            >
              <FoldVertical size={12} />
              Compact Context
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
