// Canonical TypeScript definitions matching earendil-works/pi RPC & Config specs.

export type ThinkingLevel = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export type QueueMode = 'all' | 'one-at-a-time';
export type StreamingBehavior = 'steer' | 'followUp';
export type RuntimeMode = 'bundled' | 'auto' | 'system';

export interface TextContent {
  type: 'text';
  text: string;
  textSignature?: string;
}

export interface ImageContent {
  type: 'image';
  data: string;
  mimeType: string;
}

export interface ThinkingContent {
  type: 'thinking';
  thinking: string;
  thinkingSignature?: string;
  redacted?: boolean;
}

export interface ToolCallContent {
  type: 'toolCall';
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  thoughtSignature?: string;
  namespace?: string;
}

export type AssistantContentBlock = TextContent | ThinkingContent | ToolCallContent;

export interface UsageCost {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  total: number;
}

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cacheWrite1h?: number;
  reasoning?: number;
  totalTokens: number;
  cost: UsageCost;
}

export interface PiModel {
  id: string;
  name: string;
  api: string;
  provider: string;
  baseUrl?: string;
  reasoning?: boolean;
  input?: Array<'text' | 'image'>;
  contextWindow?: number;
  maxTokens?: number;
  cost?: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
  };
}

export interface UserMessage {
  role: 'user';
  content: string | Array<TextContent | ImageContent>;
  timestamp: number;
}

export interface AssistantMessage {
  role: 'assistant';
  content: AssistantContentBlock[];
  api?: string;
  provider?: string;
  model?: string;
  responseModel?: string;
  usage?: Usage;
  stopReason?: 'pending' | 'stop' | 'length' | 'toolUse' | 'error' | 'aborted' | 'deferred';
  errorMessage?: string;
  timestamp: number;
}

export interface ToolResultMessage {
  role: 'toolResult';
  toolCallId: string;
  toolName: string;
  content: Array<TextContent | ImageContent>;
  details?: Record<string, unknown>;
  usage?: Usage;
  isError: boolean;
  timestamp: number;
}

export interface BashExecutionMessage {
  role: 'bashExecution';
  command: string;
  output: string;
  exitCode?: number;
  cancelled: boolean;
  truncated: boolean;
  fullOutputPath?: string;
  fullOutputError?: string;
  excludeFromContext?: boolean;
  timestamp: number;
}

export interface CustomMessage {
  role: 'custom';
  customType: string;
  content: string | Array<TextContent | ImageContent>;
  display: boolean;
  details?: unknown;
  timestamp: number;
}

export interface BranchSummaryMessage {
  role: 'branchSummary';
  summary: string;
  fromId: string | null;
  timestamp: number;
}

export interface CompactionSummaryMessage {
  role: 'compactionSummary';
  summary: string;
  tokensBefore: number;
  timestamp: number;
}

export interface SystemMessage {
  role: 'system';
  content: string | TextContent[];
  timestamp: number;
}

export type AgentMessage =
  | SystemMessage
  | UserMessage
  | AssistantMessage
  | ToolResultMessage
  | BashExecutionMessage
  | CustomMessage
  | BranchSummaryMessage
  | CompactionSummaryMessage
  | { role: string; [key: string]: unknown };

export interface SessionState {
  model?: PiModel;
  thinkingLevel: ThinkingLevel;
  isStreaming: boolean;
  isCompacting: boolean;
  steeringMode: QueueMode;
  followUpMode: QueueMode;
  sessionFile?: string;
  sessionId?: string;
  sessionName?: string;
  autoCompactionEnabled: boolean;
  messageCount: number;
  pendingMessageCount: number;
}

export interface SessionStats {
  sessionFile?: string;
  sessionId?: string;
  userMessages: number;
  assistantMessages: number;
  toolCalls: number;
  toolResults: number;
  totalMessages: number;
  tokens: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    total: number;
  };
  cost: number;
  contextUsage?: {
    tokens: number | null;
    contextWindow: number;
    percent: number | null;
  };
}

