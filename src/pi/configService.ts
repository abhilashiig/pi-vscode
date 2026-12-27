import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  CustomProviderConfig,
  CustomProviderModelConfig,
  PiConfigSnapshot,
  PiLocalResource,
  PiMcpServerConfig,
  PiRuleDocument,
  PiSettingsData,
  ProviderAuthStatus,
  RuntimeMode,
} from './types';

export interface ProviderDefinition {
  id: string;
  name: string;
  envVar?: string;
  supportsOAuth: boolean;
  category: ProviderAuthStatus['category'];
}

export const KNOWN_PROVIDERS: ProviderDefinition[] = [
  { id: 'anthropic', name: 'Anthropic', envVar: 'ANTHROPIC_API_KEY', supportsOAuth: true, category: 'major' },
  { id: 'openai', name: 'OpenAI', envVar: 'OPENAI_API_KEY', supportsOAuth: true, category: 'major' },
  { id: 'openai-codex', name: 'OpenAI Codex (ChatGPT)', envVar: undefined, supportsOAuth: true, category: 'major' },
  { id: 'google', name: 'Google Gemini', envVar: 'GEMINI_API_KEY', supportsOAuth: true, category: 'major' },
  { id: 'github-copilot', name: 'GitHub Copilot', envVar: 'COPILOT_GITHUB_TOKEN', supportsOAuth: true, category: 'major' },
  { id: 'openrouter', name: 'OpenRouter', envVar: 'OPENROUTER_API_KEY', supportsOAuth: false, category: 'major' },
  { id: 'opencode', name: 'OpenCode Zen (Pay-as-you-go)', envVar: 'OPENCODE_API_KEY', supportsOAuth: false, category: 'major' },
  { id: 'opencode-go', name: 'OpenCode Go (Subscription)', envVar: 'OPENCODE_API_KEY', supportsOAuth: false, category: 'major' },
  { id: 'radius', name: 'Radius (Earendil)', envVar: 'RADIUS_API_KEY', supportsOAuth: true, category: 'major' },
];

export const BUILTIN_EXTENSIONS = [
  { name: 'mcp', description: 'Built-in MCP server manager and tool bridge (mcp.json)' },
  { name: 'codemode', description: 'Scriptable tool orchestration & MCP namespace execution' },
  { name: 'tool-search', description: 'Deferred tool discovery for large MCP & extension toolsets' },
  { name: 'llama.cpp', description: 'Local llama.cpp model discovery and integration' },
];

export function resolveAgentDir(configuredAgentDir?: string): string {
  const raw = configuredAgentDir?.trim() || process.env.PI_CODING_AGENT_DIR?.trim();
  if (raw) {
    return raw.startsWith('~/') ? path.join(os.homedir(), raw.slice(2)) : path.resolve(raw);
  }
  return path.join(os.homedir(), '.pi', 'agent');
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) {
      return fallback;
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) {
      return fallback;
    }
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFileAtomic(filePath: string, data: unknown, mode?: number): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  const content = JSON.stringify(data, null, 2) + '\n';
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode });
  fs.renameSync(tmpPath, filePath);
  if (mode !== undefined && process.platform !== 'win32') {
    try {
      fs.chmodSync(filePath, mode);
    } catch {
      // ignore chmod errors on non-POSIX filesystems
    }
  }
}

export function maskSecret(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 8) {
    return '••••••••';
  }
  return `${trimmed.slice(0, 4)}••••••${trimmed.slice(-4)}`;
}

export class PiConfigService {
  constructor(
    private readonly getAgentDirFn: () => string,
    private readonly getWorkspaceDirFn: () => string | undefined,
    private readonly getVscodeSettingsFn: () => PiConfigSnapshot['vscodeSettings'],
  ) {}

  get agentDir(): string {
    return this.getAgentDirFn();
  }

  get workspaceDir(): string | undefined {
    return this.getWorkspaceDirFn();
  }

  private getGlobalSettingsPath(): string {
    return path.join(this.agentDir, 'settings.json');
  }

  private getProjectSettingsPath(): string | null {
    const ws = this.workspaceDir;
    return ws ? path.join(ws, '.pi', 'settings.json') : null;
  }

  private getAuthPath(): string {
    return path.join(this.agentDir, 'auth.json');
  }

