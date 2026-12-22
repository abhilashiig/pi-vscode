import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Puzzle } from 'lucide-react';
import { stripAnsi } from '../lib/telemetry';

export interface ExtensionWidgetEntry {
  lines: string[];
  placement: 'aboveEditor' | 'belowEditor';
}

interface ExtensionBarProps {
  statuses: Record<string, string>;
  widgets: Record<string, ExtensionWidgetEntry>;
}

/**
 * Compact, collapsible Extension Info Bar.
 * Keeps Pi extension statuses (`setStatus`) and widgets (`setWidget`, e.g. review-loop)
 * neatly contained in a single non-intrusive bar above the composer so extension UI
 * never covers chat text or pushes the composer off-screen.
 */
export const ExtensionBar: React.FC<ExtensionBarProps> = ({ statuses, widgets }) => {
  const [expanded, setExpanded] = useState(false);

  const cleanStatuses = useMemo(
    () =>
      Object.entries(statuses)
        .map(([k, v]) => [k, stripAnsi(v).trim()] as const)
        .filter(([, v]) => v.length > 0),
    [statuses],
  );

  const cleanWidgets = useMemo(
    () =>
      Object.entries(widgets)
        .map(([k, w]) => ({
          key: k,
          lines: w.lines.map((l) => stripAnsi(l)).filter((l) => l.trim().length > 0),
        }))
        .filter((w) => w.lines.length > 0),
    [widgets],
  );

  if (cleanStatuses.length === 0 && cleanWidgets.length === 0) {
    return null;
  }

  const hasExpandableDetails =
    cleanWidgets.length > 0 || cleanStatuses.some(([, v]) => v.length > 48);

  const summaryPreview =
    cleanStatuses.length > 0
      ? cleanStatuses.map(([k, v]) => `${k}: ${v}`).join('  ·  ')
      : cleanWidgets[0]?.lines[0] ?? 'Extension active';

  return (
    <div className="pi-ext-bar-wrap">
      {expanded && hasExpandableDetails && (
        <div className="pi-ext-drawer">
          {cleanStatuses.length > 0 && (
            <div className="pi-ext-drawer-section">
              {cleanStatuses.map(([key, text]) => (
                <div key={key} className="pi-ext-status-line">
                  <span className="pi-tag">{key}</span>
                  <span>{text}</span>
                </div>
              ))}
            </div>
          )}
          {cleanWidgets.map((w) => (
            <div key={w.key} className="pi-ext-drawer-section">
              <div className="pi-hint" style={{ marginBottom: 3, fontWeight: 600 }}>
                {w.key}
              </div>
              <pre className="pi-ext-widget-pre">{w.lines.join('\n')}</pre>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        className="pi-ext-bar"
        onClick={() => hasExpandableDetails && setExpanded((v) => !v)}
        style={{ cursor: hasExpandableDetails ? 'pointer' : 'default' }}
        title={hasExpandableDetails ? 'Click to expand or collapse extension details' : summaryPreview}
      >
        <span className="pi-ext-bar-left">
          <Puzzle size={12} style={{ color: 'var(--pi-focus)', flexShrink: 0 }} />
          <span className="pi-ext-bar-summary">{summaryPreview}</span>
          {cleanWidgets.length > 0 && (
            <span className="pi-tag muted">
              {cleanWidgets.length} widget{cleanWidgets.length > 1 ? 's' : ''}
            </span>
          )}
        </span>
        {hasExpandableDetails && (
          <span style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--pi-fg-muted)', flexShrink: 0 }}>
            {expanded ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          </span>
        )}
      </button>
    </div>
  );
};