export interface SlashCommandInfo {
  name: string;
  description?: string;
  source: 'extension' | 'prompt' | 'skill';
  sourceInfo?: {
    path?: string;
    source?: string;
    scope?: 'user' | 'project' | 'temporary';
    origin?: 'top-level' | 'package';
    baseDir?: string;
  };
}

export interface ForkMessageCandidate {
  entryId: string;
  text: string;
}

export interface BashCommandResult {
  output: string;
  exitCode?: number;
  cancelled: boolean;
  truncated: boolean;
  fullOutputPath?: string;
  fullOutputError?: string;
}

export interface CompactResult {
  summary: string;
  firstKeptEntryId: string;
  tokensBefore: number;
  estimatedTokensAfter?: number;
  usage?: Usage;
  details?: Record<string, unknown>;
}

// RPC Response
export interface RpcResponse<T = unknown> {
  id?: string;
  type: 'response';
  command: string;
  success: boolean;
  data?: T;
  error?: string;
}

// RPC Extension UI Requests
export interface ExtensionUiSelectRequest {
  type: 'extension_ui_request';
  id: string;
  method: 'select';
  title: string;
  options: string[];
  timeout?: number;
}

export interface ExtensionUiConfirmRequest {
  type: 'extension_ui_request';
  id: string;
  method: 'confirm';
  title: string;
  message?: string;
  timeout?: number;
}

export interface ExtensionUiInputRequest {
  type: 'extension_ui_request';
  id: string;
  method: 'input';
  title: string;
  placeholder?: string;
  timeout?: number;
}

export interface ExtensionUiEditorRequest {
  type: 'extension_ui_request';
  id: string;
  method: 'editor';
  title: string;
  prefill?: string;
  timeout?: number;
}

export interface ExtensionUiNotifyRequest {
  type: 'extension_ui_request';
  id: string;
  method: 'notify';
  message: string;
  notifyType?: 'info' | 'warning' | 'error';
}

export interface ExtensionUiSetStatusRequest {
  type: 'extension_ui_request';
  id: string;
  method: 'setStatus';
  statusKey: string;
  statusText?: string;
}

export interface ExtensionUiSetWidgetRequest {
  type: 'extension_ui_request';
  id: string;
  method: 'setWidget';
  widgetKey: string;
  widgetLines?: string[];
  widgetPlacement?: 'aboveEditor' | 'belowEditor';
}

export interface ExtensionUiSetTitleRequest {
  type: 'extension_ui_request';
  id: string;
  method: 'setTitle';
  title: string;
}

export interface ExtensionUiSetEditorTextRequest {
  type: 'extension_ui_request';
  id: string;
  method: 'set_editor_text';
  text: string;
}

export type ExtensionUiDialogRequest =
  | ExtensionUiSelectRequest
  | ExtensionUiConfirmRequest
  | ExtensionUiInputRequest
  | ExtensionUiEditorRequest;

export type ExtensionUiFireAndForgetRequest =
  | ExtensionUiNotifyRequest
  | ExtensionUiSetStatusRequest
  | ExtensionUiSetWidgetRequest
  | ExtensionUiSetTitleRequest
  | ExtensionUiSetEditorTextRequest;

export type ExtensionUiRequest = ExtensionUiDialogRequest | ExtensionUiFireAndForgetRequest;

export type ExtensionUiResponse =
  | { type: 'extension_ui_response'; id: string; value: string }
  | { type: 'extension_ui_response'; id: string; confirmed: boolean }
  | { type: 'extension_ui_response'; id: string; cancelled: true };

