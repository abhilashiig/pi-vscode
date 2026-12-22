import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowDown, Check, ChevronRight, Copy, Pencil, RefreshCw, Sparkles, Terminal } from 'lucide-react';
import { Composer } from './components/Composer';
import { ExtensionBar, ExtensionWidgetEntry } from './components/ExtensionBar';
import { ExtensionUiCard } from './components/ExtensionUiCard';
import { SessionStatsBar } from './components/SessionStatsBar';
import { SettingsView } from './components/SettingsView';
import { ThinkingBlock } from './components/ThinkingBlock';
import { ToolCallCard, ToolExecutionView } from './components/ToolCallCard';
import { TopBar } from './components/TopBar';
import { renderMarkdown } from './lib/markdown';
import {
  createEmptySpeedStats,
  recordTurnSample,
  SessionSpeedStats,
} from './lib/telemetry';
import {
  AgentMessage,
  AssistantContentBlock,
  AssistantMessage,
  BashExecutionMessage,
  CompactionSummaryMessage,
  ExtensionUiDialogRequest,
  HostToWebviewMessage,
  ImageContent,
  PiConfigSnapshot,
  PiModel,
  PiSessionEvent,
  PiSessionSummary,
  postToHost,
  ResolvedPiRuntime,
  SessionState,
  SessionStats,
  SlashCommandInfo,
  StreamingBehavior,
  ThinkingLevel,
  ToolResultMessage,
  UserMessage,
} from './lib/vscode';

interface StreamingDraft {
  blocks: Array<
    | { type: 'text'; text: string }
    | { type: 'thinking'; thinking: string; streaming?: boolean }
    | { type: 'toolCall'; id: string; name: string; argsJson: string; args: Record<string, unknown> }
  >;
}

interface ToastItem {
  id: string;
  level: 'info' | 'warning' | 'error';
  message: string;
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((c) => c && typeof c === 'object' && (c as { type?: string }).type === 'text')
      .map((c) => String((c as { text?: string }).text ?? ''))
      .join('\n');
  }
  return '';
}

function extractImagesFromContent(content: unknown): ImageContent[] {
  if (!Array.isArray(content)) return [];
  return content.filter((c): c is ImageContent => Boolean(c && typeof c === 'object' && c.type === 'image'));
}

