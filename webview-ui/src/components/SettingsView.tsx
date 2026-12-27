import React, { useEffect, useMemo, useState } from 'react';
import {
  ExternalLink,
  KeyRound,
  LogIn,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Server,
  Trash2,
} from 'lucide-react';
import {
  CustomProviderConfig,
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
  const [editingProvider, setEditingProvider] = useState<string | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [extraEnvInput, setExtraEnvInput] = useState('');

  // Custom OpenAI-compatible provider form (lives in Providers tab)
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customProvId, setCustomProvId] = useState('');
  const [customProvName, setCustomProvName] = useState('');
  const [customProvUrl, setCustomProvUrl] = useState('');
  const [customProvApi, setCustomProvApi] = useState<CustomProviderConfig['api']>('openai-completions');
  const [customProvKey, setCustomProvKey] = useState('');
  const [customProvAuthHeader, setCustomProvAuthHeader] = useState(false);
  const [customProvHeaders, setCustomProvHeaders] = useState('');
  const [customModelsText, setCustomModelsText] = useState('');
  const [customCtxWindow, setCustomCtxWindow] = useState('128000');
  const [customMaxTokens, setCustomMaxTokens] = useState('16384');
  const [customReasoning, setCustomReasoning] = useState(false);
  const [customVision, setCustomVision] = useState(false);

  // Models.json raw editor (Models tab)
  const [modelsJsonText, setModelsJsonText] = useState('');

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

  const configuredProvidersCount =
    config.providers.filter((p) => p.status !== 'none').length + (config.customProviders?.length ?? 0);

  const resetCustomForm = () => {
    setCustomProvId('');
    setCustomProvName('');
    setCustomProvUrl('');
    setCustomProvApi('openai-completions');
    setCustomProvKey('');
    setCustomProvAuthHeader(false);
    setCustomProvHeaders('');
    setCustomModelsText('');
    setCustomCtxWindow('128000');
    setCustomMaxTokens('16384');
    setCustomReasoning(false);
    setCustomVision(false);
  };

  const openEditCustomProvider = (cp: CustomProviderConfig) => {
    setCustomProvId(cp.id);
    setCustomProvName(cp.name ?? '');
    setCustomProvUrl(cp.baseUrl);
    setCustomProvApi(cp.api);
    setCustomProvKey('');
    setCustomProvAuthHeader(Boolean(cp.authHeader));
    setCustomProvHeaders(
      cp.headers
        ? Object.entries(cp.headers)
            .map(([k, v]) => `${k}: ${v}`)
            .join('\n')
        : '',
    );
    setCustomModelsText(cp.models.map((m) => m.id).join(', '));
    setCustomCtxWindow(String(cp.models[0]?.contextWindow ?? 128000));
    setCustomMaxTokens(String(cp.models[0]?.maxTokens ?? 16384));
    setCustomReasoning(Boolean(cp.models[0]?.reasoning));
    setCustomVision(Boolean(cp.models[0]?.vision));
    setShowCustomForm(true);
  };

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

  const saveCustomOpenAiProvider = (reload: boolean) => {
    const id = customProvId.trim();
    const baseUrl = customProvUrl.trim();
    const modelIds = customModelsText
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!id || !baseUrl || modelIds.length === 0) return;

    let headers: Record<string, string> | undefined;
    if (customProvHeaders.trim()) {
      headers = {};
      for (const line of customProvHeaders.split('\n')) {
        const idx = line.indexOf(':');
        if (idx > 0) {
          headers[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
        }
      }
    }

    const ctxWin = Number(customCtxWindow) || 128000;
    const maxTok = Number(customMaxTokens) || 16384;

    postToHost({
      type: 'saveCustomProvider',
      reload,
      provider: {
        id,
        name: customProvName.trim() || undefined,
        baseUrl,
        api: customProvApi,
        apiKey: customProvKey.trim() || undefined,
        authHeader: customProvAuthHeader,
        headers,
        models: modelIds.map((mId) => ({
          id: mId,
          name: mId,
          reasoning: customReasoning,
          vision: customVision,
          contextWindow: ctxWin,
          maxTokens: maxTok,
        })),
      },
    });
    setShowCustomForm(false);
    resetCustomForm();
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
        <div className="pi-settings-content">
        {/* PROVIDERS & AUTH TAB */}
        {tab === 'providers' && (
          <>
            <div className="pi-card">
              <div className="pi-card-header">
                <div className="pi-card-header-main">
                  <h3 className="pi-card-title">Custom OpenAI-Compatible Providers</h3>
                  <p className="pi-card-sub">
                    Connect any OpenAI-format API (Ollama, vLLM, LM Studio, LiteLLM, DeepSeek, Groq, Together, or
                    self-hosted gateways). Saved in <code>{config.agentDir}/models.json</code>.
                  </p>
                </div>
                <div className="pi-card-actions">
                  <button
                    type="button"
                    className="pi-btn primary"
                    onClick={() => {
                      if (showCustomForm) {
                        setShowCustomForm(false);
                        resetCustomForm();
                      } else {
                        resetCustomForm();
                        setShowCustomForm(true);
                      }
                    }}
                  >
                    <Plus size={12} />
                    {showCustomForm ? 'Close' : 'Add Custom API'}
                  </button>
                </div>
              </div>

              {showCustomForm && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    paddingTop: 8,
                    borderTop: '1px solid var(--pi-border)',
                  }}
                >
                  <div className="pi-grid-2">
                    <div className="pi-field">
                      <label className="pi-label">Provider ID *</label>
                      <input
                        className="pi-input"
                        value={customProvId}
                        onChange={(e) => setCustomProvId(e.target.value)}
                        placeholder="e.g. my-openai, ollama, litellm"
                      />
                    </div>
                    <div className="pi-field">
                      <label className="pi-label">Display Name (optional)</label>
                      <input
                        className="pi-input"
                        value={customProvName}
                        onChange={(e) => setCustomProvName(e.target.value)}
                        placeholder="e.g. Company OpenAI Proxy"
                      />
                    </div>
                    <div className="pi-field">
                      <label className="pi-label">Base URL *</label>
                      <input
                        className="pi-input"
                        value={customProvUrl}
                        onChange={(e) => setCustomProvUrl(e.target.value)}
                        placeholder="https://api.example.com/v1 or http://localhost:11434/v1"
                      />
                    </div>
                    <div className="pi-field">
                      <label className="pi-label">API Format</label>
                      <select
                        className="pi-select"
                        value={customProvApi}
                        onChange={(e) => setCustomProvApi(e.target.value as CustomProviderConfig['api'])}
                      >
                        <option value="openai-completions">OpenAI Chat Completions (standard /v1)</option>
                        <option value="openai-responses">OpenAI Responses API</option>
                        <option value="anthropic-messages">Anthropic Messages API</option>
                        <option value="google-generative-ai">Google Generative AI API</option>
                      </select>
                    </div>
                  </div>

                  <div className="pi-field">
                    <label className="pi-label">API Key (literal key, $ENV_VAR, or !command)</label>
                    <input
                      className="pi-input"
                      type="password"
                      value={customProvKey}
                      onChange={(e) => setCustomProvKey(e.target.value)}
                      placeholder="sk-... or $MY_API_KEY (leave blank to keep existing key when editing)"
                    />
                  </div>

                  <div className="pi-field">
                    <label className="pi-label">Model IDs * (comma or newline separated)</label>
                    <textarea
                      className="pi-textarea"
                      rows={2}
                      value={customModelsText}
                      onChange={(e) => setCustomModelsText(e.target.value)}
                      placeholder="gpt-4o, qwen3-coder:32b, deepseek-chat"
                    />
                  </div>

                  <div className="pi-grid-2">
                    <div className="pi-field">
                      <label className="pi-label">Context Window (tokens)</label>
                      <input
                        className="pi-input"
                        type="number"
                        value={customCtxWindow}
                        onChange={(e) => setCustomCtxWindow(e.target.value)}
                      />
                    </div>
                    <div className="pi-field">
                      <label className="pi-label">Max Output Tokens</label>
                      <input
                        className="pi-input"
                        type="number"
                        value={customMaxTokens}
                        onChange={(e) => setCustomMaxTokens(e.target.value)}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={customReasoning}
                        onChange={(e) => setCustomReasoning(e.target.checked)}
                      />
                      Reasoning / Thinking
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={customVision}
                        onChange={(e) => setCustomVision(e.target.checked)}
                      />
                      Image Input (Vision)
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={customProvAuthHeader}
                        onChange={(e) => setCustomProvAuthHeader(e.target.checked)}
                      />
                      Force Authorization: Bearer header
                    </label>
                  </div>

                  <div className="pi-field">
                    <label className="pi-label">Custom Headers (optional, Header-Name: value per line)</label>
                    <textarea
                      className="pi-textarea"
                      rows={2}
                      value={customProvHeaders}
                      onChange={(e) => setCustomProvHeaders(e.target.value)}
                      placeholder="X-Custom-Header: value"
                    />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="pi-btn"
                      onClick={() => {
                        setShowCustomForm(false);
                        resetCustomForm();
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="pi-btn primary"
                      disabled={!customProvId.trim() || !customProvUrl.trim() || !customModelsText.trim()}
                      onClick={() => saveCustomOpenAiProvider(true)}
                    >
                      <Save size={12} />
                      Save &amp; Reload Pi
                    </button>
                  </div>
                </div>
              )}

              {(config.customProviders ?? []).length === 0 && !showCustomForm ? (
                <div className="pi-hint">
                  No custom OpenAI-compatible providers added yet. Click <strong>Add Custom API</strong> to connect any
                  OpenAI-format endpoint.
                </div>
              ) : (
                (config.customProviders ?? []).map((cp) => (
                  <div
                    key={cp.id}
                    style={{
                      paddingTop: 8,
                      borderTop: '1px solid var(--pi-border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div className="pi-card-header">
                      <div className="pi-card-header-main">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span className="pi-card-title">{cp.name || cp.id}</span>
                          <span className="pi-hint">({cp.id})</span>
                          <span className="pi-tag">{cp.api}</span>
                          {cp.maskedApiKey && <span className="pi-tag ok">Key {cp.maskedApiKey}</span>}
                        </div>
                        <div className="pi-hint" style={{ marginTop: 2 }}>
                          <code>{cp.baseUrl}</code>
                        </div>
                      </div>
                      <div className="pi-card-actions">
                        <button
                          type="button"
                          className="pi-btn"
                          onClick={() => openEditCustomProvider(cp)}
                          title="Edit custom provider"
                        >
                          <Pencil size={12} />
                          Edit
                        </button>
                        <button
                          type="button"
                          className="pi-btn danger"
                          onClick={() => postToHost({ type: 'removeCustomProvider', providerId: cp.id })}
                          title="Remove custom provider from models.json"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                    {cp.models.length > 0 && (
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 2 }}>
                        {cp.models.map((m) => (
                          <span key={m.id} className="pi-tag muted">
                            {m.id}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="pi-card">
              <div className="pi-card-header">
                <div className="pi-card-header-main">
                  <h3 className="pi-card-title">Major Built-In Providers</h3>
                  <p className="pi-card-sub">
                    Credentials stored in <code>{config.agentDir}/auth.json</code> (shared with Pi CLI). Supports API
                    keys, OAuth sign-in, env vars, and <code>!command</code> lookups.
                  </p>
                </div>
                <div className="pi-card-actions">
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
              </div>
            </div>

            {config.providers.map((prov) => {
              const isEditing = editingProvider === prov.id;
              return (
                <div key={prov.id} className="pi-card">
                  <div className="pi-card-header">
                    <div className="pi-card-header-main">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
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

                    <div className="pi-card-actions">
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
                        placeholder="Optional provider env vars (KEY=VALUE per line)"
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
                          Save &amp; Reload Pi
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

              <label className="pi-toggle-row" style={{ marginTop: 4 }}>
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
              <div className="pi-card-header">
                <div className="pi-card-header-main">
                  <h3 className="pi-card-title">Advanced models.json Editor</h3>
                  <p className="pi-card-sub">
                    Full control over custom OpenAI-compatible providers, modelOverrides, headers, and compat.
                  </p>
                </div>
                <div className="pi-card-actions">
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
                <div className="pi-card-header" style={{ marginTop: 4 }}>
                  <div className="pi-card-header-main">
                    <div className="pi-label">{activeRule.label}</div>
                    <div className="pi-hint">{activeRule.description}</div>
                    <div className="pi-hint">
                      <code>{activeRule.filePath}</code>
                    </div>
                  </div>
                  <div className="pi-card-actions">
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
                <div className="pi-card-header-main">
                  <h3 className="pi-card-title">Built-in Pi Extensions</h3>
                  <p className="pi-card-sub">Toggle built-in extensions in global settings (restart Pi to apply).</p>
                </div>
                <div className="pi-card-actions">
                  <button type="button" className="pi-btn" onClick={() => postToHost({ type: 'restartRuntime' })}>
                    <RefreshCw size={12} />
                    Reload Pi
                  </button>
                </div>
              </div>
              {config.builtinExtensions.map((ext) => (
                <label key={ext.name} className="pi-toggle-row" style={{ padding: '4px 0' }}>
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
                <div className="pi-card-header-main">
                  <h3 className="pi-card-title">Pi Packages (npm / git / local)</h3>
                  <p className="pi-card-sub">Install or remove Pi extension &amp; skill packages using the bundled CLI.</p>
                </div>
                <div className="pi-card-actions">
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
              </div>

              <div className="pi-inline-form">
                <input
                  className="pi-input"
                  style={{ flex: '1 1 180px' }}
                  value={pkgSource}
                  onChange={(e) => setPkgSource(e.target.value)}
                  placeholder="npm:@org/pi-pkg, git:github.com/user/repo, or ./local-dir"
                />
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, whiteSpace: 'nowrap', flexShrink: 0 }}>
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
                    <div className="pi-field-row-main" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <code>{source}</code>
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
              <div className="pi-inline-form">
                <select
                  className="pi-select"
                  style={{ flex: '0 1 115px', width: 'auto', minWidth: 96 }}
                  value={newResKind}
                  onChange={(e) => setNewResKind(e.target.value as 'extension' | 'skill' | 'prompt')}
                >
                  <option value="extension">Extension</option>
                  <option value="skill">Skill</option>
                  <option value="prompt">Prompt</option>
                </select>
                <select
                  className="pi-select"
                  style={{ flex: '0 1 100px', width: 'auto', minWidth: 88 }}
                  value={newResScope}
                  onChange={(e) => setNewResScope(e.target.value as 'global' | 'project')}
                >
                  <option value="global">Global</option>
                  {config.workspaceDir && <option value="project">Project</option>}
                </select>
                <input
                  className="pi-input"
                  style={{ flex: '1 1 140px' }}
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
                    <div className="pi-field-row-main" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span className="pi-tag">{res.kind}</span>
                      <span className="pi-tag muted">{res.scope}</span>
                      <span style={{ overflowWrap: 'anywhere' }}>{res.name}</span>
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
                <div className="pi-card-header-main">
                  <h3 className="pi-card-title">MCP Servers (Global &amp; Project)</h3>
                  <p className="pi-card-sub">
                    Manage <code>mcp.json</code> stdio and streamable HTTP servers, exposure mode, and OAuth sign-in.
                  </p>
                </div>
                <div className="pi-card-actions">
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
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    <select
                      className="pi-select"
                      style={{ flex: '1 1 90px' }}
                      value={mcpScope}
                      onChange={(e) => setMcpScope(e.target.value as 'global' | 'project')}
                    >
                      <option value="global">Global</option>
                      {config.workspaceDir && <option value="project">Project</option>}
                    </select>
                    <select
                      className="pi-select"
                      style={{ flex: '1 1 90px' }}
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
                    <div className="pi-card-header-main">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span className="pi-card-title">{name}</span>
                        <span className="pi-tag muted">{scope}</span>
                        <span className="pi-tag">{srv.exposure ?? 'codemode'}</span>
                        {srv.enabled === false && <span className="pi-tag warn">disabled</span>}
                      </div>
                      <div className="pi-hint" style={{ marginTop: 2 }}>
                        <code>{srv.url || [srv.command, ...(srv.args ?? [])].join(' ')}</code>
                      </div>
                    </div>
                    <div className="pi-card-actions">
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
                <div className="pi-card-header-main">
                  <h3 className="pi-card-title">VS Code Extension Runtime</h3>
                  <p className="pi-card-sub">
                    Active: <strong>{runtime?.description ?? 'Unknown'}</strong>
                  </p>
                </div>
                <div className="pi-card-actions">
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

              <label className="pi-toggle-row">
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

              <label className="pi-toggle-row">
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

              <label className="pi-toggle-row">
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
    </div>
  );
};