  private getModelsPath(): string {
    return path.join(this.agentDir, 'models.json');
  }

  private getGlobalMcpPath(): string {
    return path.join(this.agentDir, 'mcp.json');
  }

  private getProjectMcpPath(): string | null {
    const ws = this.workspaceDir;
    return ws ? path.join(ws, '.pi', 'mcp.json') : null;
  }

  getSnapshot(): PiConfigSnapshot {
    const globalSettings = readJsonFile<PiSettingsData>(this.getGlobalSettingsPath(), {});
    const projectSettingsPath = this.getProjectSettingsPath();
    const projectSettings = projectSettingsPath
      ? readJsonFile<PiSettingsData>(projectSettingsPath, {})
      : {};
    const modelsJson = readJsonFile<Record<string, unknown>>(this.getModelsPath(), {});
    const globalMcp = readJsonFile<{ mcpServers?: Record<string, PiMcpServerConfig>; autoEnableCodemode?: boolean }>(
      this.getGlobalMcpPath(),
      { mcpServers: {} },
    );
    const projectMcpPath = this.getProjectMcpPath();
    const projectMcp = projectMcpPath
      ? readJsonFile<{ mcpServers?: Record<string, PiMcpServerConfig>; autoEnableCodemode?: boolean }>(
          projectMcpPath,
          { mcpServers: {} },
        )
      : { mcpServers: {} };

    return {
      agentDir: this.agentDir,
      workspaceDir: this.workspaceDir,
      globalSettings,
      projectSettings,
      providers: this.getProviderStatuses(modelsJson),
      customProviders: this.getCustomProviders(modelsJson),
      modelsJson,
      globalMcp,
      projectMcp,
      rules: this.getRuleDocuments(),
      localResources: this.getLocalResources(),
      builtinExtensions: this.getBuiltinExtensionStates(globalSettings, projectSettings),
      vscodeSettings: this.getVscodeSettingsFn(),
    };
  }

  private getBuiltinExtensionStates(
    globalSettings: PiSettingsData,
    projectSettings: PiSettingsData,
  ): Array<{ name: string; description: string; enabled: boolean }> {
    const globalExts = Array.isArray(globalSettings.extensions) ? globalSettings.extensions : [];
    const projectExts = Array.isArray(projectSettings.extensions) ? projectSettings.extensions : [];
    return BUILTIN_EXTENSIONS.map((ext) => {
      let enabled = true;
      if (globalExts.includes(`-builtin:${ext.name}`)) {
        enabled = false;
      }
      if (projectExts.includes(`-builtin:${ext.name}`)) {
        enabled = false;
      } else if (projectExts.includes(`+builtin:${ext.name}`)) {
        enabled = true;
      }
      return { ...ext, enabled };
    });
  }

  getProviderStatuses(modelsJson?: Record<string, unknown>): ProviderAuthStatus[] {
    const auth = readJsonFile<Record<string, Record<string, unknown>>>(this.getAuthPath(), {});
    const models = modelsJson ?? readJsonFile<Record<string, unknown>>(this.getModelsPath(), {});
    const customProviders = (models.providers as Record<string, Record<string, unknown>> | undefined) ?? {};

    const seen = new Set<string>();
    const results: ProviderAuthStatus[] = [];

    const buildStatus = (def: ProviderDefinition): ProviderAuthStatus => {
      seen.add(def.id);
      const entry = auth[def.id];
      const envConfigured = Boolean(def.envVar && process.env[def.envVar]);
      const customProviderEntry = customProviders[def.id];

      let status: ProviderAuthStatus['status'] = 'none';
      let maskedKey: string | undefined;
      let commandPreview: string | undefined;
      let extraEnv: Record<string, string> | undefined;

      if (entry && typeof entry === 'object') {
        if (entry.env && typeof entry.env === 'object') {
          extraEnv = entry.env as Record<string, string>;
        }
        if (entry.type === 'oauth' || entry.accessToken || entry.refreshToken || entry.access) {
          status = 'oauth';
        } else if (typeof entry.key === 'string' && entry.key.trim()) {
          if (entry.key.trim().startsWith('!')) {
            status = 'command';
            commandPreview = entry.key.trim();
          } else {
            status = 'api_key';
            maskedKey = maskSecret(entry.key);
          }
        }
      }

      if (status === 'none' && envConfigured) {
        status = 'env';
      } else if (status === 'none' && customProviderEntry && customProviderEntry.apiKey) {
        status = 'custom_model';
      }

      return {
        id: def.id,
        name: def.name,
        envVar: def.envVar,
        supportsOAuth: def.supportsOAuth,
        category: def.category,
        status,
        maskedKey,
        commandPreview,
        envConfigured,
        extraEnv,
      };
    };

    for (const def of KNOWN_PROVIDERS) {
      results.push(buildStatus(def));
    }

    // Include any extra credentials already configured in auth.json (not duplicated from custom models.json)
    for (const authId of Object.keys(auth)) {
      if (seen.has(authId) || customProviders[authId]) {
        continue;
      }
      results.push(
        buildStatus({
          id: authId,
          name: authId,
          supportsOAuth: false,
          category: 'custom',
        }),
      );
    }

    return results;
  }

