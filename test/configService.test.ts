import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { maskSecret, PiConfigService } from '../src/pi/configService';

describe('PiConfigService', () => {
  let tmpRoot: string;
  let agentDir: string;
  let workspaceDir: string;
  let service: PiConfigService;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'pi-vscode-test-'));
    agentDir = path.join(tmpRoot, 'agent');
    workspaceDir = path.join(tmpRoot, 'workspace');
    fs.mkdirSync(agentDir, { recursive: true });
    fs.mkdirSync(workspaceDir, { recursive: true });

    service = new PiConfigService(
      () => agentDir,
      () => workspaceDir,
      () => ({
        runtimeMode: 'bundled',
        executablePath: '',
        agentDir: '',
        sessionDir: '',
        autoApproveProject: true,
        extraArgs: [],
        showStatusBar: true,
      }),
    );
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('masks secrets cleanly', () => {
    expect(maskSecret('sk-ant-1234567890abcd')).toBe('sk-a••••••abcd');
    expect(maskSecret('short')).toBe('••••••••');
  });

  it('saves, masks, and removes provider API keys in auth.json', () => {
    service.saveProviderApiKey('anthropic', 'sk-ant-test-secret-9999', { CUSTOM_FLAG: '1' });
    let snap = service.getSnapshot();
    const anth = snap.providers.find((p) => p.id === 'anthropic');
    expect(anth?.status).toBe('api_key');
    expect(anth?.maskedKey).toBe('sk-a••••••9999');
    expect(anth?.extraEnv).toEqual({ CUSTOM_FLAG: '1' });

    service.removeProviderCredential('anthropic');
    snap = service.getSnapshot();
    const anthAfter = snap.providers.find((p) => p.id === 'anthropic');
    expect(anthAfter?.maskedKey).toBeUndefined();
  });

  it('merges settings.json preserving existing keys and toggles builtin extensions', () => {
    service.updateSettings('global', { defaultProvider: 'anthropic', defaultModel: 'claude-sonnet-4' });
    service.toggleBuiltinExtension('mcp', false, 'global');

    const snap = service.getSnapshot();
    expect(snap.globalSettings.defaultProvider).toBe('anthropic');
    expect(snap.globalSettings.extensions).toContain('-builtin:mcp');
    expect(snap.builtinExtensions.find((e) => e.name === 'mcp')?.enabled).toBe(false);

    service.toggleBuiltinExtension('mcp', true, 'global');
    const snap2 = service.getSnapshot();
    expect(snap2.builtinExtensions.find((e) => e.name === 'mcp')?.enabled).toBe(true);
  });

  it('saves global and project rule documents and MCP servers', () => {
    const snap = service.getSnapshot();
    const globalAgents = snap.rules.find((r) => r.id === 'global-agents')!;
    service.saveRuleDocument(globalAgents.filePath, '# My Global Pi Rules\nAlways write tests.');

    service.saveMcpServer('global', 'filesystem', {
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
      exposure: 'codemode',
      enabled: true,
    });

    const updated = service.getSnapshot();
    expect(updated.rules.find((r) => r.id === 'global-agents')?.exists).toBe(true);
    expect(updated.rules.find((r) => r.id === 'global-agents')?.content).toContain('Always write tests.');
    expect(updated.globalMcp.mcpServers?.filesystem?.command).toBe('npx');
  });
});
