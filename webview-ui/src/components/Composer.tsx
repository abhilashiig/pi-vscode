import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  CornerDownLeft,
  FilePlus,
  ImagePlus,
  Search,
  Sparkles,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import {
  ImageContent,
  PiModel,
  postToHost,
  SessionState,
  SlashCommandInfo,
  StreamingBehavior,
  ThinkingLevel,
} from '../lib/vscode';

interface BuiltinSlashCommand {
  name: string;
  description: string;
  source: 'builtin';
}

const BUILTIN_SLASH_COMMANDS: BuiltinSlashCommand[] = [
  { name: 'new', description: 'Start a fresh Pi session', source: 'builtin' },
  { name: 'compact', description: 'Compact conversation context (optional focus instructions)', source: 'builtin' },
  { name: 'fork', description: 'Fork from an earlier user message into a new session', source: 'builtin' },
  { name: 'clone', description: 'Clone current active branch into a new session', source: 'builtin' },
  { name: 'export', description: 'Export session transcript to HTML', source: 'builtin' },
  { name: 'reload', description: 'Restart Pi runtime to reload extensions, skills, settings & MCP', source: 'builtin' },
  { name: 'settings', description: 'Open Pi Settings, Providers, Rules & MCP panel', source: 'builtin' },
];

interface ComposerProps {
  value: string;
  onChange: (v: string) => void;
  isStreaming: boolean;
  runtimeReady: boolean;
  state?: SessionState;
  models: PiModel[];
  thinkingLevels: ThinkingLevel[];
  commands: SlashCommandInfo[];
  workspaceFiles: string[];
  queuedSteering: string[];
  queuedFollowUp: string[];
  onSubmitPrompt: (text: string, images: ImageContent[], behavior?: StreamingBehavior) => void;
  onOpenSettings: (tab?: string) => void;
}

