import React, { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode2,
  Loader2,
  Terminal,
  Wrench,
  XCircle,
} from 'lucide-react';
import { postToHost } from '../lib/vscode';

export interface ToolExecutionView {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'running' | 'done' | 'error';
  outputText?: string;
  durationMs?: number;
}

function getPreview(name: string, args: Record<string, unknown>): string {
  if (typeof args.path === 'string') {
    return args.path;
  }
  if (typeof args.file_path === 'string') {
    return args.file_path;
  }
  if (typeof args.command === 'string') {
    return args.command;
  }
  if (typeof args.pattern === 'string') {
    return args.pattern;
  }
  const entries = Object.entries(args);
  if (entries.length === 0) {
    return '';
  }
  return entries
    .slice(0, 2)
    .map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`)
    .join(' ');
}

function getFilePathArg(args: Record<string, unknown>): string | undefined {
  if (typeof args.path === 'string') {
    return args.path;
  }
  if (typeof args.file_path === 'string') {
    return args.file_path;
  }
  return undefined;
}

export const ToolCallCard: React.FC<{ tool: ToolExecutionView }> = ({ tool }) => {
  const [expanded, setExpanded] = useState(tool.status === 'error');
  const preview = getPreview(tool.name, tool.args);
  const filePath = getFilePathArg(tool.args);
  const isEdit = tool.name === 'edit' && typeof tool.args.oldText === 'string' && typeof tool.args.newText === 'string';
  const isBash = tool.name === 'bash' || tool.name === 'powershell';

  const icon = isBash ? <Terminal size={13} /> : filePath ? <FileCode2 size={13} /> : <Wrench size={13} />;

  return (
    <div className={`pi-tool-card ${tool.status === 'error' ? 'error' : ''}`}>
      <button type="button" className="pi-tool-header" onClick={() => setExpanded((v) => !v)}>
        <span className="pi-tool-title-left">
          {tool.status === 'running' ? (
            <Loader2 size={13} className="pi-spin" style={{ color: 'var(--pi-warn)', flexShrink: 0 }} />
          ) : tool.status === 'error' ? (
            <XCircle size={13} style={{ color: 'var(--pi-err)', flexShrink: 0 }} />
          ) : (
            <CheckCircle2 size={13} style={{ color: 'var(--pi-ok)', flexShrink: 0 }} />
          )}
          {icon}
          <span className="pi-tool-name">{tool.name}</span>
          {preview && <span className="pi-tool-arg-preview">{preview}</span>}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          {tool.durationMs !== undefined && (
            <span className="pi-hint">{tool.durationMs < 1000 ? `${tool.durationMs}ms` : `${(tool.durationMs / 1000).toFixed(1)}s`}</span>
          )}
          {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </span>
      </button>

      {expanded && (
        <div className="pi-tool-body">
          {filePath && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="pi-code-btn"
                onClick={() => postToHost({ type: 'openFile', path: filePath })}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <ExternalLink size={11} />
                Open {filePath}
              </button>
            </div>
          )}

          {isEdit ? (
            <pre className="pi-tool-pre">
              {String(tool.args.oldText)
                .split('\n')
                .map((line, idx) => (
                  <span key={`d-${idx}`} className="pi-diff-del">
                    - {line}
                  </span>
                ))}
              {String(tool.args.newText)
                .split('\n')
                .map((line, idx) => (
                  <span key={`a-${idx}`} className="pi-diff-add">
                    + {line}
                  </span>
                ))}
            </pre>
          ) : isBash && typeof tool.args.command === 'string' ? (
            <div>
              <div className="pi-hint" style={{ marginBottom: 3 }}>
                Command
              </div>
              <pre className="pi-tool-pre">$ {tool.args.command}</pre>
            </div>
          ) : (
            <div>
              <div className="pi-hint" style={{ marginBottom: 3 }}>
                Arguments
              </div>
              <pre className="pi-tool-pre">{JSON.stringify(tool.args, null, 2)}</pre>
            </div>
          )}

          {tool.outputText !== undefined && (
            <div>
              <div className="pi-hint" style={{ marginBottom: 3 }}>
                {tool.status === 'running' ? 'Output (streaming...)' : 'Output'}
              </div>
              <pre className="pi-tool-pre">
                {tool.outputText.length > 6000
                  ? `${tool.outputText.slice(0, 6000)}\n... (${tool.outputText.length - 6000} more chars truncated in preview)`
                  : tool.outputText || '(empty output)'}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