  getCustomProviders(modelsJson?: Record<string, unknown>): CustomProviderConfig[] {
    const models = modelsJson ?? readJsonFile<Record<string, unknown>>(this.getModelsPath(), {});
    const providersObj = (models.providers as Record<string, Record<string, unknown>> | undefined) ?? {};
    const list: CustomProviderConfig[] = [];

    for (const [id, entry] of Object.entries(providersObj)) {
      if (!entry || typeof entry !== 'object') {
        continue;
      }
      const rawModels = Array.isArray(entry.models) ? entry.models : [];
      const parsedModels: CustomProviderModelConfig[] = rawModels
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object' && typeof (m as Record<string, unknown>).id === 'string'))
        .map((m) => ({
          id: String(m.id),
          name: typeof m.name === 'string' ? m.name : undefined,
          reasoning: Boolean(m.reasoning),
          vision: Array.isArray(m.input) && m.input.includes('image'),
          contextWindow: typeof m.contextWindow === 'number' ? m.contextWindow : 128000,
          maxTokens: typeof m.maxTokens === 'number' ? m.maxTokens : 16384,
        }));

      const rawApiKey = typeof entry.apiKey === 'string' ? entry.apiKey : undefined;
      let maskedApiKey: string | undefined;
      if (rawApiKey) {
        maskedApiKey =
          rawApiKey.startsWith('$') || rawApiKey.startsWith('!') ? rawApiKey : maskSecret(rawApiKey);
      }

      const apiVal =
        entry.api === 'openai-responses' ||
        entry.api === 'anthropic-messages' ||
        entry.api === 'google-generative-ai'
          ? entry.api
          : 'openai-completions';

      list.push({
        id,
        name: typeof entry.name === 'string' ? entry.name : undefined,
        baseUrl: typeof entry.baseUrl === 'string' ? entry.baseUrl : '',
        api: apiVal,
        maskedApiKey,
        authHeader: Boolean(entry.authHeader),
        headers:
          entry.headers && typeof entry.headers === 'object'
            ? (entry.headers as Record<string, string>)
            : undefined,
        models: parsedModels,
      });
    }

    return list;
  }

