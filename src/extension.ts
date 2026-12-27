import * as os from 'os';
import * as vscode from 'vscode';
import { registerPiChatParticipant } from './chat/chatParticipant';
import { PiCliRunner } from './pi/cliRunner';
import { normalizeRuntimeMode, PiConfigService, resolveAgentDir } from './pi/configService';
import { PiRpcClient } from './pi/rpcClient';
import { resolvePiRuntime } from './pi/runtimeResolver';
import { PiConfigSnapshot, ResolvedPiRuntime } from './pi/types';
import { PiWebviewController } from './webview/piWebviewController';

let rpcClient: PiRpcClient | undefined;

function readVscodePiSettings(): PiConfigSnapshot['vscodeSettings'] {
  const cfg = vscode.workspace.getConfiguration('pi');
  return {
    runtimeMode: normalizeRuntimeMode(cfg.get('runtimeMode', 'bundled')),
    executablePath: cfg.get<string>('executablePath', '').trim(),
    agentDir: cfg.get<string>('agentDir', '').trim(),
    sessionDir: cfg.get<string>('sessionDir', '').trim(),
    autoApproveProject: cfg.get<boolean>('autoApproveProject', true),
    extraArgs: cfg.get<string[]>('extraArgs', []),
    showStatusBar: cfg.get<boolean>('showStatusBar', true),
  };
}

function getWorkspaceRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

