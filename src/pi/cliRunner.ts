import { spawn } from 'child_process';
import * as vscode from 'vscode';
import { ResolvedPiRuntime } from './types';

export interface CliCommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/**
 * Runs one-shot Pi CLI management commands (install, remove, update, list, auth, mcp)
 * using the exact same resolved runtime (bundled or system) so every CLI management
 * capability works even when Pi CLI is not globally installed.
 */
export class PiCliRunner {
  constructor(
    private getRuntime: () => ResolvedPiRuntime,
    private getAgentDir: () => string,
    private getCwd: () => string,
    private log?: (msg: string) => void,
  ) {}

  async run(subArgs: string[], timeoutMs = 120000): Promise<CliCommandResult> {
    const runtime = this.getRuntime();
    const agentDir = this.getAgentDir();
    const cwd = this.getCwd();

    const args = [...runtime.argsPrefix, ...subArgs];
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...runtime.envOverrides,
      PI_CODING_AGENT_DIR: agentDir,
    };

    this.log?.(`[cli] ${runtime.command} ${args.join(' ')}`);

    return new Promise<CliCommandResult>((resolve, reject) => {
      const child = spawn(runtime.command, args, {
        cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });

      let stdout = '';
      let stderr = '';
      let finished = false;

      const timer = setTimeout(() => {
        if (!finished) {
          finished = true;
          try {
            child.kill('SIGTERM');
          } catch {
            // ignore
          }
          reject(new Error(`Pi CLI command timed out after ${timeoutMs}ms: pi ${subArgs.join(' ')}`));
        }
      }, timeoutMs);

      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8');
      });

      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
      });

      child.on('error', (err) => {
        if (!finished) {
          finished = true;
          clearTimeout(timer);
          reject(err);
        }
      });

      child.on('close', (code) => {
        if (!finished) {
          finished = true;
          clearTimeout(timer);
          resolve({ exitCode: code ?? 1, stdout, stderr });
        }
      });
    });
  }

  /**
   * Opens an interactive VS Code terminal running the resolved Pi runtime
   * for interactive browser/device OAuth login flows (`pi auth login <provider>`, `pi mcp login <server>`).
   */
  runInteractiveInTerminal(title: string, subArgs: string[]): vscode.Terminal {
    const runtime = this.getRuntime();
    const agentDir = this.getAgentDir();
    const cwd = this.getCwd();

    const env: Record<string, string> = {
      ...runtime.envOverrides,
      PI_CODING_AGENT_DIR: agentDir,
    };

    const terminal = vscode.window.createTerminal({
      name: title,
      cwd,
      env,
    });
    terminal.show(false);

    const quotedParts = [runtime.command, ...runtime.argsPrefix, ...subArgs].map((part) => {
      if (/^[a-zA-Z0-9_./:@=-]+$/.test(part)) {
        return part;
      }
      return `"${part.replace(/(["\\$`])/g, '\\$1')}"`;
    });

    terminal.sendText(quotedParts.join(' '), true);
    return terminal;
  }
}