  saveCustomProvider(provider: CustomProviderConfig): void {
    const cleanId = provider.id.trim();
    const cleanBaseUrl = provider.baseUrl.trim();
    if (!cleanId) {
      throw new Error('Custom provider ID is required.');
    }
    if (!cleanBaseUrl) {
      throw new Error('Base URL is required (e.g. https://api.example.com/v1).');
    }

    const existingDoc = readJsonFile<Record<string, unknown>>(this.getModelsPath(), {});
    const providers = { ...((existingDoc.providers as Record<string, Record<string, unknown>>) ?? {}) };
    const prev = (providers[cleanId] as Record<string, unknown> | undefined) ?? {};

    // Preserve existing apiKey if the user edited the provider and left apiKey blank
    const resolvedApiKey =
      provider.apiKey && provider.apiKey.trim()
        ? provider.apiKey.trim()
        : typeof prev.apiKey === 'string' && prev.apiKey.trim()
          ? prev.apiKey
          : undefined;

    const existingModelsById = new Map<string, Record<string, unknown>>();
    if (Array.isArray(prev.models)) {
      for (const m of prev.models) {
        if (m && typeof m === 'object' && typeof (m as Record<string, unknown>).id === 'string') {
          existingModelsById.set(String((m as Record<string, unknown>).id), m as Record<string, unknown>);
        }
      }
    }

    const formattedModels = provider.models
      .filter((m) => m.id.trim().length > 0)
      .map((m) => {
        const modelId = m.id.trim();
        const prevModel = existingModelsById.get(modelId) ?? {};
        return {
          ...prevModel,
          id: modelId,
          name: m.name?.trim() || modelId,
          reasoning: Boolean(m.reasoning),
          input: m.vision ? ['text', 'image'] : ['text'],
          contextWindow: m.contextWindow && m.contextWindow > 0 ? m.contextWindow : 128000,
          maxTokens: m.maxTokens && m.maxTokens > 0 ? m.maxTokens : 16384,
          cost: prevModel.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        };
      });

    const nextEntry: Record<string, unknown> = {
      ...prev,
      baseUrl: cleanBaseUrl,
      api: provider.api || 'openai-completions',
      models: formattedModels,
    };

    if (provider.name?.trim()) {
      nextEntry.name = provider.name.trim();
    } else {
      delete nextEntry.name;
    }

    if (resolvedApiKey) {
      nextEntry.apiKey = resolvedApiKey;
    } else {
      delete nextEntry.apiKey;
    }

    if (provider.authHeader) {
      nextEntry.authHeader = true;
    } else {
      delete nextEntry.authHeader;
    }

    if (provider.headers && Object.keys(provider.headers).length > 0) {
      nextEntry.headers = provider.headers;
    } else {
      delete nextEntry.headers;
    }

    providers[cleanId] = nextEntry;
    this.saveModelsJson({ ...existingDoc, providers });
  }

  removeCustomProvider(providerId: string): void {
    const existingDoc = readJsonFile<Record<string, unknown>>(this.getModelsPath(), {});
    const providers = { ...((existingDoc.providers as Record<string, unknown>) ?? {}) };
    delete providers[providerId];
    this.saveModelsJson({ ...existingDoc, providers });
  }

  saveProviderApiKey(providerId: string, keyOrCommand: string, extraEnv?: Record<string, string>): void {
    const authPath = this.getAuthPath();
    const auth = readJsonFile<Record<string, unknown>>(authPath, {});
    const entry: Record<string, unknown> = {
      type: 'api_key',
      key: keyOrCommand.trim(),
    };
    if (extraEnv && Object.keys(extraEnv).length > 0) {
      entry.env = extraEnv;
    }
    auth[providerId] = entry;
    writeJsonFileAtomic(authPath, auth, 0o600);
  }

  removeProviderCredential(providerId: string): void {
    const authPath = this.getAuthPath();
    const auth = readJsonFile<Record<string, unknown>>(authPath, {});
    delete auth[providerId];
    writeJsonFileAtomic(authPath, auth, 0o600);
  }

