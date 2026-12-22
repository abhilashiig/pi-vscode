import * as path from 'path';
import * as vscode from 'vscode';
import { PiCliRunner } from '../pi/cliRunner';
import { PiRpcClient } from '../pi/rpcClient';
import { generateSessionNameFromPrompt } from '../pi/sessionStore';
import {
  ExtensionUiDialogRequest,
  ExtensionUiResponse,
  PiSessionEvent,
  ThinkingLevel,
} from '../pi/types';

export interface PiChatParticipantDeps {
  getRpcClient: () => PiRpcClient;
  cliRunner: PiCliRunner;
  restartRuntime: () => Promise<void>;
  onSyncUi?: () => void;
}

/**
 * Native VS Code dialog fallback for Pi extension UI requests (select, confirm, input, editor).
 * Used when a prompt originates from the native @pi Chat Participant or when the Webview is hidden.
 */
export async function handleExtensionDialogNative(
  req: ExtensionUiDialogRequest,
): Promise<ExtensionUiResponse> {
  if (req.method === 'select') {
    const picked = await vscode.window.showQuickPick(req.options, {
      title: `Pi Extension: ${req.title}`,
      placeHolder: req.title,
      ignoreFocusOut: true,
    });
    if (picked === undefined) {
      return { type: 'extension_ui_response', id: req.id, cancelled: true };
    }
    return { type: 'extension_ui_response', id: req.id, value: picked };
  }

  if (req.method === 'confirm') {
    const choice = await vscode.window.showWarningMessage(
      req.message ? `${req.title}\n\n${req.message}` : req.title,
      { modal: true },
      'Confirm',
      'Decline',
    );
    if (choice === 'Confirm') {
      return { type: 'extension_ui_response', id: req.id, confirmed: true };
    }
    if (choice === 'Decline') {
      return { type: 'extension_ui_response', id: req.id, confirmed: false };
    }
    return { type: 'extension_ui_response', id: req.id, cancelled: true };
  }

  if (req.method === 'input') {
    const value = await vscode.window.showInputBox({
      title: `Pi Extension: ${req.title}`,
      prompt: req.title,
      placeHolder: req.placeholder,
      ignoreFocusOut: true,
    });
    if (value === undefined) {
      return { type: 'extension_ui_response', id: req.id, cancelled: true };
    }
    return { type: 'extension_ui_response', id: req.id, value };
  }

  // editor
  const value = await vscode.window.showInputBox({
    title: `Pi Extension: ${req.title}`,
    prompt: `${req.title} (single-line fallback; open the Pi sidebar for multi-line editor)`,
    value: req.prefill ?? '',
    ignoreFocusOut: true,
  });
  if (value === undefined) {
    return { type: 'extension_ui_response', id: req.id, cancelled: true };
  }
  return { type: 'extension_ui_response', id: req.id, value };
}

async function buildPromptWithReferences(request: vscode.ChatRequest): Promise<string> {
  const parts: string[] = [];

  if (request.references?.length) {
    const contextSnippets: string[] = [];
    for (const ref of request.references) {
      const val = ref.value;
      if (val instanceof vscode.Uri) {
        const rel = vscode.workspace.asRelativePath(val, false);
        contextSnippets.push(`- File: \`${rel}\``);
      } else if (val instanceof vscode.Location) {
        const rel = vscode.workspace.asRelativePath(val.uri, false);
        const startLine = val.range.start.line + 1;
        const endLine = val.range.end.line + 1;
        try {
          const doc = await vscode.workspace.openTextDocument(val.uri);
          const snippet = doc.getText(val.range);
          contextSnippets.push(
            `- Selection from \`${rel}:${startLine}-${endLine}\`:\n\`\`\`${doc.languageId}\n${snippet}\n\`\`\``,
          );
        } catch {
          contextSnippets.push(`- Location: \`${rel}:${startLine}-${endLine}\``);
        }
      } else if (typeof val === 'string' && val.trim()) {
        contextSnippets.push(`- Reference (${ref.id}): ${val}`);
      }
    }

    if (contextSnippets.length > 0) {
      parts.push(`Attached VS Code context:\n${contextSnippets.join('\n')}\n`);
    }
  }

  parts.push(request.prompt.trim());
  return parts.filter(Boolean).join('\n');
}

function formatToolArgsPreview(args: Record<string, unknown>): string {
  if (typeof args.path === 'string') {
    return args.path;
  }
  if (typeof args.command === 'string') {
    return args.command.length > 80 ? `${args.command.slice(0, 77)}...` : args.command;
  }
  if (typeof args.pattern === 'string') {
    return args.pattern;
  }
  const keys = Object.keys(args);
  return keys.length ? keys.slice(0, 3).join(', ') : '';
}

