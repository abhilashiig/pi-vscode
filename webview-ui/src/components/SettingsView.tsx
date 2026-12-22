import React, { useEffect, useMemo, useState } from 'react';
import {
  ExternalLink,
  KeyRound,
  LogIn,
  Plus,
  RefreshCw,
  Save,
  Server,
  Trash2,
} from 'lucide-react';
import {
  PiConfigSnapshot,
  PiMcpServerConfig,
  PiModel,
  postToHost,
  ResolvedPiRuntime,
  ThinkingLevel,
} from '../lib/vscode';

interface SettingsViewProps {
  config?: PiConfigSnapshot;
  models: PiModel[];
  runtime?: ResolvedPiRuntime;
  initialTab?: string;
  cliOutputs: Record<string, { success: boolean; output: string }>;
}

type SettingsTab = 'providers' | 'models' | 'rules' | 'extensions' | 'mcp' | 'general';

export const SettingsView: React.FC<SettingsViewProps> = ({
  config,
  models,
  runtime,
  initialTab,
  cliOutputs,
}) => {
  const [tab, setTab] = useState<SettingsTab>((initialTab as SettingsTab) || 'providers');
  const [providerFilter, setProviderFilter] = useState('');
  const [editingProvider, setEditingProvider] = useState<string | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [extraEnvInput, setExtraEnvInput] = useState('');

  // Models.json raw editor & quick custom provider form
  const [modelsJsonText, setModelsJsonText] = useState('');
  const [customProvId, setCustomProvId] = useState('');
  const [customProvUrl, setCustomProvUrl] = useState('http://localhost:11434/v1');
  const [customProvApi, setCustomProvApi] = useState('openai-completions');
  const [customProvKey, setCustomProvKey] = useState('ollama');
  const [customModelId, setCustomModelId] = useState('');

  // Rules editor
  const [selectedRuleId, setSelectedRuleId] = useState('global-agents');
  const [ruleDraft, setRuleDraft] = useState('');

  // Extensions & Packages
  const [pkgSource, setPkgSource] = useState('');
  const [pkgLocal, setPkgLocal] = useState(false);
  const [newResKind, setNewResKind] = useState<'extension' | 'skill' | 'prompt'>('extension');
  const [newResScope, setNewResScope] = useState<'global' | 'project'>('global');
  const [newResName, setNewResName] = useState('');
  const [lastPkgActionId, setLastPkgActionId] = useState<string | null>(null);

  // MCP form
  const [mcpScope, setMcpScope] = useState<'global' | 'project'>('global');
  const [mcpName, setMcpName] = useState('');
  const [mcpType, setMcpType] = useState<'stdio' | 'http'>('stdio');
  const [mcpCommand, setMcpCommand] = useState('npx');
  const [mcpArgs, setMcpArgs] = useState('-y @modelcontextprotocol/server-filesystem .');
  const [mcpUrl, setMcpUrl] = useState('');
  const [mcpExposure, setMcpExposure] = useState<'codemode' | 'deferred' | 'direct' | 'hidden'>('codemode');
  const [mcpDesc, setMcpDesc] = useState('');
  const [lastMcpActionId, setLastMcpActionId] = useState<string | null>(null);

  useEffect(() => {
    if (initialTab && ['providers', 'models', 'rules', 'extensions', 'mcp', 'general'].includes(initialTab)) {
      setTab(initialTab as SettingsTab);
    }
  }, [initialTab]);

  useEffect(() => {
    if (config?.modelsJson) {
      setModelsJsonText(JSON.stringify(config.modelsJson, null, 2));
    }
  }, [config?.modelsJson]);

  const activeRule = useMemo(
    () => config?.rules.find((r) => r.id === selectedRuleId) ?? config?.rules[0],
    [config?.rules, selectedRuleId],
  );

  useEffect(() => {
    if (activeRule) {
      setRuleDraft(activeRule.content);
    }
  }, [activeRule?.id, activeRule?.content]);

  if (!config) {
    return (
      <div className="pi-settings-body">
        <div className="pi-hint">Loading Pi configuration...</div>
      </div>
    );
  }

  const filteredProviders = config.providers.filter(
    (p) =>
      p.name.toLowerCase().includes(providerFilter.toLowerCase()) ||
      p.id.toLowerCase().includes(providerFilter.toLowerCase()),
  );

  const configuredProvidersCount = config.providers.filter((p) => p.status !== 'none').length;

  const saveKeyForProvider = (providerId: string) => {
    if (!apiKeyInput.trim()) return;
    let extraEnv: Record<string, string> | undefined;
    if (extraEnvInput.trim()) {
      extraEnv = {};
      for (const line of extraEnvInput.split('\n')) {
        const eq = line.indexOf('=');
        if (eq > 0) {
          extraEnv[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
        }
      }
    }
    postToHost({ type: 'saveProviderApiKey', providerId, key: apiKeyInput.trim(), extraEnv });
    setEditingProvider(null);
    setApiKeyInput('');
    setExtraEnvInput('');
  };

  const addCustomProviderToModelsJson = () => {
    if (!customProvId.trim() || !customProvUrl.trim()) return;
    const base = { ...(config.modelsJson || {}) } as Record<string, unknown>;
    const providers = { ...((base.providers as Record<string, Record<string, unknown>>) || {}) };
    const existing = providers[customProvId.trim()] || {};
    const nextModels = Array.isArray(existing.models) ? [...existing.models] : [];
    if (customModelId.trim()) {
      nextModels.push({
        id: customModelId.trim(),
        name: customModelId.trim(),
        reasoning: false,
        input: ['text'],
        contextWindow: 128000,
        maxTokens: 16384,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      });
    }
    providers[customProvId.trim()] = {
      ...existing,
      baseUrl: customProvUrl.trim(),
      api: customProvApi,
      ...(customProvKey.trim() ? { apiKey: customProvKey.trim() } : {}),
      ...(nextModels.length ? { models: nextModels } : {}),
    };
    const nextDoc = { ...base, providers };
    postToHost({ type: 'saveModelsJson', modelsJson: nextDoc });
    setCustomModelId('');
  };

  const addMcpServer = () => {
    const cleanName = mcpName.trim();
    if (!cleanName) return;
    const serverCfg: PiMcpServerConfig = {
      enabled: true,
      exposure: mcpExposure,
      ...(mcpDesc.trim() ? { description: mcpDesc.trim() } : {}),
    };
    if (mcpType === 'stdio') {
      serverCfg.command = mcpCommand.trim();
      serverCfg.args = mcpArgs
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    } else {
      serverCfg.url = mcpUrl.trim();
    }
    postToHost({ type: 'saveMcpServer', scope: mcpScope, name: cleanName, config: serverCfg });
    setMcpName('');
    setMcpDesc('');
  };

  const globalPackages = Array.isArray(config.globalSettings.packages) ? config.globalSettings.packages : [];
  const projectPackages = Array.isArray(config.projectSettings.packages) ? config.projectSettings.packages : [];

  return (
    <div className="pi-settings">
      <div className="pi-settings-tabs">
        {(
          [
            ['providers', `Providers (${configuredProvidersCount})`],
            ['models', 'Models'],
            ['rules', 'Rules & Prompts'],
            ['extensions', 'Extensions'],
            ['mcp', 'MCP'],
            ['general', 'General & Runtime'],
          ] as Array<[SettingsTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`pi-settings-tab ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="pi-settings-body">
        {/* PROVIDERS & AUTH TAB */}
        {tab === 'providers' && (
          <>
            <div className="pi-card">
              <div className="pi-card-header">
                <div>
                  <h3 className="pi-card-title">AI Providers &amp; Authentication</h3>
                  <p className="pi-card-sub">
                    Stored in <code>{config.agentDir}/auth.json</code> (100% shared with Pi CLI). Supports API keys,
                    OAuth subscriptions, environment variables, and <code>!command</code> secret-manager lookups.
                  </p>
                </div>
                <button
                  type="button"
                  className="pi-btn"
                  onClick={() => postToHost({ type: 'restartRuntime' })}
                  title="Reload providers and models in Pi"
                >
                  <RefreshCw size={12} />
                  Reload Pi
                </button>
              </div>
              <input
                className="pi-input"
                value={providerFilter}
                onChange={(e) => setProviderFilter(e.target.value)}
                placeholder="Filter providers (e.g. anthropic, openai, google, openrouter, bedrock)..."
              />
            </div>

            {filteredProviders.map((prov) => {
              const isEditing = editingProvider === prov.id;
              return (
                <div key={prov.id} className="pi-card">
                  <div className="pi-card-header">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="pi-card-title">{prov.name}</span>
                        <span className="pi-hint">({prov.id})</span>
                        {prov.status === 'api_key' && <span className="pi-tag ok">API Key {prov.maskedKey}</span>}
                        {prov.status === 'oauth' && <span className="pi-tag ok">OAuth Signed In</span>}
                        {prov.status === 'command' && <span className="pi-tag ok">!Command</span>}
                        {prov.status === 'env' && <span className="pi-tag ok">Env: {prov.envVar}</span>}
                        {prov.status === 'custom_model' && <span className="pi-tag ok">models.json</span>}
                        {prov.status === 'none' && <span className="pi-tag muted">Not configured</span>}
                      </div>
                      {prov.envVar && (
                        <div className="pi-hint" style={{ marginTop: 2 }}>
                          Env var: <code>{prov.envVar}</code>
                          {prov.commandPreview ? ` · Cmd: ${prov.commandPreview}` : ''}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      {prov.supportsOAuth && (
                        <button
                          type="button"
                          className="pi-btn"
                          onClick={() => postToHost({ type: 'oauthLoginProvider', providerId: prov.id })}
                        >
                          <LogIn size={12} />
                          OAuth Login
                        </button>
                      )}
                      <button
                        type="button"
                        className="pi-btn"
                        onClick={() => {
                          setEditingProvider(isEditing ? null : prov.id);
                          setApiKeyInput('');
                          setExtraEnvInput(
                            prov.extraEnv
                              ? Object.entries(prov.extraEnv)
                                  .map(([k, v]) => `${k}=${v}`)
                                  .join('\n')
                              : '',
                          );
                        }}
                      >
                        <KeyRound size={12} />
                        {isEditing ? 'Close' : 'Set Key'}
                      </button>
                      {(prov.status === 'api_key' || prov.status === 'oauth' || prov.status === 'command') && (
                        <button
                          type="button"
                          className="pi-btn danger"
                          onClick={() => postToHost({ type: 'removeProviderCredential', providerId: prov.id })}
                          title="Remove saved credential from auth.json"
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditing && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                      <input
                        className="pi-input"
                        type="password"
                        value={apiKeyInput}
                        onChange={(e) => setApiKeyInput(e.target.value)}
                        placeholder={`API key or !command (e.g. !security find-generic-password -ws '${prov.id}')`}
                      />
                      <textarea
                        className="pi-textarea"
                        rows={2}
                        value={extraEnvInput}
                        onChange={(e) => setExtraEnvInput(e.target.value)}
                        placeholder="Optional provider env vars (KEY=VALUE per line, e.g. CLOUDFLARE_ACCOUNT_ID=...)"
                      />
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                        <button type="button" className="pi-btn" onClick={() => setEditingProvider(null)}>
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="pi-btn primary"
                          disabled={!apiKeyInput.trim()}
                          onClick={() => saveKeyForProvider(prov.id)}
                        >
                          <Save size={12} />
                          Save to auth.json
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}

        {/* MODELS & CUSTOM ENDPOINTS TAB */}
        {tab === 'models' && (
          <>
            <div className="pi-card">
              <h3 className="pi-card-title">Default Model &amp; Thinking Preferences</h3>
              <p className="pi-card-sub">Saved to <code>{config.agentDir}/settings.json</code></p>

              <div className="pi-grid-2">
                <div className="pi-field">
                  <label className="pi-label">Default Model</label>
                  <select
                    className="pi-select"
                    value={
                      config.globalSettings.defaultProvider && config.globalSettings.defaultModel
                        ? `${config.globalSettings.defaultProvider}/${config.globalSettings.defaultModel}`
                        : ''
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) {
                        postToHost({
                          type: 'updatePiSettings',
                          scope: 'global',
                          patch: { defaultProvider: undefined, defaultModel: undefined },
                        });
                      } else {
                        const slash = val.indexOf('/');
                        postToHost({
                          type: 'updatePiSettings',
                          scope: 'global',
                          patch: {
                            defaultProvider: val.slice(0, slash),
                            defaultModel: val.slice(slash + 1),
                          },
                        });
                      }
                    }}
                  >
                    <option value="">Automatic (Pi default)</option>
                    {models.map((m) => (
                      <option key={`${m.provider}/${m.id}`} value={`${m.provider}/${m.id}`}>
                        {m.provider}/{m.id}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="pi-field">
                  <label className="pi-label">Default Thinking Level</label>
                  <select
                    className="pi-select"
                    value={config.globalSettings.defaultThinkingLevel ?? 'medium'}
                    onChange={(e) =>
                      postToHost({
                        type: 'updatePiSettings',
                        scope: 'global',
                        patch: { defaultThinkingLevel: e.target.value as ThinkingLevel },
                      })
                    }
                  >
                    {(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as ThinkingLevel[]).map((lvl) => (
                      <option key={lvl} value={lvl}>
                        {lvl}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="pi-field">
                  <label className="pi-label">Prompt Cache Warming</label>
                  <select
                    className="pi-select"
                    value={config.globalSettings.cacheWarming ?? 'idle'}
                    onChange={(e) =>
                      postToHost({
                        type: 'updatePiSettings',
                        scope: 'global',
                        patch: { cacheWarming: e.target.value as 'off' | 'streaming' | 'idle' },
                      })
                    }
                  >
                    <option value="idle">idle (active runs + up to 30m idle)</option>
                    <option value="streaming">streaming (during active runs only)</option>
                    <option value="off">off</option>
                  </select>
                </div>

                <div className="pi-field">
                  <label className="pi-label">Enabled Model Patterns (comma-separated)</label>
                  <input
                    className="pi-input"
                    defaultValue={(config.globalSettings.enabledModels ?? []).join(', ')}
                    placeholder="e.g. anthropic/*, openai/gpt-5*"
                    onBlur={(e) => {
                      const list = e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean);
                      postToHost({
                        type: 'updatePiSettings',
                        scope: 'global',
                        patch: { enabledModels: list.length ? list : undefined },
                      });
                    }}
                  />
                </div>
              </div>

              <label className="pi-field-row" style={{ cursor: 'pointer', marginTop: 4 }}>
                <span className="pi-label">Hide thinking blocks in transcript</span>
                <input
                  type="checkbox"
                  checked={Boolean(config.globalSettings.hideThinkingBlock)}
                  onChange={(e) =>
                    postToHost({
                      type: 'updatePiSettings',
                      scope: 'global',
                      patch: { hideThinkingBlock: e.target.checked },
                    })
                  }
                />
              </label>
            </div>

            <div className="pi-card">
              <h3 className="pi-card-title">Add Custom OpenAI / Anthropic / Local Endpoint</h3>
              <p className="pi-card-sub">
                Quickly configure Ollama, vLLM, LM Studio, LiteLLM, Azure Foundry, or custom proxies in{' '}
                <code>models.json</code>.
              </p>
              <div className="pi-grid-2">
                <div className="pi-field">
                  <label className="pi-label">Provider ID</label>
                  <input
                    className="pi-input"
                    value={customProvId}
                    onChange={(e) => setCustomProvId(e.target.value)}
                    placeholder="e.g. ollama, local-vllm"
                  />
                </div>
                <div className="pi-field">
                  <label className="pi-label">API Protocol</label>
                  <select
                    className="pi-select"
                    value={customProvApi}
                    onChange={(e) => setCustomProvApi(e.target.value)}
                  >
                    <option value="openai-completions">openai-completions</option>
                    <option value="openai-responses">openai-responses</option>
                    <option value="anthropic-messages">anthropic-messages</option>
                    <option value="google-generative-ai">google-generative-ai</option>
                  </select>
                </div>
                <div className="pi-field">
                  <label className="pi-label">Base URL</label>
                  <input
                    className="pi-input"
                    value={customProvUrl}
                    onChange={(e) => setCustomProvUrl(e.target.value)}
                    placeholder="http://localhost:11434/v1"
                  />
                </div>
                <div className="pi-field">
                  <label className="pi-label">API Key / $ENV_VAR / !cmd</label>
                  <input
                    className="pi-input"
                    value={customProvKey}
                    onChange={(e) => setCustomProvKey(e.target.value)}
                    placeholder="ollama or $MY_PROXY_KEY"
                  />
                </div>
              </div>
              <div className="pi-field">
                <label className="pi-label">Model ID</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="pi-input"
                    value={customModelId}
                    onChange={(e) => setCustomModelId(e.target.value)}
                    placeholder="e.g. qwen3-coder:32b"
                  />
                  <button
                    type="button"
                    className="pi-btn primary"
                    disabled={!customProvId.trim() || !customProvUrl.trim()}
                    onClick={addCustomProviderToModelsJson}
                  >
                    <Plus size={12} />
                    Add
                  </button>
                </div>
              </div>
            </div>

            <div className="pi-card">
              <div className="pi-card-header">
                <div>
                  <h3 className="pi-card-title">Advanced models.json Editor</h3>
                  <p className="pi-card-sub">Full control over custom models, modelOverrides, headers, and compat.</p>
                </div>
                <button
                  type="button"
                  className="pi-btn primary"
                  onClick={() => {
                    try {
                      const parsed = JSON.parse(modelsJsonText || '{}');
                      postToHost({ type: 'saveModelsJson', modelsJson: parsed });
                    } catch {
                      alert('Invalid JSON in models.json editor.');
                    }
                  }}
                >
                  <Save size={12} />
                  Save models.json
                </button>
              </div>
              <textarea
                className="pi-textarea"
                rows={10}
                style={{ fontFamily: 'var(--pi-mono)', fontSize: 12 }}
                value={modelsJsonText}
                onChange={(e) => setModelsJsonText(e.target.value)}
              />
            </div>
          </>
        )}

        {/* RULES & SYSTEM PROMPTS TAB */}
        {tab === 'rules' && (
          <div className="pi-card">
            <h3 className="pi-card-title">Global &amp; Project Rules / System Prompts</h3>
            <p className="pi-card-sub">
              Manage <code>AGENTS.md</code>, <code>APPEND_SYSTEM.md</code>, and <code>SYSTEM.md</code> across global{' '}
              <code>~/.pi/agent</code> and current workspace.
            </p>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {config.rules.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  className={`pi-btn ${activeRule?.id === doc.id ? 'primary' : ''}`}
                  onClick={() => setSelectedRuleId(doc.id)}
                >
                  <span>{doc.label}</span>
                  {doc.exists && <span style={{ fontSize: 10, opacity: 0.85 }}>●</span>}
                </button>
              ))}
            </div>

            {activeRule && (
              <>
                <div className="pi-field-row" style={{ marginTop: 4 }}>
                  <div>
                    <div className="pi-label">{activeRule.label}</div>
                    <div className="pi-hint">{activeRule.description}</div>
                    <div className="pi-hint">
                      <code>{activeRule.filePath}</code>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 5 }}>
                    {activeRule.exists && (
                      <button
                        type="button"
                        className="pi-btn"
                        onClick={() => postToHost({ type: 'openFile', path: activeRule.filePath })}
                      >
                        <ExternalLink size={12} />
                        Open in Editor
                      </button>
                    )}
                    {activeRule.exists && (
                      <button
                        type="button"
                        className="pi-btn danger"
                        onClick={() => postToHost({ type: 'deleteRuleDocument', filePath: activeRule.filePath })}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>

                <textarea
                  className="pi-textarea"
                  rows={14}
                  style={{ fontFamily: 'var(--pi-mono)', fontSize: 12 }}
                  value={ruleDraft}
                  onChange={(e) => setRuleDraft(e.target.value)}
                  placeholder={`Write Markdown instructions for ${activeRule.label}...`}
                />

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                  <button
                    type="button"
                    className="pi-btn primary"
                    onClick={() =>
                      postToHost({ type: 'saveRuleDocument', filePath: activeRule.filePath, content: ruleDraft })
                    }
                  >
                    <Save size={12} />
                    Save File
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* EXTENSIONS, PACKAGES, SKILLS & PROMPTS TAB */}
        {tab === 'extensions' && (
          <>
            <div className="pi-card">
              <div className="pi-card-header">
                <div>
                  <h3 className="pi-card-title">Built-in Pi Extensions</h3>
                  <p className="pi-card-sub">Toggle built-in extensions in global settings (restart Pi to apply).</p>
                </div>
                <button type="button" className="pi-btn" onClick={() => postToHost({ type: 'restartRuntime' })}>
                  <RefreshCw size={12} />
                  Reload Pi
                </button>
              </div>
              {config.builtinExtensions.map((ext) => (
                <label key={ext.name} className="pi-field-row" style={{ cursor: 'pointer', padding: '4px 0' }}>
                  <div>
                    <div className="pi-label">
                      <code>builtin:{ext.name}</code>
                    </div>
                    <div className="pi-hint">{ext.description}</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={ext.enabled}
                    onChange={(e) =>
                      postToHost({
                        type: 'toggleBuiltinExtension',
                        name: ext.name,
                        enabled: e.target.checked,
                        scope: 'global',
                      })
                    }
                  />
                </label>
              ))}
            </div>

            <div className="pi-card">
              <div className="pi-card-header">
                <div>
                  <h3 className="pi-card-title">Pi Packages (npm / git / local)</h3>
                  <p className="pi-card-sub">Install or remove Pi extension &amp; skill packages using the bundled CLI.</p>
                </div>
                <button
                  type="button"
                  className="pi-btn"
                  onClick={() => {
                    const actionId = `upd-${Date.now()}`;
                    setLastPkgActionId(actionId);
                    postToHost({ type: 'updatePackages', actionId });
                  }}
                >
                  <RefreshCw size={12} />
                  Update All
                </button>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <input
                  className="pi-input"
                  style={{ flex: 1, minWidth: 180 }}
                  value={pkgSource}
                  onChange={(e) => setPkgSource(e.target.value)}
                  placeholder="npm:@org/pi-pkg, git:github.com/user/repo, or ./local-dir"
                />
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
                  <input type="checkbox" checked={pkgLocal} onChange={(e) => setPkgLocal(e.target.checked)} />
                  Project (-l)
                </label>
                <button
                  type="button"
                  className="pi-btn primary"
                  disabled={!pkgSource.trim()}
                  onClick={() => {
                    const actionId = `inst-${Date.now()}`;
                    setLastPkgActionId(actionId);
                    postToHost({ type: 'installPackage', actionId, source: pkgSource.trim(), local: pkgLocal });
                    setPkgSource('');
                  }}
                >
                  <Plus size={12} />
                  Install
                </button>
              </div>

              {lastPkgActionId && cliOutputs[lastPkgActionId] && (
                <pre className="pi-tool-pre" style={{ padding: 8, background: 'var(--pi-bg)', borderRadius: 6 }}>
                  {cliOutputs[lastPkgActionId].output}
                </pre>
              )}

              {[
                ...globalPackages.map((p) => ({ entry: p, local: false })),
                ...projectPackages.map((p) => ({ entry: p, local: true })),
              ].map(({ entry, local }, idx) => {
                const source = typeof entry === 'string' ? entry : entry.source;
                return (
                  <div key={`${source}-${idx}`} className="pi-field-row" style={{ padding: '4px 0' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <code style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{source}</code>
                      <span className="pi-tag muted">{local ? 'project' : 'global'}</span>
                    </div>
                    <button
                      type="button"
                      className="pi-btn danger"
                      onClick={() => {
                        const actionId = `rm-${Date.now()}`;
                        setLastPkgActionId(actionId);
                        postToHost({ type: 'removePackage', actionId, source, local });
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="pi-card">
              <h3 className="pi-card-title">Local Extensions, Skills &amp; Prompt Templates</h3>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                <select
                  className="pi-select"
                  style={{ width: 110 }}
                  value={newResKind}
                  onChange={(e) => setNewResKind(e.target.value as 'extension' | 'skill' | 'prompt')}
                >
                  <option value="extension">Extension</option>
                  <option value="skill">Skill</option>
                  <option value="prompt">Prompt</option>
                </select>
                <select
                  className="pi-select"
                  style={{ width: 95 }}
                  value={newResScope}
                  onChange={(e) => setNewResScope(e.target.value as 'global' | 'project')}
                >
                  <option value="global">Global</option>
                  {config.workspaceDir && <option value="project">Project</option>}
                </select>
                <input
                  className="pi-input"
                  style={{ flex: 1, minWidth: 130 }}
                  value={newResName}
                  onChange={(e) => setNewResName(e.target.value)}
                  placeholder="name (e.g. code-review)"
                />
                <button
                  type="button"
                  className="pi-btn primary"
                  disabled={!newResName.trim()}
                  onClick={() => {
                    postToHost({
                      type: 'createResource',
                      scope: newResScope,
                      kind: newResKind,
                      name: newResName.trim(),
                    });
                    setNewResName('');
                  }}
                >
                  <Plus size={12} />
                  Create
                </button>
              </div>

              {config.localResources.length === 0 ? (
                <div className="pi-hint">No local extensions, skills, or prompt templates found yet.</div>
              ) : (
                config.localResources.map((res) => (
                  <div key={res.path} className="pi-field-row" style={{ padding: '3px 0' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <span className="pi-tag">{res.kind}</span>
                      <span className="pi-tag muted">{res.scope}</span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{res.name}</span>
                    </div>
                    <button
                      type="button"
                      className="pi-btn"
                      onClick={() => postToHost({ type: 'openFile', path: res.path })}
                    >
                      <ExternalLink size={12} />
                      Edit
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        {/* MCP SERVERS TAB */}
        {tab === 'mcp' && (
          <>
            <div className="pi-card">
              <div className="pi-card-header">
                <div>
                  <h3 className="pi-card-title">MCP Servers (Global &amp; Project)</h3>
                  <p className="pi-card-sub">
                    Manage <code>mcp.json</code> stdio and streamable HTTP servers, exposure mode, and OAuth sign-in.
                  </p>
                </div>
                <button
                  type="button"
                  className="pi-btn"
                  onClick={() => {
                    const actionId = `mcp-diag-${Date.now()}`;
                    setLastMcpActionId(actionId);
                    postToHost({ type: 'mcpDiagnose', actionId });
                  }}
                >
                  <Server size={12} />
                  Test Connections
                </button>
              </div>

              {lastMcpActionId && cliOutputs[lastMcpActionId] && (
                <pre className="pi-tool-pre" style={{ padding: 8, background: 'var(--pi-bg)', borderRadius: 6 }}>
                  {cliOutputs[lastMcpActionId].output}
                </pre>
              )}

              <div className="pi-grid-2">
                <div className="pi-field">
                  <label className="pi-label">Server Name</label>
                  <input
                    className="pi-input"
                    value={mcpName}
                    onChange={(e) => setMcpName(e.target.value)}
                    placeholder="e.g. github, filesystem"
                  />
                </div>
                <div className="pi-field">
                  <label className="pi-label">Scope &amp; Transport</label>
                  <div style={{ display: 'flex', gap: 5 }}>
                    <select
                      className="pi-select"
                      value={mcpScope}
                      onChange={(e) => setMcpScope(e.target.value as 'global' | 'project')}
                    >
                      <option value="global">Global</option>
                      {config.workspaceDir && <option value="project">Project</option>}
                    </select>
                    <select
                      className="pi-select"
                      value={mcpType}
                      onChange={(e) => setMcpType(e.target.value as 'stdio' | 'http')}
                    >
                      <option value="stdio">stdio</option>
                      <option value="http">HTTP</option>
                    </select>
                  </div>
                </div>
              </div>

              {mcpType === 'stdio' ? (
                <div className="pi-grid-2">
                  <div className="pi-field">
                    <label className="pi-label">Command</label>
                    <input className="pi-input" value={mcpCommand} onChange={(e) => setMcpCommand(e.target.value)} />
                  </div>
                  <div className="pi-field">
                    <label className="pi-label">Args (space-separated)</label>
                    <input className="pi-input" value={mcpArgs} onChange={(e) => setMcpArgs(e.target.value)} />
                  </div>
                </div>
              ) : (
                <div className="pi-field">
                  <label className="pi-label">Streamable HTTP URL</label>
                  <input
                    className="pi-input"
                    value={mcpUrl}
                    onChange={(e) => setMcpUrl(e.target.value)}
                    placeholder="https://example.com/mcp"
                  />
                </div>
              )}

              <div className="pi-grid-2">
                <div className="pi-field">
                  <label className="pi-label">Tool Exposure</label>
                  <select
                    className="pi-select"
                    value={mcpExposure}
                    onChange={(e) =>
                      setMcpExposure(e.target.value as 'codemode' | 'deferred' | 'direct' | 'hidden')
                    }
                  >
                    <option value="codemode">codemode (default)</option>
                    <option value="deferred">deferred (tool_search)</option>
                    <option value="direct">direct (always declared)</option>
                    <option value="hidden">hidden</option>
                  </select>
                </div>
                <div className="pi-field">
                  <label className="pi-label">Description (optional)</label>
                  <input
                    className="pi-input"
                    value={mcpDesc}
                    onChange={(e) => setMcpDesc(e.target.value)}
                    placeholder="What this MCP server provides"
                  />
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="pi-btn primary"
                  disabled={!mcpName.trim() || (mcpType === 'http' && !mcpUrl.trim())}
                  onClick={addMcpServer}
                >
                  <Plus size={12} />
                  Add MCP Server
                </button>
              </div>
            </div>

            {(
              [
                ['global', config.globalMcp.mcpServers ?? {}],
                ['project', config.projectMcp.mcpServers ?? {}],
              ] as Array<['global' | 'project', Record<string, PiMcpServerConfig>]>
            ).map(([scope, servers]) =>
              Object.entries(servers).map(([name, srv]) => (
                <div key={`${scope}-${name}`} className="pi-card">
                  <div className="pi-card-header">
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="pi-card-title">{name}</span>
                        <span className="pi-tag muted">{scope}</span>
                        <span className="pi-tag">{srv.exposure ?? 'codemode'}</span>
                        {srv.enabled === false && <span className="pi-tag warn">disabled</span>}
                      </div>
                      <div className="pi-hint" style={{ marginTop: 2 }}>
                        <code>{srv.url || [srv.command, ...(srv.args ?? [])].join(' ')}</code>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      {srv.url && (
                        <button
                          type="button"
                          className="pi-btn"
                          onClick={() => postToHost({ type: 'mcpLogin', serverName: name })}
                        >
                          <LogIn size={12} />
                          OAuth
                        </button>
                      )}
                      <button
                        type="button"
                        className="pi-btn"
                        onClick={() =>
                          postToHost({
                            type: 'saveMcpServer',
                            scope,
                            name,
                            config: { ...srv, enabled: srv.enabled === false ? true : false },
                          })
                        }
                      >
                        {srv.enabled === false ? 'Enable' : 'Disable'}
                      </button>
                      <button
                        type="button"
                        className="pi-btn danger"
                        onClick={() => postToHost({ type: 'removeMcpServer', scope, name })}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                </div>
              )),
            )}
          </>
        )}

        {/* GENERAL & RUNTIME TAB */}
        {tab === 'general' && (
          <>
            <div className="pi-card">
              <div className="pi-card-header">
                <div>
                  <h3 className="pi-card-title">VS Code Extension Runtime</h3>
                  <p className="pi-card-sub">
                    Active: <strong>{runtime?.description ?? 'Unknown'}</strong>
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button type="button" className="pi-btn" onClick={() => postToHost({ type: 'showLogs' })}>
                    Logs
                  </button>
                  <button
                    type="button"
                    className="pi-btn primary"
                    onClick={() => postToHost({ type: 'restartRuntime' })}
                  >
                    <RefreshCw size={12} />
                    Restart
                  </button>
                </div>
              </div>

              <div className="pi-grid-2">
                <div className="pi-field">
                  <label className="pi-label">Runtime Mode</label>
                  <select
                    className="pi-select"
                    value={config.vscodeSettings.runtimeMode}
                    onChange={(e) =>
                      postToHost({ type: 'updateVscodeSetting', key: 'runtimeMode', value: e.target.value })
                    }
                  >
                    <option value="bundled">bundled (built-in Pi, zero CLI install required)</option>
                    <option value="auto">auto (prefer system CLI, fallback to bundled)</option>
                    <option value="system">system (require system Pi CLI)</option>
                  </select>
                </div>

                <div className="pi-field">
                  <label className="pi-label">Custom Executable / Script Path</label>
                  <input
                    className="pi-input"
                    defaultValue={config.vscodeSettings.executablePath}
                    placeholder="Optional path to pi binary or cli.js"
                    onBlur={(e) =>
                      postToHost({ type: 'updateVscodeSetting', key: 'executablePath', value: e.target.value.trim() })
                    }
                  />
                </div>
              </div>

              <label className="pi-field-row" style={{ cursor: 'pointer' }}>
                <div>
                  <div className="pi-label">Auto-approve trusted VS Code workspaces (--approve)</div>
                  <div className="pi-hint">Loads project .pi/ extensions, MCP servers, and settings automatically.</div>
                </div>
                <input
                  type="checkbox"
                  checked={config.vscodeSettings.autoApproveProject}
                  onChange={(e) =>
                    postToHost({ type: 'updateVscodeSetting', key: 'autoApproveProject', value: e.target.checked })
                  }
                />
              </label>
            </div>

            <div className="pi-card">
              <h3 className="pi-card-title">Pi Agent Behavior (settings.json)</h3>
              <div className="pi-grid-2">
                <div className="pi-field">
                  <label className="pi-label">Steering Delivery Mode</label>
                  <select
                    className="pi-select"
                    value={config.globalSettings.steeringMode ?? 'one-at-a-time'}
                    onChange={(e) =>
                      postToHost({
                        type: 'updatePiSettings',
                        scope: 'global',
                        patch: { steeringMode: e.target.value as 'all' | 'one-at-a-time' },
                      })
                    }
                  >
                    <option value="one-at-a-time">one-at-a-time</option>
                    <option value="all">all</option>
                  </select>
                </div>

                <div className="pi-field">
                  <label className="pi-label">Follow-up Delivery Mode</label>
                  <select
                    className="pi-select"
                    value={config.globalSettings.followUpMode ?? 'one-at-a-time'}
                    onChange={(e) =>
                      postToHost({
                        type: 'updatePiSettings',
                        scope: 'global',
                        patch: { followUpMode: e.target.value as 'all' | 'one-at-a-time' },
                      })
                    }
                  >
                    <option value="one-at-a-time">one-at-a-time</option>
                    <option value="all">all</option>
                  </select>
                </div>

                <div className="pi-field">
                  <label className="pi-label">Default Project Trust</label>
                  <select
                    className="pi-select"
                    value={config.globalSettings.defaultProjectTrust ?? 'ask'}
                    onChange={(e) =>
                      postToHost({
                        type: 'updatePiSettings',
                        scope: 'global',
                        patch: { defaultProjectTrust: e.target.value as 'ask' | 'always' | 'never' },
                      })
                    }
                  >
                    <option value="ask">ask</option>
                    <option value="always">always</option>
                    <option value="never">never</option>
                  </select>
                </div>

                <div className="pi-field">
                  <label className="pi-label">Transport Protocol</label>
                  <select
                    className="pi-select"
                    value={config.globalSettings.transport ?? 'auto'}
                    onChange={(e) =>
                      postToHost({
                        type: 'updatePiSettings',
                        scope: 'global',
                        patch: { transport: e.target.value as 'auto' | 'sse' | 'websocket' | 'websocket-cached' },
                      })
                    }
                  >
                    <option value="auto">auto</option>
                    <option value="sse">sse</option>
                    <option value="websocket">websocket</option>
                    <option value="websocket-cached">websocket-cached</option>
                  </select>
                </div>

                <div className="pi-field">
                  <label className="pi-label">Compaction Reserve Tokens</label>
                  <input
                    className="pi-input"
                    type="number"
                    defaultValue={config.globalSettings.compaction?.reserveTokens ?? 16384}
                    onBlur={(e) =>
                      postToHost({
                        type: 'updatePiSettings',
                        scope: 'global',
                        patch: {
                          compaction: {
                            ...config.globalSettings.compaction,
                            reserveTokens: Number(e.target.value) || 16384,
                          },
                        },
                      })
                    }
                  />
                </div>

                <div className="pi-field">
                  <label className="pi-label">Default Tools (comma-separated)</label>
                  <input
                    className="pi-input"
                    defaultValue={(config.globalSettings.defaultTools ?? ['read', 'bash', 'edit', 'write']).join(', ')}
                    placeholder="read, bash, edit, write, +codemode"
                    onBlur={(e) => {
                      const tools = e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean);
                      postToHost({
                        type: 'updatePiSettings',
                        scope: 'global',
                        patch: { defaultTools: tools.length ? tools : undefined },
                      });
                    }}
                  />
                </div>
              </div>

              <label className="pi-field-row" style={{ cursor: 'pointer' }}>
                <span className="pi-label">Enable Automatic Context Compaction</span>
                <input
                  type="checkbox"
                  checked={config.globalSettings.compaction?.enabled ?? true}
                  onChange={(e) =>
                    postToHost({
                      type: 'updatePiSettings',
                      scope: 'global',
                      patch: {
                        compaction: { ...config.globalSettings.compaction, enabled: e.target.checked },
                      },
                    })
                  }
                />
              </label>

              <label className="pi-field-row" style={{ cursor: 'pointer' }}>
                <span className="pi-label">Enable Automatic Retries on Rate Limit / 5xx</span>
                <input
                  type="checkbox"
                  checked={config.globalSettings.retry?.enabled ?? true}
                  onChange={(e) =>
                    postToHost({
                      type: 'updatePiSettings',
                      scope: 'global',
                      patch: {
                        retry: { ...config.globalSettings.retry, enabled: e.target.checked },
                      },
                    })
                  }
                />
              </label>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
