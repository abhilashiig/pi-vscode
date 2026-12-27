import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import { EventEmitter } from 'events';
import { JsonlStreamParser, serializeJsonlRecord } from './jsonlFraming';
import {
  AgentMessage,
  BashCommandResult,
  CompactResult,
  ExtensionUiDialogRequest,
  ExtensionUiFireAndForgetRequest,
  ExtensionUiRequest,
  ExtensionUiResponse,
  ForkMessageCandidate,
  ImageContent,
  PiModel,
  PiSessionEvent,
  QueueMode,
  ResolvedPiRuntime,
  RpcResponse,
  SessionState,
  SessionStats,
  SlashCommandInfo,
  StreamingBehavior,
  ThinkingLevel,
} from './types';

export interface PiRpcClientOptions {
  runtime: ResolvedPiRuntime;
  cwd: string;
  agentDir?: string;
  sessionDir?: string;
  autoApproveProject?: boolean;
  extraArgs?: string[];
  onLog?: (line: string) => void;
}

interface PendingRequest {
  command: string;
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer?: NodeJS.Timeout;
}

export type ExtensionDialogHandler = (request: ExtensionUiDialogRequest) => Promise<ExtensionUiResponse>;

export class PiRpcClient extends EventEmitter {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private parser: JsonlStreamParser;
  private readonly pending = new Map<string, PendingRequest>();
  private reqCounter = 0;
  private stderrLines: string[] = [];
  private disposed = false;
  private startingPromise: Promise<void> | null = null;
  private dialogHandler?: ExtensionDialogHandler;

  constructor(private options: PiRpcClientOptions) {
    super();
    this.parser = new JsonlStreamParser(
      (record) => this.handleRecord(record),
      (rawLine, err) => {
        this.log(`[rpc-parse-warn] ${err.message}: ${rawLine.slice(0, 200)}`);
      },
    );
  }

  get runtime(): ResolvedPiRuntime {
    return this.options.runtime;
  }

  get cwd(): string {
    return this.options.cwd;
  }

  get isRunning(): boolean {
    return this.proc !== null && this.proc.exitCode === null && !this.proc.killed;
  }

  get recentStderr(): string[] {
    return [...this.stderrLines];
  }

  setExtensionDialogHandler(handler: ExtensionDialogHandler | undefined): void {
    this.dialogHandler = handler;
  }

  updateOptions(partial: Partial<PiRpcClientOptions>): void {
    this.options = { ...this.options, ...partial };
  }

  async ensureStarted(): Promise<void> {
    if (this.isRunning) {
      return;
    }
    if (this.startingPromise) {
      return this.startingPromise;
    }
    this.startingPromise = this.startInternal().finally(() => {
      this.startingPromise = null;
    });
    return this.startingPromise;
  }

  async restart(newOptions?: Partial<PiRpcClientOptions>): Promise<void> {
    if (newOptions) {
      this.options = { ...this.options, ...newOptions };
    }
    await this.stop();
    this.disposed = false;
    await this.ensureStarted();
  }

  private async startInternal(): Promise<void> {
    this.parser.reset();
    this.stderrLines = [];

    const args: string[] = [...this.options.runtime.argsPrefix, '--mode', 'rpc'];

    if (this.options.agentDir) {
      args.push('--agent-dir', this.options.agentDir);
    }
    if (this.options.sessionDir) {
      args.push('--session-dir', this.options.sessionDir);
    }
    if (this.options.autoApproveProject) {
      args.push('--approve');
    }
    if (this.options.extraArgs?.length) {
      args.push(...this.options.extraArgs);
    }

    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...this.options.runtime.envOverrides,
    };
    if (this.options.agentDir) {
      env.PI_CODING_AGENT_DIR = this.options.agentDir;
    }

    this.log(`Starting Pi RPC: ${this.options.runtime.command} ${args.join(' ')} (cwd=${this.options.cwd})`);

    const child = spawn(this.options.runtime.command, args, {
      cwd: this.options.cwd,
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    this.proc = child;

    child.stdout.on('data', (chunk: Buffer) => {
      this.parser.push(chunk);
    });

    child.stderr.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      for (const line of text.split(/\r?\n/)) {
        if (line.trim()) {
          this.stderrLines.push(line);
          if (this.stderrLines.length > 100) {
            this.stderrLines.shift();
          }
          this.log(`[stderr] ${line}`);
        }
      }
    });

    child.on('error', (err) => {
      this.log(`[process-error] ${err.message}`);
      this.failAllPending(new Error(`Pi process error: ${err.message}`));
      this.emit('error', err);
    });

    child.on('exit', (code, signal) => {
      this.parser.flush();
      const wasActive = this.proc === child;
      if (wasActive) {
        this.proc = null;
      }
      if (this.disposed) {
        this.log(`Pi RPC process stopped cleanly (code=${code ?? 'null'}, signal=${signal ?? 'null'})`);
        return;
      }
      const stderrSummary = this.stderrLines.slice(-8).join('\n');
      const exitMsg = `Pi RPC process exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})${
        stderrSummary ? `\n${stderrSummary}` : ''
      }`;
      this.log(exitMsg);
      this.failAllPending(new Error(exitMsg));
      this.emit('exit', { code, signal, stderr: stderrSummary });
    });