export function registerPiChatParticipant(
  context: vscode.ExtensionContext,
  deps: PiChatParticipantDeps,
): vscode.Disposable | null {
  if (!vscode.chat || typeof vscode.chat.createChatParticipant !== 'function') {
    return null;
  }

  const handler: vscode.ChatRequestHandler = async (
    request,
    _chatContext,
    stream,
    token,
  ): Promise<vscode.ChatResult> => {
    const client = deps.getRpcClient();

    try {
      await client.ensureStarted();
    } catch (err) {
      stream.markdown(
        `Failed to start Pi runtime: ${err instanceof Error ? err.message : String(err)}\n\nOpen **Pi: Open Settings & Providers** to configure your runtime or API keys.`,
      );
      return { metadata: { command: request.command, error: true } };
    }

    // Handle built-in @pi slash commands
    if (request.command === 'new') {
      const res = await client.newSession();
      stream.markdown(res.cancelled ? 'New session was cancelled by an extension.' : 'Started a fresh Pi session.');
      deps.onSyncUi?.();
      return { metadata: { command: 'new' } };
    }

    if (request.command === 'compact') {
      stream.progress('Compacting Pi conversation context...');
      const res = await client.compact(request.prompt.trim() || undefined);
      stream.markdown(
        `Compacted conversation context (${res.tokensBefore.toLocaleString()} tokens before${
          res.estimatedTokensAfter ? ` → ~${res.estimatedTokensAfter.toLocaleString()} tokens after` : ''
        }).`,
      );
      deps.onSyncUi?.();
      return { metadata: { command: 'compact' } };
    }

    if (request.command === 'reload') {
      stream.progress('Restarting Pi runtime...');
      await deps.restartRuntime();
      stream.markdown('Pi runtime restarted and reloaded settings, extensions, skills, and MCP servers.');
      deps.onSyncUi?.();
      return { metadata: { command: 'reload' } };
    }

    if (request.command === 'status') {
      const [state, stats] = await Promise.all([client.getState(), client.getSessionStats()]);
      const modelLabel = state.model ? `${state.model.provider}/${state.model.id}` : 'None selected';
      const ctx = stats.contextUsage
        ? `${stats.contextUsage.tokens?.toLocaleString() ?? '?'} / ${stats.contextUsage.contextWindow.toLocaleString()} (${
            stats.contextUsage.percent ?? '?'
          }%)`
        : 'N/A';
      stream.markdown(
        [
          `### Pi Session Status`,
          `- **Runtime**: ${client.runtime.description}`,
          `- **Model**: \`${modelLabel}\``,
          `- **Thinking**: \`${state.thinkingLevel}\``,
          `- **Session**: \`${state.sessionName || state.sessionId || 'ephemeral'}\``,
          `- **Context**: ${ctx}`,
          `- **Tokens**: ${stats.tokens.total.toLocaleString()} ($${stats.cost.toFixed(4)})`,
        ].join('\n'),
      );
      return { metadata: { command: 'status' } };
    }

    if (request.command === 'commands') {
      const commands = await client.getCommands();
      if (!commands.length) {
        stream.markdown('No custom extension commands, skills, or prompt templates discovered yet.');
      } else {
        const lines = commands.map(
          (c) => `- \`/${c.name}\` *(${c.source})*${c.description ? ` — ${c.description}` : ''}`,
        );
        stream.markdown(`### Available Pi Commands (${commands.length})\n\n${lines.join('\n')}`);
      }
      return { metadata: { command: 'commands' } };
    }

    if (request.command === 'model') {
      const query = request.prompt.trim();
      const models = await client.getAvailableModels();
      if (!query) {
        const state = await client.getState();
        const current = state.model ? `${state.model.provider}/${state.model.id}` : 'none';
        const sample = models.slice(0, 20).map((m) => `- \`${m.provider}/${m.id}\` (${m.name})`).join('\n');
        stream.markdown(
          `Current model: \`${current}\`\n\nPass \`/model provider/model-id\` to switch. Available models (${models.length}):\n\n${sample}`,
        );
        return { metadata: { command: 'model' } };
      }

      const lower = query.toLowerCase();
      const match =
        models.find((m) => `${m.provider}/${m.id}`.toLowerCase() === lower) ??
        models.find((m) => m.id.toLowerCase() === lower) ??
        models.find((m) => `${m.provider}/${m.id} ${m.name}`.toLowerCase().includes(lower));

      if (!match) {
        stream.markdown(`No matching model found for \`${query}\`.`);
        return { metadata: { command: 'model' } };
      }
      await client.setModel(match.provider, match.id);
      stream.markdown(`Switched Pi model to \`${match.provider}/${match.id}\` (${match.name}).`);
      deps.onSyncUi?.();
      return { metadata: { command: 'model' } };
    }

    if (request.command === 'thinking') {
      const level = request.prompt.trim() as ThinkingLevel;
      const available = await client.getAvailableThinkingLevels();
      if (!level || !available.includes(level)) {
        stream.markdown(`Available thinking levels for the active model: ${available.map((l) => `\`${l}\``).join(', ')}`);
        return { metadata: { command: 'thinking' } };
      }
      await client.setThinkingLevel(level);
      stream.markdown(`Thinking level set to \`${level}\`.`);
      deps.onSyncUi?.();
      return { metadata: { command: 'thinking' } };
    }

    // Standard prompt (or /extension-command /skill:... /prompt-template!)
    const promptText = await buildPromptWithReferences(request);
    if (!promptText) {
      stream.markdown('Type a prompt or `/commands` to see available Pi extension commands and skills.');
      return { metadata: {} };
    }

    stream.progress('Pi is thinking...');

    // Auto-generate a readable session name via current model (--thinking off) if still unnamed
    void (async () => {
      try {
        const st = await client.getState();
        if (st.sessionName?.trim()) {
          return;
        }
        const origKey = st.sessionId || st.sessionFile || 'active';
        const generated = st.model
          ? await deps.cliRunner.generateSessionTitle(st.model, request.prompt)
          : null;
        const finalName = generated || generateSessionNameFromPrompt(request.prompt);
        const latest = await client.getState();
        const latestKey = latest.sessionId || latest.sessionFile || 'active';
        if (finalName && latestKey === origKey && !latest.sessionName?.trim()) {
          await client.setSessionName(finalName);
          deps.onSyncUi?.();
        }
      } catch {
        // ignore title generation errors
      }
    })();

    return new Promise<vscode.ChatResult>((resolve) => {
      let settled = false;
      let emittedText = false;
      let thinkingReported = false;

      const finish = (result: vscode.ChatResult) => {
        if (settled) {
          return;
        }
        settled = true;
        client.off('event', onEvent);
        cancelSub.dispose();
        deps.onSyncUi?.();
        resolve(result);
      };

      const cancelSub = token.onCancellationRequested(() => {
        void client.abort().finally(() => {
          stream.markdown('\n\n*(Aborted)*');
          finish({ metadata: { aborted: true } });
        });
      });

      const onEvent = (event: PiSessionEvent) => {
        if (event.type === 'message_update') {
          const inner = (event as Extract<PiSessionEvent, { type: 'message_update' }>).assistantMessageEvent;
          if (inner.type === 'text_delta') {
            emittedText = true;
            stream.markdown(inner.delta);
          } else if (inner.type === 'thinking_delta' && !thinkingReported) {
            thinkingReported = true;
            stream.progress('Reasoning...');
          }
        } else if (event.type === 'tool_execution_start') {
          const ev = event as Extract<PiSessionEvent, { type: 'tool_execution_start' }>;
          const preview = formatToolArgsPreview(ev.args ?? {});
          stream.progress(`Running \`${ev.toolName}\`${preview ? `: ${preview}` : ''}...`);
          if (typeof ev.args?.path === 'string') {
            const absPath = path.isAbsolute(ev.args.path)
              ? ev.args.path
              : path.join(client.cwd, ev.args.path);
            stream.reference(vscode.Uri.file(absPath));
          }
        } else if (event.type === 'tool_execution_end') {
          const ev = event as Extract<PiSessionEvent, { type: 'tool_execution_end' }>;
          if (ev.isError) {
            stream.markdown(`\n> Tool \`${ev.toolName}\` reported an error.\n\n`);
          }
        } else if (event.type === 'auto_retry_start') {
          const ev = event as Extract<PiSessionEvent, { type: 'auto_retry_start' }>;
          stream.progress(`Retrying (${ev.attempt}/${ev.maxAttempts}): ${ev.errorMessage}`);
        } else if (event.type === 'compaction_start') {
          stream.progress('Compacting conversation context...');
        } else if (event.type === 'message_end') {
          const msg = (event as Extract<PiSessionEvent, { type: 'message_end' }>).message;
          if (msg && msg.role === 'assistant' && 'stopReason' in msg && msg.stopReason === 'error' && msg.errorMessage) {
            stream.markdown(`\n\n**Error:** ${msg.errorMessage}`);
          }
        } else if (event.type === 'agent_settled') {
          const ev = event as Extract<PiSessionEvent, { type: 'agent_settled' }>;
          finish({ metadata: { aborted: ev.aborted } });
        }
      };

      client.on('event', onEvent);

      client
        .prompt(promptText)
        .then((res) => {
          if (res.disposition === 'handled') {
            if (!emittedText) {
              stream.markdown('*(Command handled by Pi extension)*');
            }
            finish({ metadata: { handled: true } });
          }
        })
        .catch((err) => {
          stream.markdown(`**Pi Error:** ${err instanceof Error ? err.message : String(err)}`);
          finish({ metadata: { error: true } });
        });
    });
  };

  const participant = vscode.chat.createChatParticipant('pi-vscode.pi', handler);
  participant.iconPath = vscode.Uri.joinPath(context.extensionUri, 'media', 'pi-icon.svg');
  return participant;
}