// Assistant streaming delta events (JSON / RPC mode)
export type AssistantMessageEvent =
  | { type: 'start' }
  | { type: 'text_start'; contentIndex: number }
  | { type: 'text_delta'; contentIndex: number; delta: string }
  | { type: 'text_end'; contentIndex: number; content: string }
  | { type: 'thinking_start'; contentIndex: number }
  | { type: 'thinking_delta'; contentIndex: number; delta: string }
  | { type: 'thinking_end'; contentIndex: number; content: string }
  | { type: 'toolcall_start'; contentIndex: number; id: string; toolName: string }
  | { type: 'toolcall_delta'; contentIndex: number; delta: string }
  | { type: 'toolcall_end'; contentIndex: number; toolCall: ToolCallContent }
  | { type: 'done'; reason?: string; message?: AssistantMessage }
  | { type: 'error'; reason?: string; error?: unknown };

// Session Events emitted over RPC stdout
export type PiSessionEvent =
  | { type: 'agent_start' }
  | { type: 'agent_end'; messages: AgentMessage[]; willRetry?: boolean }
  | { type: 'agent_settled'; aborted: boolean }
  | { type: 'turn_start' }
  | { type: 'turn_end'; message: AssistantMessage; toolResults: ToolResultMessage[] }
  | { type: 'message_start'; message: AgentMessage }
  | { type: 'message_update'; usage?: Usage; assistantMessageEvent: AssistantMessageEvent }
  | { type: 'message_end'; message: AgentMessage }
  | { type: 'tool_execution_start'; toolCallId: string; toolName: string; args: Record<string, unknown> }
  | {
      type: 'tool_execution_update';
      toolCallId: string;
      toolName: string;
      args: Record<string, unknown>;
      partialResult?: { content?: Array<TextContent | ImageContent>; details?: Record<string, unknown> };
    }
  | {
      type: 'tool_execution_end';
      toolCallId: string;
      toolName: string;
      result?: { content?: Array<TextContent | ImageContent>; details?: Record<string, unknown> };
      isError: boolean;
      durationMs?: number;
    }
  | { type: 'queue_update'; steering: string[]; followUp: string[] }
  | { type: 'entry_appended'; entry: Record<string, unknown> }
  | { type: 'session_info_changed'; name?: string }
  | { type: 'thinking_level_changed'; level: ThinkingLevel }
  | { type: 'compaction_start'; reason: 'manual' | 'threshold' | 'overflow' }
  | {
      type: 'compaction_end';
      reason: 'manual' | 'threshold' | 'overflow';
      result?: CompactResult;
      aborted: boolean;
      willRetry?: boolean;
      errorMessage?: string;
    }
  | { type: 'auto_retry_start'; attempt: number; maxAttempts: number; delayMs: number; errorMessage: string }
  | { type: 'auto_retry_end'; success: boolean; attempt: number; finalError?: string }
  | { type: 'bash_execution_update'; id?: string; delta: string }
  | { type: 'extension_error'; extensionPath: string; event: string; error: string }
  | { type: string; [key: string]: unknown };

// Runtime metadata
export interface ResolvedPiRuntime {
  command: string;
  argsPrefix: string[];
  envOverrides: Record<string, string>;
  source: 'bundled' | 'vendor-github' | 'system' | 'custom';
  version: string;
  description: string;
  scriptPath?: string;
}

// Config & Settings structures
export interface PiSettingsData {
  $schema?: string;
  defaultProvider?: string;
  defaultModel?: string;
  defaultThinkingLevel?: ThinkingLevel;
  modelThinkingLevels?: Record<string, ThinkingLevel>;
  thinkingBudgets?: Partial<Record<'minimal' | 'low' | 'medium' | 'high', number>>;
  enabledModels?: string[];
  hideThinkingBlock?: boolean;
  cacheWarming?: 'off' | 'streaming' | 'idle';
  steeringMode?: QueueMode;
  followUpMode?: QueueMode;
  defaultProjectTrust?: 'ask' | 'always' | 'never';
  defaultTools?: string[];
  codemode?: {
    mode?: 'on' | 'only';
    inlineBudget?: number;
  };
  sessionDir?: string;
  sessionShareDestination?: 'auto' | 'gist' | 'radius';
  compaction?: {
    enabled?: boolean;
    reserveTokens?: number;
    keepRecentTokens?: number;
  };
  retry?: {
    enabled?: boolean;
    maxRetries?: number;
    baseDelayMs?: number;
    maxAgentDelayMs?: number;
  };
  transport?: 'auto' | 'sse' | 'websocket' | 'websocket-cached';
  httpProxy?: string;
  shellPath?: string;
  shellCommandPrefix?: string;
  packages?: Array<string | { source: string; extensions?: string[]; skills?: string[]; prompts?: string[]; themes?: string[] }>;
  extensions?: string[];
  skills?: string[];
  prompts?: string[];
  themes?: string[];
  enableSkillCommands?: boolean;
  notices?: {
    cacheMisses?: boolean;
    cacheWarming?: boolean;
    compactionCosts?: boolean;
    reasoningDrops?: boolean;
  };
  [key: string]: unknown;
}

