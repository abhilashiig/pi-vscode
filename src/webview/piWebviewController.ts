import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { handleExtensionDialogNative } from '../chat/chatParticipant';
import { PiCliRunner } from '../pi/cliRunner';
import { PiConfigService } from '../pi/configService';
import { PiRpcClient } from '../pi/rpcClient';
import { deletePiSessionFile, generateSessionNameFromPrompt, listPiSessions } from '../pi/sessionStore';
import {
  ExtensionUiDialogRequest,
  ExtensionUiFireAndForgetRequest,
  ExtensionUiResponse,
  PiSessionEvent,
} from '../pi/types';
import { HostToWebviewMessage, WebviewToHostMessage } from './protocol';

export interface WebviewControllerDeps {
  context: vscode.ExtensionContext;
  getRpcClient: () => PiRpcClient;
  configService: PiConfigService;
  cliRunner: PiCliRunner;
  restartRuntime: () => Promise<void>;
  showLogs: () => void;
  onStatusChanged: () => void;
}

interface AttachedSurface {
  id: string;
  webview: vscode.Webview;
  isVisible: () => boolean;
  reveal: () => void;
}

export class PiWebviewController implements vscode.WebviewViewProvider, vscode.Disposable {
  public static readonly viewType = 'pi.chatView';

  private readonly surfaces = new Map<string, AttachedSurface>();
  private sidebarView?: vscode.WebviewView;
  private editorPanel?: vscode.WebviewPanel;
  private pendingDialogs = new Map<string, (resp: ExtensionUiResponse) => void>();
  private pendingView: { view: 'chat' | 'settings'; settingsTab?: string } = { view: 'chat' };
  private runtimeStatus: 'starting' | 'ready' | 'error' | 'stopped' = 'starting';
  private runtimeError?: string;
  private boundClient?: PiRpcClient;
  private autoNamedSessions = new Set<string>();
  private isReloading = false;
  private pendingReloadAfterTurn = false;
  private configWatcher?: fs.FSWatcher;
  private configWatchTimer?: NodeJS.Timeout;
  private watchedAgentDir?: string;
  private lastProviderConfigFingerprint = '';

  constructor(private readonly deps: WebviewControllerDeps) {
    this.bindRpcClient(deps.getRpcClient());
    this.setupProviderConfigWatcher();
  }

  dispose(): void {
    if (this.configWatchTimer) {
      clearTimeout(this.configWatchTimer);
      this.configWatchTimer = undefined;
    }
    if (this.configWatcher) {
      this.configWatcher.close();
      this.configWatcher = undefined;
    }
  }

  private computeProviderConfigFingerprint(agentDir: string): string {
    const readPart = (fileName: string): string => {
      const fullPath = path.join(agentDir, fileName);
      try {
        return fs.readFileSync(fullPath, 'utf8');
      } catch {
        return '';
      }
    };
    return `${readPart('auth.json')}\0${readPart('models.json')}`;
  }

  private markProviderConfigObserved(): void {
    this.lastProviderConfigFingerprint = this.computeProviderConfigFingerprint(this.deps.configService.agentDir);
  }

  private setupProviderConfigWatcher(): void {
    const agentDir = this.deps.configService.agentDir;
    if (this.watchedAgentDir === agentDir && this.configWatcher) {
      return;
    }
    if (this.configWatcher) {
      this.configWatcher.close();
      this.configWatcher = undefined;
    }
    this.watchedAgentDir = agentDir;
    this.lastProviderConfigFingerprint = this.computeProviderConfigFingerprint(agentDir);

    try {
      fs.mkdirSync(agentDir, { recursive: true });
      this.configWatcher = fs.watch(agentDir, (_eventType, filename) => {
        if (filename && filename !== 'auth.json' && filename !== 'models.json') {
          return;
        }
        if (this.configWatchTimer) {
          clearTimeout(this.configWatchTimer);
        }
        this.configWatchTimer = setTimeout(() => {
          this.configWatchTimer = undefined;
          const nextFingerprint = this.computeProviderConfigFingerprint(agentDir);
          if (nextFingerprint === this.lastProviderConfigFingerprint) {
            return;
          }
          this.lastProviderConfigFingerprint = nextFingerprint;
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          if (this.deps.getRpcClient().isRunning) {
            void this.reloadRuntimeAndSync('Detected updated provider configuration and reloaded Pi models.');
          }
        }, 500);
      });
      this.configWatcher.on('error', () => {
        // Ignore transient watcher errors (e.g. directory recreated externally)
      });
    } catch {
      // Non-fatal if OS watcher cannot attach
    }
  }

