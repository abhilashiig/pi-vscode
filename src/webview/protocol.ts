import {
  AgentMessage,
  CustomProviderConfig,
  ExtensionUiDialogRequest,
  ExtensionUiFireAndForgetRequest,
  ExtensionUiResponse,
  ImageContent,
  PiConfigSnapshot,
  PiMcpServerConfig,
  PiModel,
  PiSessionEvent,
  PiSessionSummary,
  PiSettingsData,
  ResolvedPiRuntime,
  SessionState,
  SessionStats,
  SlashCommandInfo,
  StreamingBehavior,
  ThinkingLevel,
} from '../pi/types';

export type HostToWebviewMessage =
  | {
      type: 'init';
      runtime?: ResolvedPiRuntime;
      runtimeStatus: 'starting' | 'ready' | 'error' | 'stopped';
      runtimeError?: string;
      state?: SessionState;
      messages: AgentMessage[];
      models: PiModel[];
      thinkingLevels: ThinkingLevel[];
      commands: SlashCommandInfo[];
      stats?: SessionStats;
      sessions: PiSessionSummary[];
      config: PiConfigSnapshot;
      activeView: 'chat' | 'settings';
      settingsTab?: string;
    }
  | {
      type: 'runtimeStatus';
      status: 'starting' | 'ready' | 'error' | 'stopped';
      runtime?: ResolvedPiRuntime;
      error?: string;
    }
  | {
      type: 'stateUpdate';
      state: SessionState;
      thinkingLevels: ThinkingLevel[];
      stats?: SessionStats;
    }
  | { type: 'messagesSync'; messages: AgentMessage[] }
  | { type: 'piEvent'; event: PiSessionEvent }
  | { type: 'commandsUpdate'; commands: SlashCommandInfo[] }
  | { type: 'modelsUpdate'; models: PiModel[] }
  | { type: 'sessionsUpdate'; sessions: PiSessionSummary[] }
  | { type: 'configUpdate'; config: PiConfigSnapshot }
  | { type: 'extensionUiDialog'; request: ExtensionUiDialogRequest }
  | { type: 'extensionUiNotification'; request: ExtensionUiFireAndForgetRequest }
  | { type: 'workspaceFiles'; query: string; files: string[] }
  | { type: 'injectContext'; text: string; autoSend?: boolean }
  | { type: 'setComposerText'; text: string }
  | { type: 'navigateView'; view: 'chat' | 'settings'; settingsTab?: string }
  | { type: 'cliActionResult'; actionId: string; success: boolean; output: string }
  | { type: 'toast'; level: 'info' | 'warning' | 'error'; message: string };

export type WebviewToHostMessage =
  | { type: 'ready' }
  | { type: 'sendPrompt'; message: string; images?: ImageContent[]; streamingBehavior?: StreamingBehavior }
  | { type: 'runBash'; command: string; excludeFromContext?: boolean }
  | { type: 'abort' }
  | { type: 'clearQueue' }
  | { type: 'abortRetry' }
  | { type: 'setModel'; provider: string; modelId: string }
  | { type: 'setThinkingLevel'; level: ThinkingLevel }
  | { type: 'newSession' }
  | { type: 'switchSession'; sessionPath: string }
  | { type: 'deleteSession'; sessionPath: string }
  | { type: 'renameSession'; name: string }
  | { type: 'editLastPrompt' }
  | { type: 'forkSession'; entryId?: string }
  | { type: 'cloneSession' }
  | { type: 'compact'; customInstructions?: string }
  | { type: 'exportHtml' }
  | { type: 'refreshSessions' }
  | { type: 'refreshConfig' }
  | { type: 'searchFiles'; query: string }
  | { type: 'attachCurrentFile' }
  | { type: 'attachSelection' }
  | { type: 'openFile'; path: string; line?: number }
  | { type: 'insertCode'; code: string }
  | { type: 'openInEditorTab' }
  | { type: 'restartRuntime' }
  | { type: 'showLogs' }
  | { type: 'extensionUiResponse'; response: ExtensionUiResponse }
  | { type: 'saveProviderApiKey'; providerId: string; key: string; extraEnv?: Record<string, string> }
  | { type: 'removeProviderCredential'; providerId: string }
  | { type: 'oauthLoginProvider'; providerId: string }
  | { type: 'updatePiSettings'; scope: 'global' | 'project'; patch: Partial<PiSettingsData> }
  | { type: 'toggleBuiltinExtension'; name: string; enabled: boolean; scope: 'global' | 'project' }
  | { type: 'saveModelsJson'; modelsJson: Record<string, unknown> }
  | { type: 'saveCustomProvider'; provider: CustomProviderConfig; reload?: boolean }
  | { type: 'removeCustomProvider'; providerId: string }
  | { type: 'saveMcpServer'; scope: 'global' | 'project'; name: string; config: PiMcpServerConfig }
  | { type: 'removeMcpServer'; scope: 'global' | 'project'; name: string }
  | { type: 'mcpLogin'; serverName: string }
  | { type: 'mcpDiagnose'; actionId: string }
  | { type: 'saveRuleDocument'; filePath: string; content: string }
  | { type: 'deleteRuleDocument'; filePath: string }
  | { type: 'createResource'; scope: 'global' | 'project'; kind: 'extension' | 'skill' | 'prompt'; name: string }
  | { type: 'installPackage'; actionId: string; source: string; local: boolean }
  | { type: 'removePackage'; actionId: string; source: string; local: boolean }
  | { type: 'updatePackages'; actionId: string }
  | { type: 'updateVscodeSetting'; key: string; value: unknown };
