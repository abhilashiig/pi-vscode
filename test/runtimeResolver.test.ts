import * as path from 'path';
import { describe, expect, it } from 'vitest';
import { isNodeVersionSupported, resolvePiRuntime } from '../src/pi/runtimeResolver';

describe('runtimeResolver', () => {
  it('checks minimum Node version >= 22.19.0', () => {
    expect(isNodeVersionSupported('v22.19.0')).toBe(true);
    expect(isNodeVersionSupported('v24.22.3')).toBe(true);
    expect(isNodeVersionSupported('v22.18.9')).toBe(false);
    expect(isNodeVersionSupported('v20.11.0')).toBe(false);
  });

  it('resolves bundled @earendil-works/pi-coding-agent inside this repo without system CLI', () => {
    const extRoot = path.resolve(__dirname, '..');
    const runtime = resolvePiRuntime({
      extensionPath: extRoot,
      runtimeMode: 'bundled',
    });

    expect(runtime.source === 'bundled' || runtime.source === 'vendor-github').toBe(true);
    expect(runtime.scriptPath).toContain('cli.js');
    expect(runtime.argsPrefix[0]).toBe(runtime.scriptPath);
  });
});