export interface ProviderAuthStatus {
  id: string;
  name: string;
  envVar?: string;
  supportsOAuth: boolean;
  category: 'major' | 'custom';
  status: 'api_key' | 'oauth' | 'command' | 'env' | 'custom_model' | 'none';
  maskedKey?: string;
  commandPreview?: string;
  envConfigured: boolean;
  extraEnv?: Record<string, string>;
}

export interface CustomProviderModelConfig {
  id: string;
  name?: string;
  reasoning?: boolean;
  vision?: boolean;
  contextWindow?: number;
  maxTokens?: number;
}

export interface CustomProviderConfig {
  id: string;
  name?: string;
  baseUrl: string;
  api: 'openai-completions' | 'openai-responses' | 'anthropic-messages' | 'google-generative-ai';
  apiKey?: string;
  maskedApiKey?: string;
  authHeader?: boolean;
  headers?: Record<string, string>;
  models: CustomProviderModelConfig[];
}

export interface PiMcpServerConfig {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  url?: string;
  headers?: Record<string, string>;
  type?: 'stdio' | 'http' | 'streamable-http';
  timeout?: number;
  protocol?: 'auto' | '2026-07-28';
  enabled?: boolean;
  exposure?: 'codemode' | 'deferred' | 'direct' | 'hidden';
  toolExposure?: Record<string, 'codemode' | 'deferred' | 'direct' | 'hidden'>;
  description?: string;
  oauth?: Record<string, unknown>;
  auth?: { provider: string };
}

export interface PiRuleDocument {
  id: string;
  label: string;
  scope: 'global' | 'project';
  kind: 'rules' | 'system' | 'append_system';
  filePath: string;
  exists: boolean;
  content: string;
  description: string;
}

export interface PiLocalResource {
  name: string;
  path: string;
  scope: 'global' | 'project';
  kind: 'extension' | 'skill' | 'prompt';
}

export interface PiSessionSummary {
  id: string;
  filePath: string;
  name?: string;
  cwd?: string;
  timestamp: string;
  updatedAt: number;
  preview: string;
  messageCount: number;
  isCurrentWorkspace: boolean;
}

export interface PiConfigSnapshot {
  agentDir: string;
  workspaceDir?: string;
  globalSettings: PiSettingsData;
  projectSettings: PiSettingsData;
  providers: ProviderAuthStatus[];
  customProviders: CustomProviderConfig[];
  modelsJson: Record<string, unknown>;
  globalMcp: { mcpServers?: Record<string, PiMcpServerConfig>; autoEnableCodemode?: boolean };
  projectMcp: { mcpServers?: Record<string, PiMcpServerConfig>; autoEnableCodemode?: boolean };
  rules: PiRuleDocument[];
  localResources: PiLocalResource[];
  builtinExtensions: Array<{ name: string; description: string; enabled: boolean }>;
  vscodeSettings: {
    runtimeMode: RuntimeMode;
    executablePath: string;
    agentDir: string;
    sessionDir: string;
    autoApproveProject: boolean;
    extraArgs: string[];
    showStatusBar: boolean;
  };
}