export function activate(context: vscode.ExtensionContext): void {
  const output = vscode.window.createOutputChannel('Pi Coding Agent');
  context.subscriptions.push(output);

  const log = (line: string) => {
    output.appendLine(`[${new Date().toISOString()}] ${line}`);
  };

  const resolveCurrentRuntime = (): ResolvedPiRuntime => {
    const settings = readVscodePiSettings();
    return resolvePiRuntime({
      extensionPath: context.extensionPath,
      runtimeMode: settings.runtimeMode,
      executablePath: settings.executablePath,
    });
  };

  const getCurrentAgentDir = () => resolveAgentDir(readVscodePiSettings().agentDir);
  const getCurrentCwd = () => getWorkspaceRoot() ?? os.homedir();

  const createRpcClient = (): PiRpcClient => {
    const settings = readVscodePiSettings();
    let runtime: ResolvedPiRuntime;
    try {
      runtime = resolveCurrentRuntime();
    } catch (err) {
      log(`Runtime resolution failed: ${err instanceof Error ? err.message : String(err)}`);
      runtime = {
        command: 'pi',
        argsPrefix: [],
        envOverrides: {},
        source: 'system',
        version: 'unavailable',
        description: err instanceof Error ? err.message : 'Pi runtime unavailable',
      };
    }

    const autoApprove = settings.autoApproveProject && vscode.workspace.isTrusted;
    return new PiRpcClient({
      runtime,
      cwd: getCurrentCwd(),
      agentDir: getCurrentAgentDir(),
      sessionDir: settings.sessionDir || undefined,
      autoApproveProject: autoApprove,
      extraArgs: settings.extraArgs,
      onLog: log,
    });
  };

  rpcClient = createRpcClient();

  const configService = new PiConfigService(
    getCurrentAgentDir,
    getWorkspaceRoot,
    readVscodePiSettings,
  );

  const cliRunner = new PiCliRunner(
    resolveCurrentRuntime,
    getCurrentAgentDir,
    getCurrentCwd,
    log,
  );

  // Status bar item (shows current model, thinking level, context %)
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 95);
  statusBar.command = 'pi.switchModel';
  context.subscriptions.push(statusBar);

  const updateStatusBar = async () => {
    const settings = readVscodePiSettings();
    if (!settings.showStatusBar) {
      statusBar.hide();
      return;
    }
    if (!rpcClient || !rpcClient.isRunning) {
      statusBar.text = '$(sparkle) Pi';
      statusBar.tooltip = 'Click to open Pi Coding Agent or switch model';
      statusBar.show();
      return;
    }
    try {
      const [state, stats] = await Promise.all([
        rpcClient.getState(),
        rpcClient.getSessionStats().catch(() => undefined),
      ]);
      const modelShort = state.model ? state.model.id : 'No model';
      const thinkBadge = state.thinkingLevel && state.thinkingLevel !== 'off' ? ` · ${state.thinkingLevel}` : '';
      const ctxBadge =
        stats?.contextUsage?.percent !== undefined && stats.contextUsage.percent !== null
          ? ` · ${Math.round(stats.contextUsage.percent)}%`
          : '';
      statusBar.text = `$(sparkle) Pi: ${modelShort}${thinkBadge}${ctxBadge}`;
      statusBar.tooltip = `${rpcClient.runtime.description}\nModel: ${
        state.model ? `${state.model.provider}/${state.model.id}` : 'None'
      }\nThinking: ${state.thinkingLevel}\nClick to switch model`;
      statusBar.show();
    } catch {
      statusBar.text = '$(sparkle) Pi';
      statusBar.show();
    }
  };

  let webviewController: PiWebviewController;

  const restartRuntime = async () => {
    const settings = readVscodePiSettings();
    const runtime = resolveCurrentRuntime();
    const autoApprove = settings.autoApproveProject && vscode.workspace.isTrusted;
    await rpcClient!.restart({
      runtime,
      cwd: getCurrentCwd(),
      agentDir: getCurrentAgentDir(),
      sessionDir: settings.sessionDir || undefined,
      autoApproveProject: autoApprove,
      extraArgs: settings.extraArgs,
    });
    await updateStatusBar();
  };

  webviewController = new PiWebviewController({
    context,
    getRpcClient: () => rpcClient!,
    configService,
    cliRunner,
    restartRuntime,
    showLogs: () => output.show(true),
    onStatusChanged: () => {
      void updateStatusBar();
    },
  });
  context.subscriptions.push(webviewController);

  // Register Sidebar Webview Provider
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(PiWebviewController.viewType, webviewController, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  );

  // Register Native VS Code @pi Chat Participant
  const participant = registerPiChatParticipant(context, {
    getRpcClient: () => rpcClient!,
    cliRunner,
    restartRuntime,
    onSyncUi: () => {
      void webviewController.syncStateAndMessages();
      void updateStatusBar();
    },
  });
  if (participant) {
    context.subscriptions.push(participant);
  }

  // Helper to format active editor selection
  const getSelectionMarkdown = (): string | null => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      return null;
    }
    const rel = vscode.workspace.asRelativePath(editor.document.uri, false);
    if (editor.selection.isEmpty) {
      return `@${rel} `;
    }
    const start = editor.selection.start.line + 1;
    const end = editor.selection.end.line + 1;
    const code = editor.document.getText(editor.selection);
    return `\`${rel}:${start}-${end}\`\n\`\`\`${editor.document.languageId}\n${code}\n\`\`\`\n\n`;
  };

  // Register VS Code Commands
  context.subscriptions.push(
    vscode.commands.registerCommand('pi.openChat', () => webviewController.openChatView()),
    vscode.commands.registerCommand('pi.openInEditor', () => webviewController.openInEditorTab('chat')),
    vscode.commands.registerCommand('pi.openSettings', () => webviewController.openSettingsView('providers')),
    vscode.commands.registerCommand('pi.showLogs', () => output.show(true)),
    vscode.commands.registerCommand('pi.restartRuntime', async () => {
      try {
        await restartRuntime();
        await webviewController.syncAll();
        void vscode.window.showInformationMessage('Pi runtime restarted.');
      } catch (err) {
        void vscode.window.showErrorMessage(`Failed to restart Pi: ${err instanceof Error ? err.message : String(err)}`);
      }
    }),
    vscode.commands.registerCommand('pi.newSession', async () => {
      await rpcClient!.ensureStarted();
      await rpcClient!.newSession();
      await webviewController.openChatView();
      await webviewController.syncStateAndMessages();
    }),
    vscode.commands.registerCommand('pi.compactContext', async () => {
      await rpcClient!.ensureStarted();
      const instructions = await vscode.window.showInputBox({
        title: 'Compact Pi Context',
        prompt: 'Optional focus instructions for compaction summary (leave blank for default)',
      });
      if (instructions === undefined) {
        return;
      }
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Compacting Pi context...' },
        async () => {
          await rpcClient!.compact(instructions.trim() || undefined);
          await webviewController.syncStateAndMessages();
        },
      );
    }),
    vscode.commands.registerCommand('pi.switchModel', async () => {
      await rpcClient!.ensureStarted();
      const [models, state] = await Promise.all([rpcClient!.getAvailableModels(), rpcClient!.getState()]);
      if (!models.length) {
        const action = await vscode.window.showWarningMessage(
          'No models available yet. Configure an AI provider in Pi Settings.',
          'Open Pi Settings',
        );
        if (action) {
          await webviewController.openSettingsView('providers');
        }
        return;
      }
      const items = models.map((m) => ({
        label: `${m.provider}/${m.id}`,
        description: m.name,
        detail: [
          m.contextWindow ? `${Math.round(m.contextWindow / 1000)}k ctx` : '',
          m.reasoning ? 'reasoning' : '',
          state.model?.provider === m.provider && state.model?.id === m.id ? '(active)' : '',
        ]
          .filter(Boolean)
          .join(' · '),
        model: m,
      }));
      const picked = await vscode.window.showQuickPick(items, {
        title: 'Select Pi Model',
        matchOnDescription: true,
        matchOnDetail: true,
      });
      if (picked) {
        await rpcClient!.setModel(picked.model.provider, picked.model.id);
        await webviewController.syncStateAndMessages();
        await updateStatusBar();
      }
    }),
    vscode.commands.registerCommand('pi.switchThinkingLevel', async () => {
      await rpcClient!.ensureStarted();
      const [levels, state] = await Promise.all([
        rpcClient!.getAvailableThinkingLevels(),
        rpcClient!.getState(),
      ]);
      const picked = await vscode.window.showQuickPick(
        levels.map((l) => ({
          label: l,
          description: l === state.thinkingLevel ? '(current)' : '',
        })),
        { title: 'Select Pi Thinking Level' },
      );
      if (picked) {
        await rpcClient!.setThinkingLevel(picked.label as typeof state.thinkingLevel);
        await webviewController.syncStateAndMessages();
        await updateStatusBar();
      }
    }),
    vscode.commands.registerCommand('pi.runCommand', async () => {
      await rpcClient!.ensureStarted();
      const commands = await rpcClient!.getCommands();
      if (!commands.length) {
        void vscode.window.showInformationMessage('No Pi extension commands, skills, or prompt templates discovered.');
        return;
      }
      const picked = await vscode.window.showQuickPick(
        commands.map((c) => ({
          label: `/${c.name}`,
          description: `[${c.source}] ${c.description ?? ''}`.trim(),
          detail: c.sourceInfo?.path,
          cmdName: c.name,
        })),
        { title: 'Run Pi Extension, Skill, or Prompt Command', matchOnDescription: true },
      );
      if (!picked) {
        return;
      }
      const extraArgs = await vscode.window.showInputBox({
        title: `/${picked.cmdName}`,
        prompt: 'Optional arguments for this command (leave empty to run immediately)',
      });
      if (extraArgs === undefined) {
        return;
      }
      const fullText = extraArgs.trim() ? `/${picked.cmdName} ${extraArgs.trim()}` : `/${picked.cmdName}`;
      await webviewController.injectContext(fullText, true);
    }),
    vscode.commands.registerCommand('pi.sendSelection', async () => {
      const snippet = getSelectionMarkdown();
      if (!snippet) {
        void vscode.window.showInformationMessage('Open a file or select code first.');
        return;
      }
      await webviewController.injectContext(snippet, false);
    }),
    vscode.commands.registerCommand('pi.explainSelection', async () => {
      const snippet = getSelectionMarkdown();
      if (!snippet) {
        return;
      }
      await webviewController.injectContext(`Explain this code clearly:\n\n${snippet}`, true);
    }),
    vscode.commands.registerCommand('pi.reviewSelection', async () => {
      const snippet = getSelectionMarkdown();
      if (!snippet) {
        return;
      }
      await webviewController.injectContext(
        `Review this code for bugs, edge cases, security issues, and improvements:\n\n${snippet}`,
        true,
      );
    }),
  );

  // React to VS Code configuration changes
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('pi')) {
        void updateStatusBar();
      }
    }),
  );

  void updateStatusBar();
}

export async function deactivate(): Promise<void> {
  if (rpcClient) {
    await rpcClient.stop();
    rpcClient = undefined;
  }
}
