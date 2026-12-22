import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { ResolvedPiRuntime, RuntimeMode } from './types';

export interface RuntimeResolutionOptions {
  extensionPath: string;
  runtimeMode: RuntimeMode;
  executablePath?: string;
}

const MIN_NODE_MAJOR = 22;
const MIN_NODE_MINOR = 19;

export function parseNodeVersion(versionString: string): { major: number; minor: number; patch: number } | null {
  const match = versionString.trim().replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) {
    return null;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

export function isNodeVersionSupported(versionString: string): boolean {
  const parsed = parseNodeVersion(versionString);
  if (!parsed) {
    return false;
  }
  if (parsed.major > MIN_NODE_MAJOR) {
    return true;
  }
  return parsed.major === MIN_NODE_MAJOR && parsed.minor >= MIN_NODE_MINOR;
}

function readJsonSafe(filePath: string): Record<string, unknown> | null {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function findNodeRuntime(): { command: string; envOverrides: Record<string, string>; label: string } {
  // Prefer VS Code's built-in Electron Node binary when >= 22.19 so zero external Node install is required.
  if (process.versions.node && isNodeVersionSupported(process.versions.node)) {
    const isElectron = Boolean((process.versions as Record<string, string | undefined>).electron);
    return {
      command: process.execPath,
      envOverrides: isElectron ? { ELECTRON_RUN_AS_NODE: '1' } : {},
      label: isElectron ? `VS Code Node v${process.versions.node}` : `Node v${process.versions.node}`,
    };
  }

  // Fallback: check system `node` in PATH or common locations
  const candidates = [
    'node',
    '/opt/homebrew/bin/node',
    '/usr/local/bin/node',
    path.join(os.homedir(), '.volta', 'bin', 'node'),
    path.join(os.homedir(), '.nvm', 'current', 'bin', 'node'),
  ];

  for (const candidate of candidates) {
    try {
      const out = execFileSync(candidate, ['-v'], { encoding: 'utf8', timeout: 3000 }).trim();
      if (isNodeVersionSupported(out)) {
        return {
          command: candidate,
          envOverrides: {},
          label: `System Node ${out}`,
        };
      }
    } catch {
      // try next candidate
    }
  }

  // Last resort: still use process.execPath
  return {
    command: process.execPath,
    envOverrides: { ELECTRON_RUN_AS_NODE: '1' },
    label: `Fallback Node v${process.versions.node ?? 'unknown'}`,
  };
}

export function findSystemPiBinary(): { command: string; version: string } | null {
  const isWin = process.platform === 'win32';
  const home = os.homedir();
  const candidates: string[] = [];

  if (isWin) {
    candidates.push(
      path.join(home, '.pi', 'agent', 'bin', 'pi.exe'),
      path.join(home, '.local', 'bin', 'pi.exe'),
      'pi.cmd',
      'pi.exe',
      'pi',
    );
  } else {
    candidates.push(
      path.join(home, '.local', 'bin', 'pi'),
      path.join(home, '.pi', 'agent', 'bin', 'pi'),
      '/opt/homebrew/bin/pi',
      '/usr/local/bin/pi',
      'pi',
    );
  }

  for (const candidate of candidates) {
    if (path.isAbsolute(candidate) && !fs.existsSync(candidate)) {
      continue;
    }
    try {
      const version = execFileSync(candidate, ['--version'], {
        encoding: 'utf8',
        timeout: 4000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (version) {
        return { command: candidate, version };
      }
    } catch {
      // try next
    }
  }
  return null;
}

function findBundledPiScript(extensionPath: string): {
  scriptPath: string;
  source: 'bundled' | 'vendor-github';
  version: string;
} | null {
  // 1. Check vendor/pi-runtime (populated when synced directly from github.com/earendil-works/pi)
  const vendorRoot = path.join(extensionPath, 'vendor', 'pi-runtime');
  const vendorCli = path.join(vendorRoot, 'dist', 'bundle', 'cli.js');
  if (fs.existsSync(vendorCli)) {
    const pkg = readJsonSafe(path.join(vendorRoot, 'package.json'));
    const meta = readJsonSafe(path.join(vendorRoot, 'upstream-sync.json'));
    const version = String(meta?.version ?? pkg?.version ?? 'github');
    return { scriptPath: vendorCli, source: 'vendor-github', version };
  }

  // 2. Check bundled npm package @earendil-works/pi-coding-agent
  const npmRoot = path.join(extensionPath, 'node_modules', '@earendil-works', 'pi-coding-agent');
  const npmBundleCli = path.join(npmRoot, 'dist', 'bundle', 'cli.js');
  const npmFallbackCli = path.join(npmRoot, 'dist', 'cli.js');
  const scriptPath = fs.existsSync(npmBundleCli)
    ? npmBundleCli
    : fs.existsSync(npmFallbackCli)
      ? npmFallbackCli
      : null;

  if (scriptPath) {
    const pkg = readJsonSafe(path.join(npmRoot, 'package.json'));
    return {
      scriptPath,
      source: 'bundled',
      version: String(pkg?.version ?? 'bundled'),
    };
  }

  return null;
}

export function resolvePiRuntime(options: RuntimeResolutionOptions): ResolvedPiRuntime {
  const customExec = options.executablePath?.trim();
  if (customExec) {
    const expanded = customExec.startsWith('~/')
      ? path.join(os.homedir(), customExec.slice(2))
      : customExec;

    if (expanded.endsWith('.js') || expanded.endsWith('.mjs') || expanded.endsWith('.cjs')) {
      const node = findNodeRuntime();
      return {
        command: node.command,
        argsPrefix: [expanded],
        envOverrides: node.envOverrides,
        source: 'custom',
        version: 'custom',
        description: `Custom script (${path.basename(expanded)}) via ${node.label}`,
        scriptPath: expanded,
      };
    }

    let version = 'custom';
    try {
      version = execFileSync(expanded, ['--version'], {
        encoding: 'utf8',
        timeout: 4000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim() || 'custom';
    } catch {
      // ignore version lookup error
    }
    return {
      command: expanded,
      argsPrefix: [],
      envOverrides: {},
      source: 'custom',
      version,
      description: `Custom binary (${expanded})`,
    };
  }

  // Try system binary first when mode is 'system' or 'auto'
  if (options.runtimeMode === 'system' || options.runtimeMode === 'auto') {
    const sys = findSystemPiBinary();
    if (sys) {
      return {
        command: sys.command,
        argsPrefix: [],
        envOverrides: {},
        source: 'system',
        version: sys.version,
        description: `System Pi CLI v${sys.version} (${sys.command})`,
      };
    }
    if (options.runtimeMode === 'system') {
      throw new Error(
        'Pi CLI not found on system (pi.runtimeMode is set to "system"). Switch pi.runtimeMode to "bundled" or "auto" to use the built-in Pi runtime.',
      );
    }
  }

  // Bundled runtime (works with zero CLI installed!)
  const bundled = findBundledPiScript(options.extensionPath);
  if (!bundled) {
    throw new Error(
      `Bundled Pi runtime not found inside extension (${options.extensionPath}). Run "npm install" or "npm run sync-pi".`,
    );
  }

  const node = findNodeRuntime();
  return {
    command: node.command,
    argsPrefix: [bundled.scriptPath],
    envOverrides: node.envOverrides,
    source: bundled.source,
    version: bundled.version,
    description:
      bundled.source === 'vendor-github'
        ? `Bundled Pi v${bundled.version} (GitHub upstream) via ${node.label}`
        : `Bundled Pi v${bundled.version} via ${node.label}`,
    scriptPath: bundled.scriptPath,
  };
}
