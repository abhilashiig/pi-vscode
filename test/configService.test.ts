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

  it('tracks OpenCode Zen (opencode) and OpenCode Go (opencode-go) as separate providers', () => {
    const prevEnv = process.env.OPENCODE_API_KEY;
    delete process.env.OPENCODE_API_KEY;
    try {
      service.saveProviderApiKey('opencode-go', 'oc-go-secret-key-9876');
      const snap = service.getSnapshot();
      const goProv = snap.providers.find((p) => p.id === 'opencode-go');
      const zenProv = snap.providers.find((p) => p.id === 'opencode');

      expect(goProv?.status).toBe('api_key');
      expect(goProv?.maskedKey).toBe('oc-g••••••9876');
      expect(zenProv?.status).toBe('none');
      expect(zenProv?.maskedKey).toBeUndefined();
    } finally {
      if (prevEnv !== undefined) {
        process.env.OPENCODE_API_KEY = prevEnv;
      }
    }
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

  it('saves, edits (preserving apiKey), and removes custom OpenAI-compatible providers in models.json', () => {
    service.saveCustomProvider({
      id: 'my-openai',
      name: 'My OpenAI Proxy',
      baseUrl: 'https://proxy.example.com/v1',
      api: 'openai-completions',
      apiKey: 'sk-custom-secret-1234',
      authHeader: true,
      models: [
        { id: 'qwen3-coder', reasoning: true, vision: false, contextWindow: 131072, maxTokens: 16384 },
        { id: 'llama-3.3-70b', reasoning: false, vision: true, contextWindow: 128000, maxTokens: 8192 },
      ],
    });

    let snap = service.getSnapshot();
    expect(snap.customProviders).toHaveLength(1);
    expect(snap.customProviders[0].id).toBe('my-openai');
    expect(snap.customProviders[0].maskedApiKey).toBe('sk-c••••••1234');
    expect(snap.customProviders[0].models.map((m) => m.id)).toEqual(['qwen3-coder', 'llama-3.3-70b']);

    // Edit without re-entering apiKey -> preserves existing key
    service.saveCustomProvider({
      id: 'my-openai',
      name: 'My OpenAI Proxy Updated',
      baseUrl: 'https://proxy.example.com/v1',
      api: 'openai-completions',
      models: [{ id: 'qwen3-coder', reasoning: true, vision: false, contextWindow: 131072, maxTokens: 16384 }],
    });

    snap = service.getSnapshot();
    expect(snap.customProviders[0].name).toBe('My OpenAI Proxy Updated');
    expect(snap.customProviders[0].maskedApiKey).toBe('sk-c••••••1234');

    service.removeCustomProvider('my-openai');
    snap = service.getSnapshot();
    expect(snap.customProviders).toHaveLength(0);
  });
});
