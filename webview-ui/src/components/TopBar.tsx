import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  GitFork,
  MessageSquare,
  Plus,
  RefreshCw,
  Settings,
  Trash2,
} from 'lucide-react';
import { PiSessionSummary, postToHost, ResolvedPiRuntime, SessionState } from '../lib/vscode';

interface TopBarProps {
  activeView: 'chat' | 'settings';
  onChangeView: (view: 'chat' | 'settings') => void;
  runtime?: ResolvedPiRuntime;
  runtimeStatus: 'starting' | 'ready' | 'error' | 'stopped';
  state?: SessionState;
  sessions: PiSessionSummary[];
  customTitle?: string;
}

function formatRelativeTime(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onChangeView,
  runtime,
  runtimeStatus,
  state,
  sessions,
  customTitle,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [renameText, setRenameText] = useState('');
  const topbarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!drawerOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (topbarRef.current && !topbarRef.current.contains(e.target as Node)) {
        setDrawerOpen(false);
        setRenaming(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
        setRenaming(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [drawerOpen]);

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        (s.name ?? '').toLowerCase().includes(q) ||
        s.preview.toLowerCase().includes(q) ||
        (s.cwd ?? '').toLowerCase().includes(q),
    );
  }, [sessions, search]);

  const currentLabel = customTitle || state?.sessionName || 'New Pi Session';

  return (
    <div ref={topbarRef} className="pi-topbar" style={{ position: 'relative' }}>
      <div className="pi-topbar-left">
        <span
          className={`pi-status-dot ${runtimeStatus}`}
          title={runtime ? `${runtime.description} (${runtimeStatus})` : runtimeStatus}
        />
        <button
          type="button"
          className="pi-session-trigger"
          onClick={() => {
            if (!drawerOpen) {
              postToHost({ type: 'refreshSessions' });
            }
            setDrawerOpen((v) => !v);
          }}
          title="Switch, rename, fork, or export Pi sessions (shared with Pi CLI)"
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{currentLabel}</span>
          <ChevronDown size={13} style={{ flexShrink: 0, opacity: 0.7 }} />
        </button>
      </div>

      <div className="pi-topbar-right">
        <button
          type="button"
          className="pi-icon-btn"
          title="New Pi Session"
          onClick={() => {
            setDrawerOpen(false);
            onChangeView('chat');
            postToHost({ type: 'newSession' });
          }}
        >
          <Plus size={14} />
        </button>

        <button
          type="button"
          className="pi-icon-btn"
          title="Open Pi Chat in Editor Tab"
          onClick={() => postToHost({ type: 'openInEditorTab' })}
        >
          <ExternalLink size={13} />
        </button>

        <button
          type="button"
          className={`pi-icon-btn ${activeView === 'chat' ? 'active' : ''}`}
          title="Chat View"
          onClick={() => onChangeView('chat')}
        >
          <MessageSquare size={13} />
        </button>

        <button
          type="button"
          className={`pi-icon-btn ${activeView === 'settings' ? 'active' : ''}`}
          title="Pi Settings, Providers, Rules, Extensions & MCP"
          onClick={() => {
            setDrawerOpen(false);
            onChangeView(activeView === 'settings' ? 'chat' : 'settings');
            postToHost({ type: 'refreshConfig' });
          }}
        >
          <Settings size={13} />
        </button>
      </div>

      {drawerOpen && (
        <div className="pi-popover pi-session-popover">
          <div className="pi-popover-header">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <span style={{ fontWeight: 600, fontSize: 12 }}>Sessions (CLI + VS Code)</span>
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  className="pi-icon-btn"
                  title="Fork current session"
                  onClick={() => {
                    setDrawerOpen(false);
                    postToHost({ type: 'forkSession' });
                  }}
                >
                  <GitFork size={12} />
                </button>
                <button
                  type="button"
                  className="pi-icon-btn"
                  title="Clone active branch"
                  onClick={() => {
                    setDrawerOpen(false);
                    postToHost({ type: 'cloneSession' });
                  }}
                >
                  <Copy size={12} />
                </button>
                <button
                  type="button"
                  className="pi-icon-btn"
                  title="Export HTML"
                  onClick={() => {
                    setDrawerOpen(false);
                    postToHost({ type: 'exportHtml' });
                  }}
                >
                  <Download size={12} />
                </button>
                <button
                  type="button"
                  className="pi-icon-btn"
                  title="Restart Pi runtime"
                  onClick={() => {
                    setDrawerOpen(false);
                    postToHost({ type: 'restartRuntime' });
                  }}
                >
                  <RefreshCw size={12} />
                </button>
              </div>
            </div>

            {renaming ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (renameText.trim()) {
                    postToHost({ type: 'renameSession', name: renameText.trim() });
                  }
                  setRenaming(false);
                }}
                style={{ display: 'flex', gap: 4 }}
              >
                <input
                  className="pi-input"
                  autoFocus
                  value={renameText}
                  onChange={(e) => setRenameText(e.target.value)}
                  placeholder="Session name..."
                />
                <button type="submit" className="pi-btn primary">
                  Save
                </button>
              </form>
            ) : (
              <div style={{ display: 'flex', gap: 5 }}>
                <input
                  className="pi-input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search sessions..."
                />
                <button
                  type="button"
                  className="pi-btn"
                  onClick={() => {
                    setRenameText(state?.sessionName ?? '');
                    setRenaming(true);
                  }}
                  title="Rename current session"
                >
                  Rename
                </button>
              </div>
            )}
          </div>

          <div className="pi-session-list">
            {filteredSessions.length === 0 ? (
              <div className="pi-hint" style={{ padding: 12, textAlign: 'center' }}>
                No saved sessions found yet.
              </div>
            ) : (
              filteredSessions.map((sess) => {
                const isActive = state?.sessionFile === sess.filePath || state?.sessionId === sess.id;
                return (
                  <div
                    key={sess.filePath}
                    className={`pi-session-item ${isActive ? 'active' : ''}`}
                    onClick={() => {
                      setDrawerOpen(false);
                      onChangeView('chat');
                      postToHost({ type: 'switchSession', sessionPath: sess.filePath });
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="pi-session-title">{sess.name || sess.preview}</div>
                      <div className="pi-session-meta">
                        <span>{formatRelativeTime(sess.updatedAt)}</span>
                        <span>· {sess.messageCount} msgs</span>
                        {sess.isCurrentWorkspace && <span className="pi-tag ok">workspace</span>}
                      </div>
                    </div>
                    {!isActive && (
                      <button
                        type="button"
                        className="pi-icon-btn"
                        title="Delete session"
                        onClick={(e) => {
                          e.stopPropagation();
                          postToHost({ type: 'deleteSession', sessionPath: sess.filePath });
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div
            style={{
              padding: '6px 10px',
              borderTop: '1px solid var(--pi-border)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: 11,
              color: 'var(--pi-fg-muted)',
            }}
          >
            <span>{runtime ? `${runtime.source} v${runtime.version}` : 'Starting...'}</span>
            <button
              type="button"
              className="pi-icon-btn"
              onClick={() => {
                setDrawerOpen(false);
                postToHost({ type: 'showLogs' });
              }}
            >
              Logs
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