  updateSettings(scope: 'global' | 'project', patch: Partial<PiSettingsData>): PiSettingsData {
    const targetPath = scope === 'global' ? this.getGlobalSettingsPath() : this.getProjectSettingsPath();
    if (!targetPath) {
      throw new Error('No workspace folder is open for project settings.');
    }
    const existing = readJsonFile<PiSettingsData>(targetPath, {});
    const merged: PiSettingsData = {
      $schema: existing.$schema ?? 'https://pi.dev/schemas/settings.schema.json',
      ...existing,
      ...patch,
    };
    // Remove explicitly undefined keys so users can clear settings cleanly
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) {
        delete merged[k];
      }
    }
    writeJsonFileAtomic(targetPath, merged);
    return merged;
  }

  toggleBuiltinExtension(name: string, enabled: boolean, scope: 'global' | 'project' = 'global'): PiSettingsData {
    const targetPath = scope === 'global' ? this.getGlobalSettingsPath() : this.getProjectSettingsPath();
    if (!targetPath) {
      throw new Error('No workspace folder is open for project settings.');
    }
    const existing = readJsonFile<PiSettingsData>(targetPath, {});
    const current = Array.isArray(existing.extensions) ? [...existing.extensions] : [];
    const filtered = current.filter(
      (entry) => entry !== `-builtin:${name}` && entry !== `+builtin:${name}` && entry !== `builtin:${name}`,
    );
    if (!enabled) {
      filtered.push(`-builtin:${name}`);
    } else if (scope === 'project') {
      filtered.push(`+builtin:${name}`);
    }
    const next: PiSettingsData = {
      $schema: existing.$schema ?? 'https://pi.dev/schemas/settings.schema.json',
      ...existing,
      extensions: filtered,
    };
    writeJsonFileAtomic(targetPath, next);
    return next;
  }

  saveModelsJson(modelsJson: Record<string, unknown>): void {
    const payload = {
      $schema: (modelsJson.$schema as string) ?? 'https://pi.dev/schemas/models.schema.json',
      ...modelsJson,
    };
    writeJsonFileAtomic(this.getModelsPath(), payload);
  }

  saveMcpServer(scope: 'global' | 'project', name: string, config: PiMcpServerConfig): void {
    const targetPath = scope === 'global' ? this.getGlobalMcpPath() : this.getProjectMcpPath();
    if (!targetPath) {
      throw new Error('No workspace folder is open for project MCP settings.');
    }
    const existing = readJsonFile<Record<string, unknown>>(targetPath, {});
    const servers = { ...((existing.mcpServers as Record<string, PiMcpServerConfig>) ?? {}) };
    servers[name] = config;
    writeJsonFileAtomic(targetPath, {
      $schema: (existing.$schema as string) ?? 'https://pi.dev/schemas/mcp.schema.json',
      ...existing,
      mcpServers: servers,
    });
  }

  removeMcpServer(scope: 'global' | 'project', name: string): void {
    const targetPath = scope === 'global' ? this.getGlobalMcpPath() : this.getProjectMcpPath();
    if (!targetPath) {
      return;
    }
    const existing = readJsonFile<Record<string, unknown>>(targetPath, {});
    const servers = { ...((existing.mcpServers as Record<string, PiMcpServerConfig>) ?? {}) };
    delete servers[name];
    writeJsonFileAtomic(targetPath, {
      $schema: (existing.$schema as string) ?? 'https://pi.dev/schemas/mcp.schema.json',
      ...existing,
      mcpServers: servers,
    });
  }

  getRuleDocuments(): PiRuleDocument[] {
    const docs: PiRuleDocument[] = [];
    const readDoc = (
      id: string,
      label: string,
      scope: 'global' | 'project',
      kind: PiRuleDocument['kind'],
      filePath: string,
      description: string,
    ): PiRuleDocument => {
      const exists = fs.existsSync(filePath);
      const content = exists ? fs.readFileSync(filePath, 'utf8') : '';
      return { id, label, scope, kind, filePath, exists, content, description };
    };

    docs.push(
      readDoc(
        'global-agents',
        'Global Rules (AGENTS.md)',
        'global',
        'rules',
        path.join(this.agentDir, 'AGENTS.md'),
        'User-wide instructions loaded in every project and working directory.',
      ),
      readDoc(
        'global-append-system',
        'Global Append System Prompt (APPEND_SYSTEM.md)',
        'global',
        'append_system',
        path.join(this.agentDir, 'APPEND_SYSTEM.md'),
        'Appended to Pi’s default system prompt globally.',
      ),
      readDoc(
        'global-system',
        'Global System Prompt Override (SYSTEM.md)',
        'global',
        'system',
        path.join(this.agentDir, 'SYSTEM.md'),
        'Replaces Pi’s default system prompt globally when present.',
      ),
    );

    if (this.workspaceDir) {
      docs.push(
        readDoc(
          'project-agents',
          'Project Rules (AGENTS.md)',
          'project',
          'rules',
          path.join(this.workspaceDir, 'AGENTS.md'),
          'Repository-specific instructions discovered automatically by Pi.',
        ),
        readDoc(
          'project-append-system',
          'Project Append System Prompt (.pi/APPEND_SYSTEM.md)',
          'project',
          'append_system',
          path.join(this.workspaceDir, '.pi', 'APPEND_SYSTEM.md'),
          'Appended to Pi’s system prompt for this project (overrides global APPEND_SYSTEM.md).',
        ),
        readDoc(
          'project-system',
          'Project System Prompt Override (.pi/SYSTEM.md)',
          'project',
          'system',
          path.join(this.workspaceDir, '.pi', 'SYSTEM.md'),
          'Replaces Pi’s default system prompt for this project when present.',
        ),
      );
    }

    return docs;
  }

  saveRuleDocument(filePath: string, content: string): void {
    const allowedPaths = new Set(this.getRuleDocuments().map((d) => d.filePath));
    if (!allowedPaths.has(filePath)) {
      throw new Error(`Refusing to write unrecognized rule path: ${filePath}`);
    }
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content, 'utf8');
  }

  deleteRuleDocument(filePath: string): void {
    const allowedPaths = new Set(this.getRuleDocuments().map((d) => d.filePath));
    if (!allowedPaths.has(filePath)) {
      throw new Error(`Refusing to delete unrecognized rule path: ${filePath}`);
    }
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }

  getLocalResources(): PiLocalResource[] {
    const resources: PiLocalResource[] = [];
    const scanDir = (baseDir: string, scope: 'global' | 'project') => {
      const mapping: Array<{ folder: string; kind: PiLocalResource['kind'] }> = [
        { folder: 'extensions', kind: 'extension' },
        { folder: 'skills', kind: 'skill' },
        { folder: 'prompts', kind: 'prompt' },
      ];
      for (const { folder, kind } of mapping) {
        const dir = path.join(baseDir, folder);
        if (!fs.existsSync(dir)) {
          continue;
        }
        try {
          for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (entry.name.startsWith('.')) {
              continue;
            }
            const fullPath = path.join(dir, entry.name);
            if (kind === 'skill' && entry.isDirectory()) {
              const skillMd = path.join(fullPath, 'SKILL.md');
              resources.push({
                name: entry.name,
                path: fs.existsSync(skillMd) ? skillMd : fullPath,
                scope,
                kind,
              });
            } else {
              resources.push({ name: entry.name, path: fullPath, scope, kind });
            }
          }
        } catch {
          // ignore unreadable directories
        }
      }
    };

    scanDir(this.agentDir, 'global');
    if (this.workspaceDir) {
      scanDir(path.join(this.workspaceDir, '.pi'), 'project');
    }
    return resources;
  }

  createStarterResource(
    scope: 'global' | 'project',
    kind: 'extension' | 'skill' | 'prompt',
    rawName: string,
  ): string {
    const safeName = rawName.trim().replace(/[^a-zA-Z0-9._-]/g, '-');
    if (!safeName) {
      throw new Error('Resource name cannot be empty.');
    }
    const root = scope === 'global' ? this.agentDir : this.workspaceDir ? path.join(this.workspaceDir, '.pi') : null;
    if (!root) {
      throw new Error('No workspace folder open for project resource.');
    }

    if (kind === 'extension') {
      const fileName = safeName.endsWith('.ts') || safeName.endsWith('.js') ? safeName : `${safeName}.ts`;
      const target = path.join(root, 'extensions', fileName);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (!fs.existsSync(target)) {
        const cmdName = safeName.replace(/\.(ts|js)$/, '');
        fs.writeFileSync(
          target,
          `import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";\n\nexport default function (pi: ExtensionAPI) {\n  pi.registerCommand("${cmdName}", {\n    description: "Custom Pi extension command: ${cmdName}",\n    handler: async (args, ctx) => {\n      ctx.ui.notify(\`Running /${cmdName} \${args}\`, "info");\n    },\n  });\n}\n`,
          'utf8',
        );
      }
      return target;
    }

    if (kind === 'skill') {
      const target = path.join(root, 'skills', safeName, 'SKILL.md');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (!fs.existsSync(target)) {
        fs.writeFileSync(
          target,
          `---\nname: ${safeName}\ndescription: Describe when Pi should load and use this skill.\n---\n\n# ${safeName}\n\nProvide clear step-by-step instructions and conventions for Pi to follow.\n`,
          'utf8',
        );
      }
      return target;
    }

    // prompt template
    const fileName = safeName.endsWith('.md') ? safeName : `${safeName}.md`;
    const target = path.join(root, 'prompts', fileName);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    if (!fs.existsSync(target)) {
      fs.writeFileSync(
        target,
        `---\ndescription: Reusable prompt template for ${safeName}\n---\n\nReview the following and provide concise, actionable feedback:\n\n$ARGUMENTS\n`,
        'utf8',
      );
    }
    return target;
  }
}

export function normalizeRuntimeMode(value: unknown): RuntimeMode {
  if (value === 'auto' || value === 'system' || value === 'bundled') {
    return value;
  }
  return 'bundled';
}