  private async reloadRuntimeAndSync(successToast?: string): Promise<void> {
    if (this.isReloading) {
      this.pendingReloadAfterTurn = true;
      return;
    }

    const client = this.deps.getRpcClient();
    let prevSessionFile: string | undefined;

    if (client.isRunning) {
      const currentState = await client.getState().catch(() => undefined);
      if (currentState?.isStreaming) {
        this.pendingReloadAfterTurn = true;
        this.broadcast({
          type: 'toast',
          level: 'info',
          message: 'Saved provider changes. Pi will reload available models once the current turn finishes.',
        });
        return;
      }
      prevSessionFile = currentState?.sessionFile;
    }

    this.isReloading = true;
    this.runtimeStatus = 'starting';
    this.broadcast({ type: 'runtimeStatus', status: 'starting', runtime: client.runtime });

    try {
      await this.deps.restartRuntime();
      if (prevSessionFile && fs.existsSync(prevSessionFile)) {
        try {
          if (fs.statSync(prevSessionFile).size > 0) {
            await client.switchSession(prevSessionFile);
          }
        } catch {
          // Non-fatal if previous session cannot be restored
        }
      }
      this.runtimeStatus = 'ready';
      this.runtimeError = undefined;
      this.broadcast({ type: 'runtimeStatus', status: 'ready', runtime: client.runtime });
      await this.syncAll();
      if (successToast) {
        this.broadcast({ type: 'toast', level: 'info', message: successToast });
      }
    } catch (err) {
      this.runtimeStatus = 'error';
      this.runtimeError = err instanceof Error ? err.message : String(err);
      this.broadcast({
        type: 'runtimeStatus',
        status: 'error',
        runtime: client.runtime,
        error: this.runtimeError,
      });
      this.broadcast({
        type: 'toast',
        level: 'error',
        message: `Failed to reload Pi runtime: ${this.runtimeError}`,
      });
    } finally {
      this.isReloading = false;
      if (this.pendingReloadAfterTurn) {
        this.pendingReloadAfterTurn = false;
        void this.reloadRuntimeAndSync();
      }
    }
  }