export default function App() {
  const [activeView, setActiveView] = useState<'chat' | 'settings'>('chat');
  const [settingsTab, setSettingsTab] = useState<string>('providers');
  const [runtime, setRuntime] = useState<ResolvedPiRuntime | undefined>();
  const [runtimeStatus, setRuntimeStatus] = useState<'starting' | 'ready' | 'error' | 'stopped'>('starting');
  const [runtimeError, setRuntimeError] = useState<string | undefined>();
  const [state, setState] = useState<SessionState | undefined>();
  const [stats, setStats] = useState<SessionStats | undefined>();
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [models, setModels] = useState<PiModel[]>([]);
  const [thinkingLevels, setThinkingLevels] = useState<ThinkingLevel[]>(['off']);
  const [commands, setCommands] = useState<SlashCommandInfo[]>([]);
  const [sessions, setSessions] = useState<PiSessionSummary[]>([]);
  const [config, setConfig] = useState<PiConfigSnapshot | undefined>();
  const [workspaceFiles, setWorkspaceFiles] = useState<string[]>([]);

  // Live streaming & interactive state
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingDraft, setStreamingDraft] = useState<StreamingDraft | null>(null);
  const [liveTools, setLiveTools] = useState<Record<string, ToolExecutionView>>({});
  const [queuedSteering, setQueuedSteering] = useState<string[]>([]);
  const [queuedFollowUp, setQueuedFollowUp] = useState<string[]>([]);
  const [retryBanner, setRetryBanner] = useState<string | null>(null);
  const [compactingBanner, setCompactingBanner] = useState(false);
  const [liveBashOutput, setLiveBashOutput] = useState<string | null>(null);

  // Extension UI state
  const [activeDialog, setActiveDialog] = useState<ExtensionUiDialogRequest | null>(null);
  const [extStatuses, setExtStatuses] = useState<Record<string, string>>({});
  const [extWidgets, setExtWidgets] = useState<Record<string, ExtensionWidgetEntry>>({});
  const [customTitle, setCustomTitle] = useState<string | undefined>();

  // Session-wide average speed telemetry (prefill & decode tok/s across entire session)
  const [speedStats, setSpeedStats] = useState<SessionSpeedStats>(() => createEmptySpeedStats());
  const activeSessionKeyRef = useRef<string | undefined>(undefined);
  const turnTimingRef = useRef<{ requestStartedAt: number | null; firstTokenAt: number | null }>({
    requestStartedAt: null,
    firstTokenAt: null,
  });

  // Composer & CLI action outputs & toasts
  const [composerValue, setComposerValue] = useState('');
  const [copiedMsgKey, setCopiedMsgKey] = useState<string | null>(null);
  const [cliOutputs, setCliOutputs] = useState<Record<string, { success: boolean; output: string }>>({});
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const isAtBottomRef = useRef(true);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);

  const scrollToBottom = useCallback((smooth = false) => {
    const el = messagesContainerRef.current;
    if (!el) return;
    isAtBottomRef.current = true;
    setShowScrollToBottom(false);
    if (smooth) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  const handleMessagesScroll = useCallback(() => {
    const el = messagesContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distanceFromBottom <= 40;
    isAtBottomRef.current = atBottom;
    setShowScrollToBottom(!atBottom);
  }, []);

  const handleMessagesWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    const el = messagesContainerRef.current;
    if (e.deltaY < 0 && el && el.scrollHeight > el.clientHeight + 20) {
      // User actively scrolled up — disengage auto-scroll immediately so streaming never fights them
      isAtBottomRef.current = false;
      setShowScrollToBottom(true);
    }
  }, []);

  const pushToast = useCallback((level: 'info' | 'warning' | 'error', message: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { id, level, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const handlePiEvent = useCallback(
    (event: PiSessionEvent) => {
      switch (event.type) {
        case 'agent_start':
          setIsStreaming(true);
          setRetryBanner(null);
          break;

        case 'agent_settled':
          setIsStreaming(false);
          setStreamingDraft(null);
          setRetryBanner(null);
          setLiveBashOutput(null);
          turnTimingRef.current = { requestStartedAt: null, firstTokenAt: null };
          break;

        case 'turn_start':
          // Pi emits turn_start right before streamAssistantResponse sends the HTTP request.
          turnTimingRef.current = { requestStartedAt: performance.now(), firstTokenAt: null };
          break;

        case 'message_start': {
          const msg = (event as Extract<PiSessionEvent, { type: 'message_start' }>).message;
          if (msg.role === 'user') {
            setMessages((prev) => [...prev, msg]);
          } else if (msg.role === 'assistant') {
            // Do NOT overwrite requestStartedAt here — Pi emits message_start only after
            // HTTP 200 headers arrive (after server-side prefill on vLLM/llama.cpp).
            if (turnTimingRef.current.requestStartedAt === null) {
              turnTimingRef.current = { requestStartedAt: performance.now(), firstTokenAt: null };
            }
            setStreamingDraft({ blocks: [] });
          }
          break;
        }

        case 'message_update': {
          const ev = (event as Extract<PiSessionEvent, { type: 'message_update' }>).assistantMessageEvent;
          if (
            turnTimingRef.current.requestStartedAt !== null &&
            turnTimingRef.current.firstTokenAt === null &&
            (ev.type === 'text_delta' || ev.type === 'thinking_delta' || ev.type === 'toolcall_delta')
          ) {
            turnTimingRef.current.firstTokenAt = performance.now();
          }
          setStreamingDraft((prev) => {
            const blocks = prev ? [...prev.blocks] : [];
            const ensureSlot = (idx: number, fallback: StreamingDraft['blocks'][number]) => {
              while (blocks.length <= idx) {
                blocks.push({ type: 'text', text: '' });
              }
              if (!blocks[idx] || blocks[idx].type !== fallback.type) {
                blocks[idx] = fallback;
              }
            };

            if (ev.type === 'text_start') {
              ensureSlot(ev.contentIndex, { type: 'text', text: '' });
            } else if (ev.type === 'text_delta') {
              ensureSlot(ev.contentIndex, { type: 'text', text: '' });
              const blk = blocks[ev.contentIndex];
              if (blk.type === 'text') {
                blocks[ev.contentIndex] = { type: 'text', text: blk.text + ev.delta };
              }
            } else if (ev.type === 'text_end') {
              ensureSlot(ev.contentIndex, { type: 'text', text: ev.content });
              blocks[ev.contentIndex] = { type: 'text', text: ev.content };
            } else if (ev.type === 'thinking_start') {
              ensureSlot(ev.contentIndex, { type: 'thinking', thinking: '', streaming: true });
            } else if (ev.type === 'thinking_delta') {
              ensureSlot(ev.contentIndex, { type: 'thinking', thinking: '', streaming: true });
              const blk = blocks[ev.contentIndex];
              if (blk.type === 'thinking') {
                blocks[ev.contentIndex] = { type: 'thinking', thinking: blk.thinking + ev.delta, streaming: true };
              }
            } else if (ev.type === 'thinking_end') {
              ensureSlot(ev.contentIndex, { type: 'thinking', thinking: ev.content, streaming: false });
              blocks[ev.contentIndex] = { type: 'thinking', thinking: ev.content, streaming: false };
            } else if (ev.type === 'toolcall_start') {
              ensureSlot(ev.contentIndex, {
                type: 'toolCall',
                id: ev.id,
                name: ev.toolName,
                argsJson: '',
                args: {},
              });
            } else if (ev.type === 'toolcall_delta') {
              const blk = blocks[ev.contentIndex];
              if (blk && blk.type === 'toolCall') {
                blocks[ev.contentIndex] = { ...blk, argsJson: blk.argsJson + ev.delta };
              }
            } else if (ev.type === 'toolcall_end') {
              blocks[ev.contentIndex] = {
                type: 'toolCall',
                id: ev.toolCall.id,
                name: ev.toolCall.name,
                argsJson: JSON.stringify(ev.toolCall.arguments ?? {}),
                args: ev.toolCall.arguments ?? {},
              };
            }
            return { blocks };
          });
          break;
        }

        case 'message_end': {
          const msg = (event as Extract<PiSessionEvent, { type: 'message_end' }>).message;
          if (msg.role === 'user' || msg.role === 'system') {
            // Pin request start right as Pi finishes emitting user/system messages and begins the LLM call.
            turnTimingRef.current = { requestStartedAt: performance.now(), firstTokenAt: null };
          } else if (msg.role === 'assistant') {
            const assistantMsg = msg as AssistantMessage;
            const now = performance.now();
            const { requestStartedAt, firstTokenAt } = turnTimingRef.current;
            turnTimingRef.current = { requestStartedAt: null, firstTokenAt: null };

            if (requestStartedAt !== null && assistantMsg.usage) {
              const ttftMs =
                firstTokenAt !== null
                  ? Math.max(0, firstTokenAt - requestStartedAt)
                  : Math.max(0, now - requestStartedAt);
              const decodeMs = firstTokenAt !== null ? Math.max(0, now - firstTokenAt) : 0;
              // Excludes cacheRead (KV-cache hits) — counts newly prefilled uncached + cache-write tokens.
              const prefillTokens =
                (assistantMsg.usage.input ?? 0) + (assistantMsg.usage.cacheWrite ?? 0);
              const decodeTokens = assistantMsg.usage.output ?? 0;

              setSpeedStats((prev) =>
                recordTurnSample(prev, {
                  prefillTokens,
                  prefillDurationMs: ttftMs,
                  decodeTokens,
                  decodeDurationMs: decodeMs,
                  ttftMs,
                }),
              );
            }

            setStreamingDraft(null);
            setMessages((prev) => [...prev, msg]);
          } else if (msg.role === 'toolResult') {
            setMessages((prev) => [...prev, msg]);
          }
          break;
        }

        case 'tool_execution_start': {
          const ev = event as Extract<PiSessionEvent, { type: 'tool_execution_start' }>;
          setLiveTools((prev) => ({
            ...prev,
            [ev.toolCallId]: {
              id: ev.toolCallId,
              name: ev.toolName,
              args: ev.args ?? {},
              status: 'running',
            },
          }));
          break;
        }

        case 'tool_execution_update': {
          const ev = event as Extract<PiSessionEvent, { type: 'tool_execution_update' }>;
          const partialText = extractTextFromContent(ev.partialResult?.content);
          setLiveTools((prev) => ({
            ...prev,
            [ev.toolCallId]: {
              ...(prev[ev.toolCallId] ?? { id: ev.toolCallId, name: ev.toolName, args: ev.args ?? {} }),
              status: 'running',
              outputText: partialText,
            },
          }));
          break;
        }

        case 'tool_execution_end': {
          const ev = event as Extract<PiSessionEvent, { type: 'tool_execution_end' }>;
          const resultText = extractTextFromContent(ev.result?.content);
          setLiveTools((prev) => ({
            ...prev,
            [ev.toolCallId]: {
              ...(prev[ev.toolCallId] ?? { id: ev.toolCallId, name: ev.toolName, args: {} }),
              status: ev.isError ? 'error' : 'done',
              outputText: resultText,
              durationMs: ev.durationMs,
            },
          }));
          break;
        }

        case 'queue_update': {
          const ev = event as Extract<PiSessionEvent, { type: 'queue_update' }>;
          setQueuedSteering(ev.steering ?? []);
          setQueuedFollowUp(ev.followUp ?? []);
          break;
        }

        case 'compaction_start':
          setCompactingBanner(true);
          break;

        case 'compaction_end':
          setCompactingBanner(false);
          break;

        case 'auto_retry_start': {
          const ev = event as Extract<PiSessionEvent, { type: 'auto_retry_start' }>;
          turnTimingRef.current = { requestStartedAt: null, firstTokenAt: null };
          setRetryBanner(`Retrying (${ev.attempt}/${ev.maxAttempts}) in ${Math.round(ev.delayMs / 1000)}s: ${ev.errorMessage}`);
          break;
        }

        case 'auto_retry_end': {
          const ev = event as Extract<PiSessionEvent, { type: 'auto_retry_end' }>;
          setRetryBanner(null);
          if (!ev.success && ev.finalError) {
            pushToast('error', `Retry failed: ${ev.finalError}`);
          }
          break;
        }

        case 'bash_execution_update': {
          const ev = event as Extract<PiSessionEvent, { type: 'bash_execution_update' }>;
          setLiveBashOutput((prev) => (prev ?? '') + ev.delta);
          break;
        }

        case 'extension_error': {
          const ev = event as Extract<PiSessionEvent, { type: 'extension_error' }>;
          pushToast('error', `Extension error (${ev.event}): ${ev.error}`);
          break;
        }
      }
    },
    [pushToast],
  );

  // Listen to messages from VS Code Extension Host
  useEffect(() => {
    const onMessage = (ev: MessageEvent<HostToWebviewMessage>) => {
      const msg = ev.data;
      if (!msg || typeof msg !== 'object') return;

      switch (msg.type) {
        case 'init': {
          const nextSessKey = msg.state?.sessionId || msg.state?.sessionFile;
          if (activeSessionKeyRef.current !== nextSessKey) {
            activeSessionKeyRef.current = nextSessKey;
            setSpeedStats(createEmptySpeedStats());
          }
          setRuntime(msg.runtime);
          setRuntimeStatus(msg.runtimeStatus);
          setRuntimeError(msg.runtimeError);
          setState(msg.state);
          setIsStreaming(Boolean(msg.state?.isStreaming));
          setMessages(msg.messages ?? []);
          setModels(msg.models ?? []);
          setThinkingLevels(msg.thinkingLevels ?? ['off']);
          setCommands(msg.commands ?? []);
          setStats(msg.stats);
          setSessions(msg.sessions ?? []);
          setConfig(msg.config);
          setActiveView(msg.activeView ?? 'chat');
          if (msg.settingsTab) setSettingsTab(msg.settingsTab);
          break;
        }

        case 'runtimeStatus':
          setRuntimeStatus(msg.status);
          if (msg.runtime) setRuntime(msg.runtime);
          setRuntimeError(msg.error);
          break;

        case 'stateUpdate': {
          const nextSessKey = msg.state?.sessionId || msg.state?.sessionFile;
          if (
            activeSessionKeyRef.current &&
            nextSessKey &&
            activeSessionKeyRef.current !== nextSessKey
          ) {
            activeSessionKeyRef.current = nextSessKey;
            setSpeedStats(createEmptySpeedStats());
          } else if (!activeSessionKeyRef.current && nextSessKey) {
            activeSessionKeyRef.current = nextSessKey;
          }
          setState(msg.state);
          setIsStreaming(Boolean(msg.state?.isStreaming));
          setThinkingLevels(msg.thinkingLevels ?? ['off']);
          setStats(msg.stats);
          break;
        }

        case 'messagesSync':
          setMessages(msg.messages ?? []);
          setLiveBashOutput(null);
          break;

        case 'piEvent':
          handlePiEvent(msg.event);
          break;

        case 'commandsUpdate':
          setCommands(msg.commands ?? []);
          break;

        case 'modelsUpdate':
          setModels(msg.models ?? []);
          break;

        case 'sessionsUpdate':
          setSessions(msg.sessions ?? []);
          break;

        case 'configUpdate':
          setConfig(msg.config);
          break;

        case 'workspaceFiles':
          setWorkspaceFiles(msg.files ?? []);
          break;

        case 'extensionUiDialog':
          setActiveDialog(msg.request);
          break;

        case 'extensionUiNotification': {
          const req = msg.request;
          if (req.method === 'notify') {
            pushToast(req.notifyType ?? 'info', req.message);
          } else if (req.method === 'setStatus') {
            setExtStatuses((prev) => {
              const next = { ...prev };
              if (!req.statusText) {
                delete next[req.statusKey];
              } else {
                next[req.statusKey] = req.statusText;
              }
              return next;
            });
          } else if (req.method === 'setWidget') {
            setExtWidgets((prev) => {
              const next = { ...prev };
              if (!req.widgetLines || req.widgetLines.length === 0) {
                delete next[req.widgetKey];
              } else {
                next[req.widgetKey] = {
                  lines: req.widgetLines,
                  placement: req.widgetPlacement ?? 'aboveEditor',
                };
              }
              return next;
            });
          } else if (req.method === 'setTitle') {
            setCustomTitle(req.title);
          } else if (req.method === 'set_editor_text') {
            setComposerValue(req.text);
          }
          break;
        }

        case 'injectContext':
          setActiveView('chat');
          if (msg.autoSend) {
            postToHost({ type: 'sendPrompt', message: msg.text });
          } else {
            setComposerValue((prev) => (prev ? `${prev}\n${msg.text}` : msg.text));
          }
          break;

        case 'setComposerText':
          setActiveView('chat');
          setComposerValue(msg.text);
          break;

        case 'navigateView':
          setActiveView(msg.view);
          if (msg.settingsTab) setSettingsTab(msg.settingsTab);
          break;

        case 'cliActionResult':
          setCliOutputs((prev) => ({
            ...prev,
            [msg.actionId]: { success: msg.success, output: msg.output },
          }));
          break;

        case 'toast':
          pushToast(msg.level, msg.message);
          break;
      }
    };

    window.addEventListener('message', onMessage);
    postToHost({ type: 'ready' });
    return () => window.removeEventListener('message', onMessage);
  }, [handlePiEvent, pushToast]);

  // Stick-to-bottom auto-scroll ONLY when the user has not scrolled up
  useEffect(() => {
    if (activeView !== 'chat' || !isAtBottomRef.current) {
      return;
    }
    const el = messagesContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, streamingDraft, liveBashOutput, activeDialog, activeView]);

  // Build map of toolResult messages by toolCallId so historical tool calls render with results
  const toolResultById = useMemo(() => {
    const map = new Map<string, ToolResultMessage>();
    for (const msg of messages) {
      if (msg.role === 'toolResult') {
        const tr = msg as ToolResultMessage;
        map.set(tr.toolCallId, tr);
      }
    }
    return map;
  }, [messages]);

  // Click delegation for markdown code buttons (Copy / Insert) and clickable file paths
  const handleTranscriptClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const btn = target.closest<HTMLButtonElement>('button[data-action]');
    if (btn) {
      const action = btn.dataset.action;
      const code = decodeURIComponent(btn.dataset.code || '');
      if (action === 'copy') {
        void navigator.clipboard.writeText(code);
        btn.textContent = 'Copied!';
        setTimeout(() => {
          btn.textContent = 'Copy';
        }, 1200);
      } else if (action === 'insert') {
        postToHost({ type: 'insertCode', code });
      }
      return;
    }

    const fileLink = target.closest<HTMLElement>('[data-open-file]');
    if (fileLink) {
      const filePath = fileLink.dataset.openFile;
      const line = fileLink.dataset.openLine ? Number(fileLink.dataset.openLine) : undefined;
      if (filePath) {
        postToHost({ type: 'openFile', path: filePath, line });
      }
    }
  };

  const handleSubmitPrompt = (text: string, imgs: ImageContent[], behavior?: StreamingBehavior) => {
    isAtBottomRef.current = true;
    setShowScrollToBottom(false);
    postToHost({
      type: 'sendPrompt',
      message: text,
      images: imgs.length ? imgs : undefined,
      streamingBehavior: behavior,
    });
  };

  const copyMessageText = useCallback((key: string, text: string) => {
    if (!text) return;
    void navigator.clipboard.writeText(text);
    setCopiedMsgKey(key);
    setTimeout(() => {
      setCopiedMsgKey((curr) => (curr === key ? null : curr));
    }, 1500);
  }, []);

  const visibleMessages = useMemo(
    () =>
      messages.filter(
        (m) =>
          m.role === 'user' ||
          m.role === 'assistant' ||
          m.role === 'bashExecution' ||
          m.role === 'compactionSummary' ||
          m.role === 'branchSummary' ||
          (m.role === 'custom' && (m as { display?: boolean }).display !== false),
      ),
    [messages],
  );

  const lastUserMsgIndex = useMemo(() => {
    for (let i = visibleMessages.length - 1; i >= 0; i--) {
      if (visibleMessages[i].role === 'user') {
        return i;
      }
    }
    return -1;
  }, [visibleMessages]);

  return (
    <div className="pi-shell">
      <TopBar
        activeView={activeView}
        onChangeView={setActiveView}
        runtime={runtime}
        runtimeStatus={runtimeStatus}
        state={state}
        sessions={sessions}
        customTitle={customTitle}
      />

      {/* Toasts */}
      {toasts.length > 0 && (
        <div className="pi-toast-stack">
          {toasts.map((t) => (
            <div key={t.id} className={`pi-toast ${t.level}`}>
              {t.message}
            </div>
          ))}
        </div>
      )}

      {activeView === 'settings' ? (
        <SettingsView
          config={config}
          models={models}
          runtime={runtime}
          initialTab={settingsTab}
          cliOutputs={cliOutputs}
        />
      ) : (
        <div className="pi-chat-container">
          {/* Kilo Code-style Session Telemetry Bar (Context, Total $, Avg Decode/Prefill Speed) */}
          <SessionStatsBar
            stats={stats}
            speed={speedStats}
            modelContextWindow={state?.model?.contextWindow}
          />

          {/* Runtime Error Banner */}
          {(runtimeStatus === 'error' || runtimeStatus === 'stopped') && (
            <div className="pi-banner error" style={{ margin: '8px 10px 0' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {runtimeError || 'Pi runtime is not running.'}
                </span>
              </span>
              <button
                type="button"
                className="pi-btn"
                onClick={() => postToHost({ type: 'restartRuntime' })}
              >
                <RefreshCw size={12} />
                Restart
              </button>
            </div>
          )}

          {/* Transcript */}
          <div
            ref={messagesContainerRef}
            className="pi-messages"
            onClick={handleTranscriptClick}
            onScroll={handleMessagesScroll}
            onWheel={handleMessagesWheel}
          >
            {visibleMessages.length === 0 && !streamingDraft ? (
              <div className="pi-empty-state">
                <div className="pi-empty-logo">π</div>
                <h2 className="pi-empty-title">Pi Coding Agent</h2>
                <p className="pi-empty-sub">
                  Full Pi CLI power inside VS Code — tools, extensions, skills, MCP servers, and shared CLI sessions.
                  {models.length === 0 && ' Add an AI provider key in Settings to get started.'}
                </p>

                <div className="pi-quick-prompts">
                  {[
                    'Explore this codebase and summarize its architecture',
                    'Review my recent git changes for bugs or edge cases',
                    'Find and fix any failing tests or type errors',
                  ].map((promptText) => (
                    <button
                      key={promptText}
                      type="button"
                      className="pi-quick-prompt"
                      onClick={() => handleSubmitPrompt(promptText, [])}
                      disabled={runtimeStatus !== 'ready'}
                    >
                      <span>{promptText}</span>
                      <ChevronRight size={13} style={{ opacity: 0.6 }} />
                    </button>
                  ))}

                  {models.length === 0 && (
                    <button
                      type="button"
                      className="pi-btn primary"
                      style={{ marginTop: 6 }}
                      onClick={() => {
                        setSettingsTab('providers');
                        setActiveView('settings');
                      }}
                    >
                      <Sparkles size={13} />
                      Configure Providers &amp; API Keys
                    </button>
                  )}
                </div>
              </div>
            ) : (
              visibleMessages.map((msg, idx) => {
                if (msg.role === 'user') {
                  const u = msg as UserMessage;
                  const text = extractTextFromContent(u.content);
                  const imgs = extractImagesFromContent(u.content);
                  const isLastUser = idx === lastUserMsgIndex;
                  const copyKey = `u-${idx}`;
                  return (
                    <div key={copyKey} className="pi-msg-user-wrap">
                      <div className="pi-msg-user">
                        {text}
                        {imgs.length > 0 && (
                          <div className="pi-msg-user-images">
                            {imgs.map((img, i) => (
                              <img key={i} src={`data:${img.mimeType};base64,${img.data}`} alt="uploaded" />
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="pi-msg-actions user">
                        {text && (
                          <button
                            type="button"
                            className="pi-msg-action-btn"
                            onClick={() => copyMessageText(copyKey, text)}
                            title="Copy prompt"
                          >
                            {copiedMsgKey === copyKey ? <Check size={11} /> : <Copy size={11} />}
                            <span>{copiedMsgKey === copyKey ? 'Copied' : 'Copy'}</span>
                          </button>
                        )}
                        {isLastUser && (
                          <button
                            type="button"
                            className="pi-msg-action-btn"
                            onClick={() => postToHost({ type: 'editLastPrompt' })}
                            title="Edit last prompt (rewinds into a new branch before this turn)"
                          >
                            <Pencil size={11} />
                            <span>Edit</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }

                if (msg.role === 'assistant') {
                  const a = msg as AssistantMessage;
                  const copyKey = `a-${idx}`;
                  const responseMarkdown = (a.content ?? [])
                    .filter((b): b is Extract<AssistantContentBlock, { type: 'text' }> => b.type === 'text')
                    .map((b) => b.text)
                    .join('\n\n')
                    .trim();
                  return (
                    <div key={copyKey} className="pi-msg-assistant">
                      {(a.content ?? []).map((blk: AssistantContentBlock, bIdx: number) => {
                        if (blk.type === 'thinking') {
                          return <ThinkingBlock key={bIdx} thinking={blk.thinking} redacted={blk.redacted} />;
                        }
                        if (blk.type === 'text') {
                          if (!blk.text.trim()) return null;
                          return (
                            <div
                              key={bIdx}
                              className="pi-msg-markdown"
                              dangerouslySetInnerHTML={{ __html: renderMarkdown(blk.text) }}
                            />
                          );
                        }
                        if (blk.type === 'toolCall') {
                          const tr = toolResultById.get(blk.id);
                          const live = liveTools[blk.id];
                          const toolView: ToolExecutionView = {
                            id: blk.id,
                            name: blk.name,
                            args: blk.arguments ?? live?.args ?? {},
                            status: tr ? (tr.isError ? 'error' : 'done') : live?.status ?? 'done',
                            outputText: tr ? extractTextFromContent(tr.content) : live?.outputText,
                            durationMs: live?.durationMs,
                          };
                          return <ToolCallCard key={blk.id || bIdx} tool={toolView} />;
                        }
                        return null;
                      })}

                      {a.stopReason === 'error' && a.errorMessage && (
                        <div className="pi-banner error">{a.errorMessage}</div>
                      )}

                      {(responseMarkdown || (a.usage && a.usage.totalTokens > 0)) && (
                        <div className="pi-msg-meta-row">
                          {responseMarkdown && (
                            <button
                              type="button"
                              className="pi-msg-action-btn"
                              onClick={() => copyMessageText(copyKey, responseMarkdown)}
                              title="Copy response markdown"
                            >
                              {copiedMsgKey === copyKey ? <Check size={11} /> : <Copy size={11} />}
                              <span>{copiedMsgKey === copyKey ? 'Copied' : 'Copy'}</span>
                            </button>
                          )}
                          {a.usage && a.usage.totalTokens > 0 && (
                            <>
                              <span>{a.model || a.responseModel}</span>
                              <span>· {a.usage.totalTokens.toLocaleString()} tok</span>
                              {a.usage.cost?.total > 0 && <span>· ${a.usage.cost.total.toFixed(4)}</span>}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                }

                if (msg.role === 'bashExecution') {
                  const b = msg as BashExecutionMessage;
                  return (
                    <div key={`b-${idx}`} className={`pi-tool-card ${b.exitCode && b.exitCode !== 0 ? 'error' : ''}`}>
                      <div className="pi-tool-header" style={{ cursor: 'default' }}>
                        <span className="pi-tool-title-left">
                          <Terminal size={13} />
                          <span className="pi-tool-name">! {b.command}</span>
                        </span>
                        <span className="pi-tag muted">exit {b.exitCode ?? '?'}</span>
                      </div>
                      <div className="pi-tool-body">
                        <pre className="pi-tool-pre">{b.output || '(no output)'}</pre>
                      </div>
                    </div>
                  );
                }

                if (msg.role === 'compactionSummary') {
                  const c = msg as CompactionSummaryMessage;
                  return (
                    <div key={`c-${idx}`} className="pi-banner">
                      <span>Context compacted ({c.tokensBefore.toLocaleString()} tokens summarized)</span>
                    </div>
                  );
                }

                if (msg.role === 'custom') {
                  const text = extractTextFromContent((msg as { content?: unknown }).content);
                  if (!text) return null;
                  return (
                    <div key={`ext-${idx}`} className="pi-banner">
                      <div
                        className="pi-msg-markdown"
                        dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }}
                      />
                    </div>
                  );
                }

                return null;
              })
            )}

            {/* Live Streaming Assistant Draft */}
            {streamingDraft && (
              <div className="pi-msg-assistant">
                {streamingDraft.blocks.map((blk, idx) => {
                  if (blk.type === 'thinking') {
                    return <ThinkingBlock key={idx} thinking={blk.thinking} isStreaming={blk.streaming} />;
                  }
                  if (blk.type === 'text') {
                    if (!blk.text) return null;
                    return (
                      <div
                        key={idx}
                        className="pi-msg-markdown"
                        dangerouslySetInnerHTML={{ __html: renderMarkdown(blk.text) }}
                      />
                    );
                  }
                  if (blk.type === 'toolCall') {
                    const live = liveTools[blk.id];
                    return (
                      <ToolCallCard
                        key={blk.id || idx}
                        tool={{
                          id: blk.id,
                          name: blk.name,
                          args: live?.args ?? blk.args,
                          status: live?.status ?? 'running',
                          outputText: live?.outputText,
                          durationMs: live?.durationMs,
                        }}
                      />
                    );
                  }
                  return null;
                })}
              </div>
            )}

            {liveBashOutput !== null && (
              <div className="pi-tool-card">
                <div className="pi-tool-header" style={{ cursor: 'default' }}>
                  <span className="pi-tool-title-left">
                    <Terminal size={13} />
                    <span className="pi-tool-name">Running shell command...</span>
                  </span>
                </div>
                <div className="pi-tool-body">
                  <pre className="pi-tool-pre">{liveBashOutput}</pre>
                </div>
              </div>
            )}

            {compactingBanner && (
              <div className="pi-banner">
                <span>Compacting conversation context...</span>
              </div>
            )}

            {retryBanner && (
              <div className="pi-banner warning">
                <span>{retryBanner}</span>
                <button type="button" className="pi-btn" onClick={() => postToHost({ type: 'abortRetry' })}>
                  Abort Retry
                </button>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>

          {showScrollToBottom && (
            <div className="pi-scroll-bottom-wrap">
              <button
                type="button"
                className="pi-scroll-bottom-btn"
                onClick={() => scrollToBottom(true)}
                title="Jump to latest output and resume auto-scroll"
              >
                <ArrowDown size={12} />
                <span>{isStreaming ? 'Jump to live output' : 'Jump to bottom'}</span>
              </button>
            </div>
          )}

          {/* Interactive Extension UI Dialog Card */}
          {activeDialog && (
            <ExtensionUiCard
              request={activeDialog}
              onRespond={(response) => {
                setActiveDialog(null);
                postToHost({ type: 'extensionUiResponse', response });
              }}
            />
          )}

          {/* Compact Collapsible Extension Info Bar (statuses & widgets like review-loop) */}
          <ExtensionBar statuses={extStatuses} widgets={extWidgets} />

          <Composer
            value={composerValue}
            onChange={setComposerValue}
            isStreaming={isStreaming}
            runtimeReady={runtimeStatus === 'ready'}
            state={state}
            models={models}
            thinkingLevels={thinkingLevels}
            commands={commands}
            workspaceFiles={workspaceFiles}
            queuedSteering={queuedSteering}
            queuedFollowUp={queuedFollowUp}
            onSubmitPrompt={handleSubmitPrompt}
            onOpenSettings={(tab) => {
              if (tab) setSettingsTab(tab);
              setActiveView('settings');
              postToHost({ type: 'refreshConfig' });
            }}
          />
        </div>
      )}
    </div>
  );
}