export const Composer: React.FC<ComposerProps> = ({
  value,
  onChange,
  isStreaming,
  runtimeReady,
  state,
  models,
  thinkingLevels,
  commands,
  workspaceFiles,
  queuedSteering,
  queuedFollowUp,
  onSubmitPrompt,
  onOpenSettings,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const modelPickerRef = useRef<HTMLDivElement>(null);
  const [images, setImages] = useState<ImageContent[]>([]);
  const [streamMode, setStreamMode] = useState<StreamingBehavior>('steer');
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [collapsedProviders, setCollapsedProviders] = useState<Record<string, boolean>>({});
  const [acIndex, setAcIndex] = useState(0);

  // Close model picker on outside click or Escape
  useEffect(() => {
    if (!modelPickerOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      if (modelPickerRef.current && !modelPickerRef.current.contains(e.target as Node)) {
        setModelPickerOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModelPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [modelPickerOpen]);

  // Auto-resize textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value]);

  const isBashMode = value.startsWith('!');

  // Detect `/` slash command completion at start of input
  const slashQuery = useMemo(() => {
    const match = value.match(/^\/([^\s]*)$/);
    return match ? match[1].toLowerCase() : null;
  }, [value]);

  const slashItems = useMemo(() => {
    if (slashQuery === null) return [];
    const all = [
      ...commands.map((c) => ({
        name: c.name,
        description: c.description || '',
        source: c.source,
      })),
      ...BUILTIN_SLASH_COMMANDS,
    ];
    return all
      .filter(
        (c) =>
          c.name.toLowerCase().includes(slashQuery) ||
          c.description.toLowerCase().includes(slashQuery),
      )
      .slice(0, 14);
  }, [slashQuery, commands]);

  // Detect `@file` mention at end of input
  const mentionQuery = useMemo(() => {
    if (slashQuery !== null) return null;
    const match = value.match(/(?:^|\s)@([^\s]*)$/);
    return match ? match[1] : null;
  }, [value, slashQuery]);

  useEffect(() => {
    if (mentionQuery !== null) {
      postToHost({ type: 'searchFiles', query: mentionQuery });
    }
  }, [mentionQuery]);

  useEffect(() => {
    setAcIndex(0);
  }, [slashQuery, mentionQuery]);

  const groupedModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    const filtered = q
      ? models.filter(
          (m) =>
            m.id.toLowerCase().includes(q) ||
            m.name.toLowerCase().includes(q) ||
            m.provider.toLowerCase().includes(q),
        )
      : models;
    const map = new Map<string, PiModel[]>();
    for (const m of filtered) {
      const list = map.get(m.provider) ?? [];
      list.push(m);
      map.set(m.provider, list);
    }
    return Array.from(map.entries());
  }, [models, modelSearch]);

  // When opening the model picker with multiple providers, expand the active provider by default
  const toggleModelPicker = () => {
    setModelPickerOpen((wasOpen) => {
      const nextOpen = !wasOpen;
      if (nextOpen) {
        const providerIds = Array.from(new Set(models.map((m) => m.provider)));
        if (providerIds.length > 1) {
          const activeProv = state?.model?.provider ?? providerIds[0];
          const nextCollapsed: Record<string, boolean> = {};
          for (const p of providerIds) {
            nextCollapsed[p] = p !== activeProv;
          }
          setCollapsedProviders(nextCollapsed);
        } else {
          setCollapsedProviders({});
        }
      }
      return nextOpen;
    });
  };

  const toggleProviderCollapse = (provider: string) => {
    setCollapsedProviders((prev) => ({ ...prev, [provider]: !prev[provider] }));
  };

  const applySlashSelection = (name: string) => {
    onChange(`/${name} `);
    textareaRef.current?.focus();
  };

  const applyFileSelection = (filePath: string) => {
    const replaced = value.replace(/(^|\s)@([^\s]*)$/, `$1@${filePath} `);
    onChange(replaced);
    textareaRef.current?.focus();
  };

  const handleSend = () => {
    const trimmed = value.trim();
    if (!trimmed && images.length === 0) return;

    // Handle local UI/VS Code built-in slash commands
    if (trimmed === '/new') {
      onChange('');
      postToHost({ type: 'newSession' });
      return;
    }
    if (trimmed.startsWith('/compact')) {
      const instructions = trimmed.slice('/compact'.length).trim();
      onChange('');
      postToHost({ type: 'compact', customInstructions: instructions || undefined });
      return;
    }
    if (trimmed === '/fork') {
      onChange('');
      postToHost({ type: 'forkSession' });
      return;
    }
    if (trimmed === '/clone') {
      onChange('');
      postToHost({ type: 'cloneSession' });
      return;
    }
    if (trimmed === '/export') {
      onChange('');
      postToHost({ type: 'exportHtml' });
      return;
    }
    if (trimmed === '/reload') {
      onChange('');
      postToHost({ type: 'restartRuntime' });
      return;
    }
    if (trimmed === '/settings') {
      onChange('');
      onOpenSettings('providers');
      return;
    }

    // Direct bash execution (!cmd or !!cmd to exclude from context)
    if (trimmed.startsWith('!')) {
      const excludeFromContext = trimmed.startsWith('!!');
      const command = trimmed.slice(excludeFromContext ? 2 : 1).trim();
      if (!command) return;
      onChange('');
      postToHost({ type: 'runBash', command, excludeFromContext });
      return;
    }

    const behavior = isStreaming ? streamMode : undefined;
    onSubmitPrompt(trimmed, images, behavior);
    onChange('');
    setImages([]);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const activeAcCount =
      slashItems.length > 0 ? slashItems.length : mentionQuery !== null ? workspaceFiles.length : 0;

    if (activeAcCount > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setAcIndex((i) => (i + 1) % activeAcCount);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setAcIndex((i) => (i - 1 + activeAcCount) % activeAcCount);
        return;
      }
      if ((e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) && activeAcCount > 0) {
        e.preventDefault();
        if (slashItems.length > 0) {
          applySlashSelection(slashItems[acIndex]?.name ?? slashItems[0].name);
        } else if (workspaceFiles.length > 0) {
          applyFileSelection(workspaceFiles[acIndex] ?? workspaceFiles[0]);
        }
        return;
      }
      if (e.key === 'Escape') {
        onChange(value + ' ');
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList) return;
    Array.from(fileList).forEach((file) => {
      if (!file.type.startsWith('image/')) return;
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        setImages((prev) => [...prev, { type: 'image', data: base64, mimeType: file.type }]);
      };
      reader.readAsDataURL(file);
    });
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          const reader = new FileReader();
          reader.onload = () => {
            const result = String(reader.result || '');
            const base64 = result.includes(',') ? result.split(',')[1] : result;
            setImages((prev) => [...prev, { type: 'image', data: base64, mimeType: file.type }]);
          };
          reader.readAsDataURL(file);
        }
      }
    }
  };

  const cycleThinking = () => {
    if (!thinkingLevels.length) return;
    const current = state?.thinkingLevel ?? 'off';
    const idx = thinkingLevels.indexOf(current);
    const next = thinkingLevels[(idx + 1) % thinkingLevels.length];
    postToHost({ type: 'setThinkingLevel', level: next });
  };

  const totalQueued = queuedSteering.length + queuedFollowUp.length;

  return (
    <div className="pi-composer-wrap">
      {/* Queued messages bar */}
      {totalQueued > 0 && (
        <div className="pi-banner" style={{ marginBottom: 6, padding: '5px 8px' }}>
          <span style={{ fontSize: 11.5 }}>
            Queued: {queuedSteering.length > 0 ? `${queuedSteering.length} steer` : ''}
            {queuedSteering.length > 0 && queuedFollowUp.length > 0 ? ', ' : ''}
            {queuedFollowUp.length > 0 ? `${queuedFollowUp.length} follow-up` : ''}
          </span>
          <button type="button" className="pi-code-btn" onClick={() => postToHost({ type: 'clearQueue' })}>
            Clear queue
          </button>
        </div>
      )}

      {/* Slash Command Autocomplete Popover */}
      {slashItems.length > 0 && (
        <div className="pi-popover pi-ac-popover">
          {slashItems.map((item, idx) => (
            <div
              key={`${item.source}-${item.name}`}
              className={`pi-ac-item ${idx === acIndex ? 'selected' : ''}`}
              onClick={() => applySlashSelection(item.name)}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="pi-ac-name">/{item.name}</div>
                {item.description && <div className="pi-ac-desc">{item.description}</div>}
              </div>
              <span className={`pi-tag ${item.source === 'extension' ? 'ok' : item.source === 'skill' ? 'warn' : 'muted'}`}>
                {item.source}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* @ File Mention Autocomplete Popover */}
      {mentionQuery !== null && workspaceFiles.length > 0 && (
        <div className="pi-popover pi-ac-popover">
          {workspaceFiles.map((file, idx) => (
            <div
              key={file}
              className={`pi-ac-item ${idx === acIndex ? 'selected' : ''}`}
              onClick={() => applyFileSelection(file)}
            >
              <span className="pi-ac-name">@{file}</span>
            </div>
          ))}
        </div>
      )}

      {/* Model Picker Popover */}
      {modelPickerOpen && (
        <div ref={modelPickerRef} className="pi-popover pi-model-popover">
          <div className="pi-popover-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Search size={13} style={{ color: 'var(--pi-fg-muted)' }} />
              <input
                className="pi-input"
                autoFocus
                value={modelSearch}
                onChange={(e) => setModelSearch(e.target.value)}
                placeholder="Search models or providers..."
              />
              <button type="button" className="pi-icon-btn" onClick={() => setModelPickerOpen(false)}>
                <X size={13} />
              </button>
            </div>
          </div>
          <div className="pi-model-list">
            {groupedModels.length === 0 ? (
              <div style={{ padding: 12, textAlign: 'center' }}>
                <div className="pi-hint" style={{ marginBottom: 8 }}>
                  No models configured yet. Add an API key or sign in to a provider.
                </div>
                <button
                  type="button"
                  className="pi-btn primary"
                  onClick={() => {
                    setModelPickerOpen(false);
                    onOpenSettings('providers');
                  }}
                >
                  Configure Providers
                </button>
              </div>
            ) : (
              groupedModels.map(([provider, list]) => {
                const isSearching = modelSearch.trim().length > 0;
                const isCollapsed = !isSearching && Boolean(collapsedProviders[provider]);
                const hasActiveModel = state?.model?.provider === provider;
                return (
                  <div key={provider} className={`pi-model-group ${hasActiveModel ? 'has-active' : ''}`}>
                    <button
                      type="button"
                      className="pi-model-group-header"
                      onClick={() => toggleProviderCollapse(provider)}
                    >
                      <span className="pi-model-group-left">
                        {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                        {hasActiveModel && <span className="pi-status-dot ready" />}
                        <span className="pi-model-group-name">{provider}</span>
                      </span>
                      <span className="pi-tag muted">{list.length}</span>
                    </button>
                    {!isCollapsed && (
                      <div className="pi-model-group-items">
                        {list.map((m) => {
                          const active = state?.model?.provider === m.provider && state?.model?.id === m.id;
                          return (
                            <div
                              key={`${m.provider}/${m.id}`}
                              className={`pi-ac-item ${active ? 'selected' : ''}`}
                              onClick={() => {
                                setModelPickerOpen(false);
                                postToHost({ type: 'setModel', provider: m.provider, modelId: m.id });
                              }}
                            >
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div className="pi-ac-name" style={{ fontWeight: active ? 700 : 500 }}>
                                  {m.name || m.id}
                                </div>
                                <div className="pi-ac-desc">
                                  {m.id}
                                  {m.contextWindow ? ` · ${Math.round(m.contextWindow / 1000)}k ctx` : ''}
                                </div>
                              </div>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                                {m.reasoning && <span className="pi-tag">think</span>}
                                {active && <Check size={13} style={{ color: 'var(--pi-ok)' }} />}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      <div className={`pi-composer-box ${isBashMode ? 'bash-mode' : ''}`}>
        {images.length > 0 && (
          <div className="pi-composer-attachments">
            {images.map((img, i) => (
              <div key={i} className="pi-attach-thumb">
                <img src={`data:${img.mimeType};base64,${img.data}`} alt="attachment" />
                <button
                  type="button"
                  className="pi-attach-remove"
                  onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        <textarea
          ref={textareaRef}
          className="pi-composer-textarea"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder={
            isBashMode
              ? 'Bash mode: press Enter to execute shell command (! = include in context, !! = exclude)'
              : isStreaming
                ? `Agent running — type to ${streamMode === 'steer' ? 'steer after current tool' : 'queue follow-up'}...`
                : 'Ask Pi anything · / for extension commands & skills · @ for files · ! for bash'
          }
          rows={2}
        />

        <div className="pi-composer-toolbar">
          <div className="pi-composer-left">
            <button
              type="button"
              className="pi-pill"
              onClick={toggleModelPicker}
              title="Switch Pi model"
            >
              <Sparkles size={11} />
              <span>{state?.model ? state.model.id : 'Select model'}</span>
            </button>

            <button
              type="button"
              className="pi-pill"
              onClick={cycleThinking}
              title={`Thinking level: ${state?.thinkingLevel ?? 'off'} (click to cycle)`}
            >
              <Brain size={11} />
              <span>{state?.thinkingLevel ?? 'off'}</span>
            </button>
          </div>

          <div className="pi-composer-right">
            <button
              type="button"
              className="pi-icon-btn"
              title="Attach active file (@file)"
              onClick={() => postToHost({ type: 'attachCurrentFile' })}
            >
              <FilePlus size={13} />
            </button>
            <button
              type="button"
              className="pi-icon-btn"
              title="Attach editor selection"
              onClick={() => postToHost({ type: 'attachSelection' })}
            >
              <Code2 size={13} />
            </button>
            <button
              type="button"
              className="pi-icon-btn"
              title="Attach image (or paste into composer)"
              onClick={() => fileInputRef.current?.click()}
            >
              <ImagePlus size={13} />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => {
                handleFilesSelected(e.target.files);
                e.target.value = '';
              }}
            />

            {isStreaming && (
              <>
                <button
                  type="button"
                  className="pi-pill"
                  onClick={() => setStreamMode((m) => (m === 'steer' ? 'followUp' : 'steer'))}
                  title="Toggle message queue mode while streaming"
                >
                  {streamMode === 'steer' ? 'Steer' : 'Follow-up'}
                </button>
                <button
                  type="button"
                  className="pi-send-btn stop"
                  onClick={() => postToHost({ type: 'abort' })}
                  title="Abort current run"
                >
                  <Square size={11} />
                  Stop
                </button>
              </>
            )}

            {(!isStreaming || value.trim().length > 0) && (
              <button
                type="button"
                className="pi-send-btn"
                disabled={!runtimeReady || (!value.trim() && images.length === 0)}
                onClick={handleSend}
                title={isBashMode ? 'Run shell command' : 'Send (Enter)'}
              >
                {isBashMode ? <Terminal size={12} /> : <CornerDownLeft size={12} />}
                <span>{isBashMode ? 'Run' : isStreaming ? (streamMode === 'steer' ? 'Steer' : 'Queue') : 'Send'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