    // Verify readiness with an initial get_state handshake
    await this.sendCommand<SessionState>('get_state', {}, 30000);
    this.emit('ready');
  }

  async stop(): Promise<void> {
    this.disposed = true;
    const child = this.proc;
    if (!child) {
      return;
    }
    this.proc = null;
    this.failAllPending(new Error('Pi RPC client stopped'));

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      const killTimer = setTimeout(() => {
        try {
          child.kill('SIGTERM');
        } catch {
          // ignore
        }
        setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // ignore
          }
          done();
        }, 1500);
      }, 2500);

      child.once('exit', () => {
        clearTimeout(killTimer);
        done();
      });

      try {
        child.stdin.end();
      } catch {
        clearTimeout(killTimer);
        done();
      }
    });
  }

  private handleRecord(record: Record<string, unknown>): void {
    const type = record.type;

    if (type === 'response') {
      const resp = record as unknown as RpcResponse;
      if (resp.id && this.pending.has(resp.id)) {
        const entry = this.pending.get(resp.id)!;
        this.pending.delete(resp.id);
        if (entry.timer) {
          clearTimeout(entry.timer);
        }
        if (resp.success) {
          entry.resolve(resp.data);
        } else {
          entry.reject(new Error(resp.error || `RPC command "${resp.command}" failed`));
        }
      } else if (!resp.success) {
        this.log(`[rpc-uncorrelated-error] ${resp.command}: ${resp.error}`);
      }
      return;
    }

    if (type === 'extension_ui_request') {
      const uiReq = record as unknown as ExtensionUiRequest;
      void this.handleExtensionUiRequest(uiReq);
      return;
    }

    this.emit('event', record as PiSessionEvent);
  }

  private async handleExtensionUiRequest(req: ExtensionUiRequest): Promise<void> {
    if (
      req.method === 'select' ||
      req.method === 'confirm' ||
      req.method === 'input' ||
      req.method === 'editor'
    ) {
      if (this.dialogHandler) {
        try {
          const response = await this.dialogHandler(req);
          this.sendRaw(response);
        } catch (err) {
          this.log(`[extension-ui-error] ${err instanceof Error ? err.message : String(err)}`);
          this.sendRaw({ type: 'extension_ui_response', id: req.id, cancelled: true });
        }
      } else {
        this.emit('extensionUiDialog', req);
      }
      return;
    }

    // Fire-and-forget UI events (notify, setStatus, setWidget, setTitle, set_editor_text)
    this.emit('extensionUiNotification', req as ExtensionUiFireAndForgetRequest);
  }

  sendExtensionUiResponse(response: ExtensionUiResponse): void {
    this.sendRaw(response);
  }

  private sendRaw(payload: unknown): void {
    if (!this.proc || !this.proc.stdin.writable) {
      return;
    }
    const line = serializeJsonlRecord(payload);
    this.proc.stdin.write(line);
  }

  async sendCommand<T = unknown>(
    type: string,
    payload: Record<string, unknown> = {},
    timeoutMs = 120000,
  ): Promise<T> {
    if (!this.isRunning && type !== 'get_state') {
      await this.ensureStarted();
    }
    if (!this.proc || !this.proc.stdin.writable) {
      throw new Error('Pi RPC process is not running');
    }

    const id = `req-${++this.reqCounter}`;
    const record = { id, type, ...payload };

    return new Promise<T>((resolve, reject) => {
      const timer =
        timeoutMs > 0
          ? setTimeout(() => {
              this.pending.delete(id);
              reject(new Error(`RPC command "${type}" timed out after ${timeoutMs}ms`));
            }, timeoutMs)
          : undefined;

      this.pending.set(id, {
        command: type,
        resolve: resolve as (data: unknown) => void,
        reject,
        timer,
      });

      const ok = this.proc!.stdin.write(serializeJsonlRecord(record));
      if (!ok) {
        this.proc!.stdin.once('drain', () => {
          // backpressure drained
        });
      }
    });
  }

  private failAllPending(error: Error): void {
    for (const [, entry] of this.pending) {
      if (entry.timer) {
        clearTimeout(entry.timer);
      }
      entry.reject(error);
    }
    this.pending.clear();
  }

  private log(msg: string): void {
    this.options.onLog?.(msg);
  }

  // ---- Typed RPC Command Methods ----

  async prompt(
    message: string,
    options?: { images?: ImageContent[]; streamingBehavior?: StreamingBehavior },
  ): Promise<{ disposition: 'started' | 'queued' | 'handled' }> {
    const payload: Record<string, unknown> = { message };
    if (options?.images?.length) {
      payload.images = options.images;
    }
    if (options?.streamingBehavior) {
      payload.streamingBehavior = options.streamingBehavior;
    }
    return this.sendCommand('prompt', payload, 60000);
  }

  async steer(message: string, images?: ImageContent[]): Promise<{ disposition: 'queued' | 'handled' }> {
    const payload: Record<string, unknown> = { message };
    if (images?.length) {
      payload.images = images;
    }
    return this.sendCommand('steer', payload);
  }

  async followUp(message: string, images?: ImageContent[]): Promise<{ disposition: 'queued' | 'handled' }> {
    const payload: Record<string, unknown> = { message };
    if (images?.length) {
      payload.images = images;
    }
    return this.sendCommand('follow_up', payload);
  }

  async abort(): Promise<void> {
    await this.sendCommand('abort', {}, 30000);
  }

  async clearQueue(): Promise<{ steering: string[]; followUp: string[] }> {
    return this.sendCommand('clear_queue');
  }

  async newSession(parentSession?: string): Promise<{ cancelled: boolean }> {
    const payload: Record<string, unknown> = {};
    if (parentSession) {
      payload.parentSession = parentSession;
    }
    return this.sendCommand('new_session', payload);
  }

  async getState(): Promise<SessionState> {
    return this.sendCommand('get_state');
  }

  async getMessages(): Promise<AgentMessage[]> {
    const res = await this.sendCommand<{ messages: AgentMessage[] }>('get_messages');
    return res?.messages ?? [];
  }

  async setModel(provider: string, modelId: string): Promise<PiModel> {
    return this.sendCommand('set_model', { provider, modelId });
  }

  async cycleModel(): Promise<{ model: PiModel; thinkingLevel: ThinkingLevel; isScoped: boolean } | null> {
    return this.sendCommand('cycle_model');
  }

  async getAvailableModels(): Promise<PiModel[]> {
    const res = await this.sendCommand<{ models: PiModel[] }>('get_available_models');
    return res?.models ?? [];
  }

  async setThinkingLevel(level: ThinkingLevel): Promise<void> {
    await this.sendCommand('set_thinking_level', { level });
  }

  async cycleThinkingLevel(): Promise<{ level: ThinkingLevel } | null> {
    return this.sendCommand('cycle_thinking_level');
  }

  async getAvailableThinkingLevels(): Promise<ThinkingLevel[]> {
    const res = await this.sendCommand<{ levels: ThinkingLevel[] }>('get_available_thinking_levels');
    return res?.levels ?? ['off'];
  }

  async setSteeringMode(mode: QueueMode): Promise<void> {
    await this.sendCommand('set_steering_mode', { mode });
  }

  async setFollowUpMode(mode: QueueMode): Promise<void> {
    await this.sendCommand('set_follow_up_mode', { mode });
  }

  async compact(customInstructions?: string): Promise<CompactResult> {
    const payload: Record<string, unknown> = {};
    if (customInstructions) {
      payload.customInstructions = customInstructions;
    }
    return this.sendCommand('compact', payload, 300000);
  }

  async setAutoCompaction(enabled: boolean): Promise<void> {
    await this.sendCommand('set_auto_compaction', { enabled });
  }

  async setAutoRetry(enabled: boolean): Promise<void> {
    await this.sendCommand('set_auto_retry', { enabled });
  }

  async abortRetry(): Promise<void> {
    await this.sendCommand('abort_retry');
  }

  async bash(command: string, excludeFromContext = false): Promise<BashCommandResult> {
    return this.sendCommand('bash', { command, excludeFromContext }, 300000);
  }

  async abortBash(): Promise<void> {
    await this.sendCommand('abort_bash');
  }

  async getSessionStats(): Promise<SessionStats> {
    return this.sendCommand('get_session_stats');
  }

  async exportHtml(outputPath?: string): Promise<{ path: string }> {
    const payload: Record<string, unknown> = {};
    if (outputPath) {
      payload.outputPath = outputPath;
    }
    return this.sendCommand('export_html', payload);
  }

  async switchSession(sessionPath: string): Promise<{ cancelled: boolean }> {
    return this.sendCommand('switch_session', { sessionPath });
  }

  async fork(entryId: string): Promise<{ text: string; cancelled: boolean }> {
    return this.sendCommand('fork', { entryId });
  }

  async clone(): Promise<{ cancelled: boolean }> {
    return this.sendCommand('clone');
  }

  async getForkMessages(): Promise<ForkMessageCandidate[]> {
    const res = await this.sendCommand<{ messages: ForkMessageCandidate[] }>('get_fork_messages');
    return res?.messages ?? [];
  }

  async setSessionName(name: string): Promise<void> {
    await this.sendCommand('set_session_name', { name });
  }

  async getCommands(): Promise<SlashCommandInfo[]> {
    const res = await this.sendCommand<{ commands: SlashCommandInfo[] }>('get_commands');
    return res?.commands ?? [];
  }

  async getLastAssistantText(): Promise<string | null> {
    const res = await this.sendCommand<{ text: string | null }>('get_last_assistant_text');
    return res?.text ?? null;
  }
}