  bindRpcClient(client: PiRpcClient): void {
    if (this.boundClient === client) {
      return;
    }
    this.boundClient = client;

    client.setExtensionDialogHandler(async (req: ExtensionUiDialogRequest) => {
      const visibleSurface = this.getBestVisibleSurface();
      if (!visibleSurface) {
        return handleExtensionDialogNative(req);
      }

      return new Promise<ExtensionUiResponse>((resolve) => {
        this.pendingDialogs.set(req.id, resolve);
        this.broadcast({ type: 'extensionUiDialog', request: req });

        // Respect Pi's timeout if provided (with a slight buffer)
        if (req.timeout && req.timeout > 0) {
          setTimeout(() => {
            if (this.pendingDialogs.has(req.id)) {
              this.pendingDialogs.delete(req.id);
              resolve({ type: 'extension_ui_response', id: req.id, cancelled: true });
            }
          }, req.timeout + 1500);
        }
      });
    });

    client.on('ready', () => {
      if (this.isReloading) {
        return;
      }
      this.runtimeStatus = 'ready';
      this.runtimeError = undefined;
      this.broadcast({ type: 'runtimeStatus', status: 'ready', runtime: client.runtime });
      void this.syncAll();
    });

    client.on('exit', (info: { code: number | null; signal: string | null; stderr?: string }) => {
      this.runtimeStatus = 'stopped';
      this.runtimeError = info.stderr || `Process exited (code=${info.code ?? 'null'})`;
      this.broadcast({
        type: 'runtimeStatus',
        status: 'stopped',
        runtime: client.runtime,
        error: this.runtimeError,
      });
    });

    client.on('error', (err: Error) => {
      this.runtimeStatus = 'error';
      this.runtimeError = err.message;
      this.broadcast({
        type: 'runtimeStatus',
        status: 'error',
        runtime: client.runtime,
        error: err.message,
      });
    });

    client.on('event', (event: PiSessionEvent) => {
      this.broadcast({ type: 'piEvent', event });
      if (event.type === 'turn_end') {
        void this.syncStatsOnly();
        this.deps.onStatusChanged();
      } else if (
        event.type === 'agent_settled' ||
        event.type === 'compaction_end' ||
        event.type === 'session_info_changed' ||
        event.type === 'thinking_level_changed'
      ) {
        if (event.type === 'agent_settled' && this.pendingReloadAfterTurn && !this.isReloading) {
          this.pendingReloadAfterTurn = false;
          void this.reloadRuntimeAndSync('Reloaded Pi models with updated provider configuration.');
        } else {
          void this.syncStateAndMessages();
          this.deps.onStatusChanged();
        }
      }
    });

    client.on('extensionUiNotification', (req: ExtensionUiFireAndForgetRequest) => {
      this.broadcast({ type: 'extensionUiNotification', request: req });
      if (req.method === 'notify' && !this.getBestVisibleSurface()) {
        if (req.notifyType === 'error') {
          void vscode.window.showErrorMessage(`Pi: ${req.message}`);
        } else if (req.notifyType === 'warning') {
          void vscode.window.showWarningMessage(`Pi: ${req.message}`);
        } else {
          void vscode.window.showInformationMessage(`Pi: ${req.message}`);
        }
      }
    });
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.sidebarView = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.deps.context.extensionUri, 'dist', 'webview'),
        vscode.Uri.joinPath(this.deps.context.extensionUri, 'media'),
      ],
    };

    const id = 'sidebar';
    const surface: AttachedSurface = {
      id,
      webview: webviewView.webview,
      isVisible: () => webviewView.visible,
      reveal: () => webviewView.show(true),
    };
    this.surfaces.set(id, surface);

    webviewView.webview.html = this.getHtmlForWebview(webviewView.webview);
    webviewView.webview.onDidReceiveMessage((msg: WebviewToHostMessage) => {
      void this.handleMessage(msg, surface);
    });
    webviewView.onDidDispose(() => {
      this.surfaces.delete(id);
      if (this.sidebarView === webviewView) {
        this.sidebarView = undefined;
      }
    });
  }

  openInEditorTab(view: 'chat' | 'settings' = 'chat', settingsTab?: string): void {
    this.pendingView = { view, settingsTab };

    if (this.editorPanel) {
      this.editorPanel.reveal(vscode.ViewColumn.Beside);
      this.postToSurface(this.surfaces.get('editor'), { type: 'navigateView', view, settingsTab });
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      'pi.editorPanel',
      'Pi Coding Agent',
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(this.deps.context.extensionUri, 'dist', 'webview'),
          vscode.Uri.joinPath(this.deps.context.extensionUri, 'media'),
        ],
      },
    );
    panel.iconPath = vscode.Uri.joinPath(this.deps.context.extensionUri, 'media', 'pi-icon.svg');
    this.editorPanel = panel;

    const id = 'editor';
    const surface: AttachedSurface = {
      id,
      webview: panel.webview,
      isVisible: () => panel.visible,
      reveal: () => panel.reveal(),
    };
    this.surfaces.set(id, surface);

    panel.webview.html = this.getHtmlForWebview(panel.webview);
    panel.webview.onDidReceiveMessage((msg: WebviewToHostMessage) => {
      void this.handleMessage(msg, surface);
    });
    panel.onDidDispose(() => {
      this.surfaces.delete(id);
      if (this.editorPanel === panel) {
        this.editorPanel = undefined;
      }
    });
  }

  async openChatView(): Promise<void> {
    this.pendingView = { view: 'chat' };
    if (this.editorPanel?.visible) {
      this.editorPanel.reveal();
      this.broadcast({ type: 'navigateView', view: 'chat' });
      return;
    }
    await vscode.commands.executeCommand('pi.chatView.focus');
    this.broadcast({ type: 'navigateView', view: 'chat' });
  }

  async openSettingsView(settingsTab = 'providers'): Promise<void> {
    this.pendingView = { view: 'settings', settingsTab };
    if (this.editorPanel) {
      this.editorPanel.reveal();
      this.broadcast({ type: 'navigateView', view: 'settings', settingsTab });
      return;
    }
    await vscode.commands.executeCommand('pi.chatView.focus');
    this.broadcast({ type: 'navigateView', view: 'settings', settingsTab });
  }

  async injectContext(text: string, autoSend = false): Promise<void> {
    await this.openChatView();
    this.broadcast({ type: 'injectContext', text, autoSend });
  }

  async syncAll(): Promise<void> {
    const client = this.deps.getRpcClient();
    const config = this.deps.configService.getSnapshot();
    const sessions = listPiSessions(
      config.agentDir,
      config.vscodeSettings.sessionDir || config.globalSettings.sessionDir,
      config.workspaceDir,
    );

    if (!client.isRunning) {
      this.broadcast({ type: 'configUpdate', config });
      this.broadcast({ type: 'sessionsUpdate', sessions });
      return;
    }

    try {
      const [state, messages, models, thinkingLevels, commands, stats] = await Promise.all([
        client.getState(),
        client.getMessages(),
        client.getAvailableModels(),
        client.getAvailableThinkingLevels(),
        client.getCommands(),
        client.getSessionStats().catch(() => undefined),
      ]);

      this.broadcast({ type: 'stateUpdate', state, thinkingLevels, stats });
      this.broadcast({ type: 'messagesSync', messages });
      this.broadcast({ type: 'modelsUpdate', models });
      this.broadcast({ type: 'commandsUpdate', commands });
      this.broadcast({ type: 'sessionsUpdate', sessions });
      this.broadcast({ type: 'configUpdate', config });
      this.deps.onStatusChanged();
    } catch (err) {
      this.broadcast({
        type: 'toast',
        level: 'warning',
        message: `Failed to sync Pi state: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  async syncStatsOnly(): Promise<void> {
    const client = this.deps.getRpcClient();
    if (!client.isRunning) {
      return;
    }
    try {
      const [state, thinkingLevels, stats] = await Promise.all([
        client.getState(),
        client.getAvailableThinkingLevels(),
        client.getSessionStats().catch(() => undefined),
      ]);
      this.broadcast({ type: 'stateUpdate', state, thinkingLevels, stats });
    } catch {
      // ignore transient errors during streaming
    }
  }

  async syncStateAndMessages(): Promise<void> {
    const client = this.deps.getRpcClient();
    if (!client.isRunning) {
      return;
    }
    try {
      const [state, messages, thinkingLevels, stats] = await Promise.all([
        client.getState(),
        client.getMessages(),
        client.getAvailableThinkingLevels(),
        client.getSessionStats().catch(() => undefined),
      ]);
      const config = this.deps.configService.getSnapshot();
      const sessions = listPiSessions(
        config.agentDir,
        config.vscodeSettings.sessionDir || config.globalSettings.sessionDir,
        config.workspaceDir,
      );
      this.broadcast({ type: 'stateUpdate', state, thinkingLevels, stats });
      this.broadcast({ type: 'messagesSync', messages });
      this.broadcast({ type: 'sessionsUpdate', sessions });
    } catch {
      // ignore transient sync failure during shutdown/restart
    }
  }

  private async maybeAutoNameSession(client: PiRpcClient, promptText: string): Promise<void> {
    try {
      const state = await client.getState();
      const key = state.sessionId || state.sessionFile || 'active';
      if (state.sessionName?.trim() || this.autoNamedSessions.has(key)) {
        return;
      }
      this.autoNamedSessions.add(key);

      let generated: string | null = null;
      if (state.model) {
        generated = await this.deps.cliRunner.generateSessionTitle(state.model, promptText);
      }
      const finalName = generated || generateSessionNameFromPrompt(promptText);
      if (!finalName) {
        return;
      }

      // Ensure user did not manually rename or switch sessions while title was generating
      const latestState = await client.getState();
      const latestKey = latestState.sessionId || latestState.sessionFile || 'active';
      if (latestKey !== key || latestState.sessionName?.trim()) {
        return;
      }

      await client.setSessionName(finalName);
      await this.syncStatsOnly();
    } catch {
      // non-fatal if session cannot be named
    }
  }

  private getBestVisibleSurface(): AttachedSurface | undefined {
    for (const surface of this.surfaces.values()) {
      if (surface.isVisible()) {
        return surface;
      }
    }
    return undefined;
  }

  private postToSurface(surface: AttachedSurface | undefined, msg: HostToWebviewMessage): void {
    if (!surface) {
      return;
    }
    void surface.webview.postMessage(msg);
  }

  private broadcast(msg: HostToWebviewMessage): void {
    for (const surface of this.surfaces.values()) {
      void surface.webview.postMessage(msg);
    }
  }

  private async sendInitPayload(surface: AttachedSurface): Promise<void> {
    const client = this.deps.getRpcClient();
    const config = this.deps.configService.getSnapshot();
    const sessions = listPiSessions(
      config.agentDir,
      config.vscodeSettings.sessionDir || config.globalSettings.sessionDir,
      config.workspaceDir,
    );

    if (!client.isRunning) {
      this.runtimeStatus = 'starting';
      this.postToSurface(surface, {
        type: 'init',
        runtime: client.runtime,
        runtimeStatus: 'starting',
        messages: [],
        models: [],
        thinkingLevels: ['off'],
        commands: [],
        sessions,
        config,
        activeView: this.pendingView.view,
        settingsTab: this.pendingView.settingsTab,
      });

      try {
        await client.ensureStarted();
        this.runtimeStatus = 'ready';
        this.runtimeError = undefined;
      } catch (err) {
        this.runtimeStatus = 'error';
        this.runtimeError = err instanceof Error ? err.message : String(err);
        this.postToSurface(surface, {
          type: 'runtimeStatus',
          status: 'error',
          runtime: client.runtime,
          error: this.runtimeError,
        });
        return;
      }
    }

    try {
      const [state, messages, models, thinkingLevels, commands, stats] = await Promise.all([
        client.getState(),
        client.getMessages(),
        client.getAvailableModels(),
        client.getAvailableThinkingLevels(),
        client.getCommands(),
        client.getSessionStats().catch(() => undefined),
      ]);

      this.postToSurface(surface, {
        type: 'init',
        runtime: client.runtime,
        runtimeStatus: 'ready',
        state,
        messages,
        models,
        thinkingLevels,
        commands,
        stats,
        sessions,
        config,
        activeView: this.pendingView.view,
        settingsTab: this.pendingView.settingsTab,
      });
    } catch (err) {
      this.postToSurface(surface, {
        type: 'init',
        runtime: client.runtime,
        runtimeStatus: 'error',
        runtimeError: err instanceof Error ? err.message : String(err),
        messages: [],
        models: [],
        thinkingLevels: ['off'],
        commands: [],
        sessions,
        config,
        activeView: this.pendingView.view,
        settingsTab: this.pendingView.settingsTab,
      });
    }
  }

  private async handleMessage(msg: WebviewToHostMessage, surface: AttachedSurface): Promise<void> {
    const client = this.deps.getRpcClient();

    try {
      switch (msg.type) {
        case 'ready':
          await this.sendInitPayload(surface);
          return;

        case 'sendPrompt': {
          await client.ensureStarted();
          void this.maybeAutoNameSession(client, msg.message);
          const res = await client.prompt(msg.message, {
            images: msg.images,
            streamingBehavior: msg.streamingBehavior,
          });
          if (res.disposition === 'handled') {
            await this.syncStateAndMessages();
          }
          return;
        }

        case 'runBash': {
          await client.ensureStarted();
          await client.bash(msg.command, msg.excludeFromContext ?? false);
          await this.syncStateAndMessages();
          return;
        }

        case 'abort': {
          await client.clearQueue().catch(() => undefined);
          await client.abort();
          await this.syncStateAndMessages();
          return;
        }

        case 'clearQueue': {
          await client.clearQueue();
          await this.syncStateAndMessages();
          return;
        }

        case 'abortRetry': {
          await client.abortRetry();
          return;
        }

        case 'setModel': {
          await client.setModel(msg.provider, msg.modelId);
          const [state, thinkingLevels, stats] = await Promise.all([
            client.getState(),
            client.getAvailableThinkingLevels(),
            client.getSessionStats().catch(() => undefined),
          ]);
          this.broadcast({ type: 'stateUpdate', state, thinkingLevels, stats });
          this.deps.onStatusChanged();
          return;
        }

        case 'setThinkingLevel': {
          await client.setThinkingLevel(msg.level);
          const [state, thinkingLevels, stats] = await Promise.all([
            client.getState(),
            client.getAvailableThinkingLevels(),
            client.getSessionStats().catch(() => undefined),
          ]);
          this.broadcast({ type: 'stateUpdate', state, thinkingLevels, stats });
          this.deps.onStatusChanged();
          return;
        }

        case 'newSession': {
          const res = await client.newSession();
          if (res.cancelled) {
            this.broadcast({ type: 'toast', level: 'warning', message: 'New session cancelled by extension.' });
          } else {
            this.autoNamedSessions.delete('active');
            await this.syncStateAndMessages();
          }
          return;
        }

        case 'switchSession': {
          const res = await client.switchSession(msg.sessionPath);
          if (res.cancelled) {
            this.broadcast({ type: 'toast', level: 'warning', message: 'Session switch cancelled by extension.' });
          } else {
            await this.syncAll();
          }
          return;
        }

        case 'deleteSession': {
          const config = this.deps.configService.getSnapshot();
          deletePiSessionFile(
            msg.sessionPath,
            config.agentDir,
            config.vscodeSettings.sessionDir || config.globalSettings.sessionDir,
          );
          const sessions = listPiSessions(
            config.agentDir,
            config.vscodeSettings.sessionDir || config.globalSettings.sessionDir,
            config.workspaceDir,
          );
          this.broadcast({ type: 'sessionsUpdate', sessions });
          return;
        }

        case 'renameSession': {
          await client.setSessionName(msg.name);
          await this.syncStateAndMessages();
          return;
        }

        case 'editLastPrompt': {
          await client.ensureStarted();
          const st = await client.getState();
          if (st.isStreaming) {
            await client.clearQueue().catch(() => undefined);
            await client.abort();
          }
          const candidates = await client.getForkMessages();
          if (!candidates.length) {
            this.broadcast({ type: 'toast', level: 'info', message: 'No prompt available to edit yet.' });
            return;
          }
          const last = candidates[candidates.length - 1];
          const res = await client.fork(last.entryId);
          if (res.cancelled) {
            this.broadcast({ type: 'toast', level: 'warning', message: 'Edit cancelled by extension.' });
            return;
          }
          await this.syncAll();
          this.postToSurface(surface, { type: 'setComposerText', text: res.text || last.text });
          return;
        }

        case 'forkSession': {
          let entryId = msg.entryId;
          if (!entryId) {
            const candidates = await client.getForkMessages();
            if (!candidates.length) {
              this.broadcast({ type: 'toast', level: 'info', message: 'No user messages available to fork from yet.' });
              return;
            }
            const picked = await vscode.window.showQuickPick(
              candidates.map((c) => ({
                label: c.text.replace(/\s+/g, ' ').slice(0, 80),
                description: c.entryId,
                entryId: c.entryId,
              })),
              { title: 'Fork Pi Session from Message' },
            );
            if (!picked) {
              return;
            }
            entryId = picked.entryId;
          }
          const res = await client.fork(entryId);
          if (!res.cancelled) {
            await this.syncAll();
            if (res.text) {
              this.postToSurface(surface, { type: 'setComposerText', text: res.text });
            }
            this.broadcast({ type: 'toast', level: 'info', message: 'Forked into a new Pi session.' });
          }
          return;
        }

        case 'cloneSession': {
          const res = await client.clone();
          if (!res.cancelled) {
            await this.syncAll();
            this.broadcast({ type: 'toast', level: 'info', message: 'Cloned active branch into a new Pi session.' });
          }
          return;
        }

        case 'compact': {
          const result = await client.compact(msg.customInstructions);
          await this.syncStateAndMessages();
          this.broadcast({
            type: 'toast',
            level: 'info',
            message: `Compacted context (${result.tokensBefore.toLocaleString()} → ~${(
              result.estimatedTokensAfter ?? 0
            ).toLocaleString()} tokens).`,
          });
          return;
        }

        case 'exportHtml': {
          const res = await client.exportHtml();
          const uri = vscode.Uri.file(res.path);
          this.broadcast({ type: 'toast', level: 'info', message: `Exported session to ${res.path}` });
          await vscode.env.openExternal(uri);
          return;
        }

        case 'refreshSessions': {
          const config = this.deps.configService.getSnapshot();
          const sessions = listPiSessions(
            config.agentDir,
            config.vscodeSettings.sessionDir || config.globalSettings.sessionDir,
            config.workspaceDir,
          );
          this.broadcast({ type: 'sessionsUpdate', sessions });
          return;
        }

        case 'refreshConfig': {
          this.setupProviderConfigWatcher();
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          return;
        }

        case 'searchFiles': {
          const query = msg.query.trim();
          const pattern = query ? `**/*${query.replace(/[*?{}[\]]/g, '')}*` : '**/*';
          const uris = await vscode.workspace.findFiles(
            pattern,
            '{**/node_modules/**,**/.git/**,**/dist/**,**/build/**,**/.next/**}',
            25,
          );
          const files = uris.map((u) => vscode.workspace.asRelativePath(u, false));
          this.postToSurface(surface, { type: 'workspaceFiles', query: msg.query, files });
          return;
        }

        case 'attachCurrentFile': {
          const editor = vscode.window.activeTextEditor;
          if (!editor) {
            this.broadcast({ type: 'toast', level: 'info', message: 'No active editor file to attach.' });
            return;
          }
          const rel = vscode.workspace.asRelativePath(editor.document.uri, false);
          this.postToSurface(surface, { type: 'injectContext', text: `@${rel} ` });
          return;
        }

        case 'attachSelection': {
          const editor = vscode.window.activeTextEditor;
          if (!editor || editor.selection.isEmpty) {
            this.broadcast({ type: 'toast', level: 'info', message: 'Select code in an editor first.' });
            return;
          }
          const rel = vscode.workspace.asRelativePath(editor.document.uri, false);
          const startLine = editor.selection.start.line + 1;
          const endLine = editor.selection.end.line + 1;
          const selected = editor.document.getText(editor.selection);
          const lang = editor.document.languageId;
          const snippet = `Context from \`${rel}:${startLine}-${endLine}\`:\n\`\`\`${lang}\n${selected}\n\`\`\`\n\n`;
          this.postToSurface(surface, { type: 'injectContext', text: snippet });
          return;
        }

        case 'openFile': {
          const rawPath = msg.path.trim();
          const wsRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
          const resolved = path.isAbsolute(rawPath)
            ? rawPath
            : wsRoot
              ? path.resolve(wsRoot, rawPath)
              : rawPath;
          if (!fs.existsSync(resolved)) {
            this.broadcast({ type: 'toast', level: 'warning', message: `File not found: ${resolved}` });
            return;
          }
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(resolved));
          const editor = await vscode.window.showTextDocument(doc, { preview: false });
          if (msg.line && msg.line > 0) {
            const pos = new vscode.Position(msg.line - 1, 0);
            editor.selection = new vscode.Selection(pos, pos);
            editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
          }
          return;
        }

        case 'insertCode': {
          const editor = vscode.window.activeTextEditor;
          if (!editor) {
            await vscode.env.clipboard.writeText(msg.code);
            this.broadcast({ type: 'toast', level: 'info', message: 'Copied code to clipboard (no active editor).' });
            return;
          }
          await editor.edit((eb) => {
            eb.replace(editor.selection, msg.code);
          });
          return;
        }

        case 'openInEditorTab':
          this.openInEditorTab('chat');
          return;

        case 'restartRuntime':
          await this.reloadRuntimeAndSync('Pi runtime restarted and configuration reloaded.');
          return;

        case 'showLogs':
          this.deps.showLogs();
          return;

        case 'extensionUiResponse': {
          const resolver = this.pendingDialogs.get(msg.response.id);
          if (resolver) {
            this.pendingDialogs.delete(msg.response.id);
            resolver(msg.response);
          } else {
            client.sendExtensionUiResponse(msg.response);
          }
          return;
        }

        // ---- Settings & Resource Management ----

        case 'saveProviderApiKey': {
          this.deps.configService.saveProviderApiKey(msg.providerId, msg.key, msg.extraEnv);
          this.markProviderConfigObserved();
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          await this.reloadRuntimeAndSync(`Saved credentials for ${msg.providerId} and refreshed available models.`);
          return;
        }

        case 'removeProviderCredential': {
          this.deps.configService.removeProviderCredential(msg.providerId);
          this.markProviderConfigObserved();
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          await this.reloadRuntimeAndSync(`Removed stored credential for ${msg.providerId} and refreshed available models.`);
          return;
        }

        case 'oauthLoginProvider': {
          this.deps.cliRunner.runInteractiveInTerminal(`Pi Login: ${msg.providerId}`, [
            'auth',
            'login',
            msg.providerId,
          ]);
          this.broadcast({
            type: 'toast',
            level: 'info',
            message: `Opened terminal to sign in to ${msg.providerId}. Refresh or restart Pi once finished.`,
          });
          return;
        }

        case 'updatePiSettings': {
          this.deps.configService.updateSettings(msg.scope, msg.patch);
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          this.broadcast({ type: 'toast', level: 'info', message: `Updated ${msg.scope} Pi settings.` });
          return;
        }

        case 'toggleBuiltinExtension': {
          this.deps.configService.toggleBuiltinExtension(msg.name, msg.enabled, msg.scope);
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          this.broadcast({
            type: 'toast',
            level: 'info',
            message: `${msg.enabled ? 'Enabled' : 'Disabled'} builtin:${msg.name}. Restart Pi to apply.`,
          });
          return;
        }

        case 'saveModelsJson': {
          this.deps.configService.saveModelsJson(msg.modelsJson);
          this.markProviderConfigObserved();
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          await this.reloadRuntimeAndSync('Saved models.json and refreshed available models.');
          return;
        }

        case 'saveCustomProvider': {
          this.deps.configService.saveCustomProvider(msg.provider);
          this.markProviderConfigObserved();
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          if (msg.reload !== false) {
            await this.reloadRuntimeAndSync(`Saved custom provider "${msg.provider.id}" and reloaded Pi models.`);
          } else {
            this.broadcast({
              type: 'toast',
              level: 'info',
              message: `Saved custom provider "${msg.provider.id}". Reload Pi to use its models.`,
            });
          }
          return;
        }

        case 'removeCustomProvider': {
          this.deps.configService.removeCustomProvider(msg.providerId);
          this.markProviderConfigObserved();
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          await this.reloadRuntimeAndSync(`Removed custom provider "${msg.providerId}" and refreshed available models.`);
          return;
        }

        case 'saveMcpServer': {
          this.deps.configService.saveMcpServer(msg.scope, msg.name, msg.config);
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          this.broadcast({
            type: 'toast',
            level: 'info',
            message: `Saved ${msg.scope} MCP server "${msg.name}". Restart Pi to connect.`,
          });
          return;
        }

        case 'removeMcpServer': {
          this.deps.configService.removeMcpServer(msg.scope, msg.name);
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          this.broadcast({ type: 'toast', level: 'info', message: `Removed MCP server "${msg.name}".` });
          return;
        }

        case 'mcpLogin': {
          this.deps.cliRunner.runInteractiveInTerminal(`Pi MCP Login: ${msg.serverName}`, [
            'mcp',
            'login',
            msg.serverName,
          ]);
          return;
        }

        case 'mcpDiagnose': {
          const res = await this.deps.cliRunner.run(['mcp', 'list']);
          this.postToSurface(surface, {
            type: 'cliActionResult',
            actionId: msg.actionId,
            success: res.exitCode === 0,
            output: [res.stdout, res.stderr].filter(Boolean).join('\n') || '(no output)',
          });
          return;
        }

        case 'saveRuleDocument': {
          this.deps.configService.saveRuleDocument(msg.filePath, msg.content);
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          this.broadcast({ type: 'toast', level: 'info', message: `Saved ${path.basename(msg.filePath)}.` });
          return;
        }

        case 'deleteRuleDocument': {
          this.deps.configService.deleteRuleDocument(msg.filePath);
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          this.broadcast({ type: 'toast', level: 'info', message: `Deleted ${path.basename(msg.filePath)}.` });
          return;
        }

        case 'createResource': {
          const createdPath = this.deps.configService.createStarterResource(msg.scope, msg.kind, msg.name);
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(createdPath));
          await vscode.window.showTextDocument(doc, { preview: false });
          return;
        }

        case 'installPackage': {
          const args = ['install', msg.source];
          if (msg.local) {
            args.push('-l');
          }
          const res = await this.deps.cliRunner.run(args, 180000);
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          this.postToSurface(surface, {
            type: 'cliActionResult',
            actionId: msg.actionId,
            success: res.exitCode === 0,
            output: [res.stdout, res.stderr].filter(Boolean).join('\n') || (res.exitCode === 0 ? 'Installed.' : 'Failed.'),
          });
          return;
        }

        case 'removePackage': {
          const args = ['remove', msg.source];
          if (msg.local) {
            args.push('-l');
          }
          const res = await this.deps.cliRunner.run(args, 120000);
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          this.postToSurface(surface, {
            type: 'cliActionResult',
            actionId: msg.actionId,
            success: res.exitCode === 0,
            output: [res.stdout, res.stderr].filter(Boolean).join('\n') || (res.exitCode === 0 ? 'Removed.' : 'Failed.'),
          });
          return;
        }

        case 'updatePackages': {
          const res = await this.deps.cliRunner.run(['update', '--extensions'], 180000);
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          this.postToSurface(surface, {
            type: 'cliActionResult',
            actionId: msg.actionId,
            success: res.exitCode === 0,
            output: [res.stdout, res.stderr].filter(Boolean).join('\n') || 'Done.',
          });
          return;
        }

        case 'updateVscodeSetting': {
          const cfg = vscode.workspace.getConfiguration('pi');
          await cfg.update(msg.key, msg.value, vscode.ConfigurationTarget.Global);
          this.setupProviderConfigWatcher();
          this.broadcast({ type: 'configUpdate', config: this.deps.configService.getSnapshot() });
          this.broadcast({ type: 'toast', level: 'info', message: `Updated VS Code setting pi.${msg.key}.` });
          return;
        }
      }
    } catch (err) {
      this.broadcast({
        type: 'toast',
        level: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private getHtmlForWebview(webview: vscode.Webview): string {
    const webviewDist = vscode.Uri.joinPath(this.deps.context.extensionUri, 'dist', 'webview');
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(webviewDist, 'assets', 'index.js'));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(webviewDist, 'assets', 'index.css'));
    const nonce = crypto.randomBytes(16).toString('hex');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data: https:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'; font-src ${webview.cspSource};" />
  <link href="${styleUri}" rel="stylesheet" />
  <title>Pi Coding Agent</title>
</head>
<body>
  <div id="root"></div>
  <script type="module" nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}
