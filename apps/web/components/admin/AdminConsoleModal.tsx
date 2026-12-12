"use client";

import { useCallback, useEffect, useState } from "react";
import type { StudioEditorMode } from "../editors/EditorContract";
import { useNotifications } from "../ui/NotificationProvider";
import type {
  AiConfig,
  AiModelEntry,
  BrandConfig,
  ComplianceConfig,
  IntegrationsConfig,
  ResolvedTenantSettings,
  SecurityConfig
} from "../../lib/tenant-settings";

type AdminTab = "users" | "branding" | "ai" | "integrations" | "security" | "compliance";

interface AdminUserRow {
  id: string;
  email: string;
  displayName: string | null;
  role: "ADMIN" | "EDITOR" | "VIEWER";
  status: "ACTIVE" | "SUSPENDED";
  lastLoginAt: string | null;
  createdAt: string;
}

interface UserSummary {
  total: number;
  active: number;
  suspended: number;
  admins: number;
  editors: number;
  viewers: number;
  planCode: string;
  seatLimit: number;
}

interface UsageMetrics {
  users: number;
  seatLimit: number;
  projects: number;
  assets: number;
  assetStorageBytes: number;
  captureJobs: number;
  privacyRequests: number;
}

interface AuditEntry {
  id: string;
  actorId: string;
  action: string;
  metadata: unknown;
  createdAt: string;
}

interface AdminConsoleModalProps {
  currentUserId: string;
  onClose(): void;
  onSettingsApplied(settings: ResolvedTenantSettings): void;
}

interface ModelTestFeedback {
  ok: boolean;
  latencyMs: number;
  endpoint?: string;
  responsePreview?: string;
  inputTokens?: number;
  outputTokens?: number;
  error?: string;
  testedAt: string;
}

const ALL_EDITORS: Array<{ id: StudioEditorMode; label: string }> = [
  { id: "preview", label: "Preview" },
  { id: "freeform", label: "Freeform" },
  { id: "grapesjs", label: "GrapesJS" },
  { id: "puck", label: "Puck" },
  { id: "craftjs", label: "Craft.js" }
];

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function AdminConsoleModal({
  currentUserId,
  onClose,
  onSettingsApplied
}: AdminConsoleModalProps) {
  const { notify, confirm } = useNotifications();
  const [tab, setTab] = useState<AdminTab>("users");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // Settings & usage state
  const [settings, setSettings] = useState<ResolvedTenantSettings | null>(null);
  const [tenantName, setTenantName] = useState("");
  const [brand, setBrand] = useState<BrandConfig | null>(null);
  const [ai, setAi] = useState<AiConfig | null>(null);
  const [integrations, setIntegrations] = useState<IntegrationsConfig | null>(null);
  const [security, setSecurity] = useState<SecurityConfig | null>(null);
  const [compliance, setCompliance] = useState<ComplianceConfig | null>(null);
  const [allowedDomainsText, setAllowedDomainsText] = useState("");
  const [usage, setUsage] = useState<UsageMetrics | null>(null);
  const [planCode, setPlanCode] = useState("FREE");
  const [diagnostics, setDiagnostics] = useState<{ scraperWorkerConfigured: boolean; databaseConnected: boolean; nodeVersion: string } | null>(null);

  // Ephemeral secret rotation inputs (never prefilled from server)
  const [secretInputs, setSecretInputs] = useState({
    openaiApiKey: "",
    anthropicApiKey: "",
    wordpressServiceToken: "",
    figmaClientSecret: "",
    payfastMerchantKey: "",
    payfastPassphrase: ""
  });

  // Users state
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [userSummary, setUserSummary] = useState<UserSummary | null>(null);
  const [userQuery, setUserQuery] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserName, setNewUserName] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserRole, setNewUserRole] = useState<"ADMIN" | "EDITOR" | "VIEWER">("EDITOR");
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPassword, setResetPassword] = useState("");

  // Audit state
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [auditFilter, setAuditFilter] = useState("");

  // AI Models management & live testing state
  const [testingModelId, setTestingModelId] = useState<string | null>(null);
  const [modelTestResults, setModelTestResults] = useState<Record<string, ModelTestFeedback>>({});
  const [newModelLabel, setNewModelLabel] = useState("");
  const [newModelProvider, setNewModelProvider] = useState<AiModelEntry["provider"]>("custom");
  const [newModelId, setNewModelId] = useState("");
  const [newModelBaseUrl, setNewModelBaseUrl] = useState("http://127.0.0.1:1234/v1");
  const [newModelFormat, setNewModelFormat] = useState<AiModelEntry["apiFormat"]>("openai-compatible");
  const [newModelMaxTokens, setNewModelMaxTokens] = useState(16000);
  const [newModelApiKey, setNewModelApiKey] = useState("");
  const [newModelNotes, setNewModelNotes] = useState("");
  const [draftTestResult, setDraftTestResult] = useState<ModelTestFeedback | null>(null);

  const loadSettings = useCallback(async () => {
    const res = await fetch("/api/admin/settings");
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error ?? "Unable to load admin settings");
    const resolved = data.settings as ResolvedTenantSettings;
    setSettings(resolved);
    setTenantName(resolved.tenantName);
    setBrand(resolved.brandConfig);
    setAi(resolved.aiConfig);
    setIntegrations(resolved.integrationsConfig);
    setSecurity(resolved.securityConfig);
    setAllowedDomainsText(resolved.securityConfig.allowedEmailDomains.join(", "));
    setCompliance(resolved.complianceConfig);
    setUsage(data.usage);
    setPlanCode(data.subscription?.planCode ?? "FREE");
    setDiagnostics(data.runtimeDiagnostics ?? null);
  }, []);

  const loadUsers = useCallback(async (q = "") => {
    const url = q ? `/api/admin/users?q=${encodeURIComponent(q)}` : "/api/admin/users";
    const res = await fetch(url);
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error ?? "Unable to load tenant users");
    setUsers(data.users ?? []);
    setUserSummary(data.summary ?? null);
  }, []);

  const loadAudit = useCallback(async (action = "") => {
    const url = action ? `/api/admin/audit?action=${encodeURIComponent(action)}` : "/api/admin/audit";
    const res = await fetch(url);
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error ?? "Unable to load audit logs");
    setAuditLogs(data.logs ?? []);
  }, []);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      setErrorMsg("");
      try {
        await Promise.all([loadSettings(), loadUsers(), loadAudit()]);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to load admin console");
      } finally {
        setLoading(false);
      }
    })();
  }, [loadSettings, loadUsers, loadAudit]);

  async function createUser(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: newUserEmail,
          displayName: newUserName || undefined,
          password: newUserPassword,
          role: newUserRole
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "Could not create user");
      setNewUserEmail("");
      setNewUserName("");
      setNewUserPassword("");
      setNewUserRole("EDITOR");
      setStatusMsg(`Provisioned user ${data.user.email} (${data.user.role})`);
      await Promise.all([loadUsers(userQuery), loadSettings(), loadAudit(auditFilter)]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create user");
    } finally {
      setSaving(false);
    }
  }

  async function patchUser(userId: string, body: Record<string, unknown>, successText: string) {
    setSaving(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "Could not update user");
      setStatusMsg(successText);
      setResetTargetId(null);
      setResetPassword("");
      await Promise.all([loadUsers(userQuery), loadAudit(auditFilter)]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "User update failed");
    } finally {
      setSaving(false);
    }
  }

  async function deleteUser(userId: string, email: string) {
    const confirmed = await confirm({
      title: "Remove User Account?",
      message: `Permanently remove ${email} from this tenant?`,
      detail: "Their active sessions will be invalidated immediately. Audit history is preserved.",
      severity: "danger",
      confirmText: "Remove user",
      cancelText: "Keep user"
    });
    if (!confirmed) return;

    setSaving(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch(`/api/admin/users/${userId}`, { method: "DELETE" });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "Could not delete user");
      setStatusMsg(`Removed user ${email}`);
      notify({ title: "User removed", message: `${email} was removed from the tenant directory.`, severity: "warning" });
      await Promise.all([loadUsers(userQuery), loadSettings(), loadAudit(auditFilter)]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "User deletion failed";
      setErrorMsg(msg);
      notify({ title: "User deletion failed", message: msg, severity: "error" });
    } finally {
      setSaving(false);
    }
  }

  async function saveSection(payload: Record<string, unknown>, label: string) {
    setSaving(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "Could not save settings");
      const updated = data.settings as ResolvedTenantSettings;
      setSettings(updated);
      setTenantName(updated.tenantName);
      setBrand(updated.brandConfig);
      setAi(updated.aiConfig);
      setIntegrations(updated.integrationsConfig);
      setSecurity(updated.securityConfig);
      setAllowedDomainsText(updated.securityConfig.allowedEmailDomains.join(", "));
      setCompliance(updated.complianceConfig);
      onSettingsApplied(updated);
      setStatusMsg(`${label} saved and applied live.`);
      await loadAudit(auditFilter);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setSaving(false);
    }
  }

  async function rotateSecret(key: keyof typeof secretInputs, clear = false) {
    if (clear) {
      const confirmed = await confirm({
        title: "Clear Encrypted Secret?",
        message: `Remove stored credential "${key}" from this tenant?`,
        detail: "Integrations relying on this secret will fall back to environment configuration or pause until rotated.",
        severity: "danger",
        confirmText: "Clear secret",
        cancelText: "Cancel"
      });
      if (!confirmed) return;
    }
    const value = clear ? null : secretInputs[key].trim();
    if (!clear && !value) {
      setErrorMsg("Enter a secret value before saving, or click Clear.");
      return;
    }
    await saveSection({ secrets: { [key]: value } }, clear ? `${key} cleared` : `${key} encrypted & rotated`);
    notify({
      title: clear ? "Secret cleared" : "Secret encrypted & saved",
      message: `${key} updated with AES-256-GCM protection.`,
      severity: clear ? "warning" : "success"
    });
    setSecretInputs((prev) => ({ ...prev, [key]: "" }));
  }

  function applyModelPreset(preset: "openai" | "anthropic" | "ollama" | "openrouter" | "lmstudio") {
    setDraftTestResult(null);
    if (preset === "openai") {
      setNewModelProvider("openai");
      setNewModelLabel("OpenAI — GPT-4o");
      setNewModelId("gpt-4o");
      setNewModelBaseUrl("https://api.openai.com/v1");
      setNewModelFormat("openai-compatible");
      setNewModelMaxTokens(16000);
      setNewModelNotes("OpenAI flagship model");
    } else if (preset === "anthropic") {
      setNewModelProvider("anthropic");
      setNewModelLabel("Anthropic — Claude Sonnet 4");
      setNewModelId("claude-sonnet-4-20250514");
      setNewModelBaseUrl("https://api.anthropic.com/v1");
      setNewModelFormat("anthropic");
      setNewModelMaxTokens(8192);
      setNewModelNotes("Anthropic Messages API");
    } else if (preset === "ollama") {
      setNewModelProvider("ollama");
      setNewModelLabel("Ollama — Qwen 2.5 Coder");
      setNewModelId("qwen2.5-coder:14b");
      setNewModelBaseUrl(ai?.ollamaBaseUrl || "http://127.0.0.1:11434");
      setNewModelFormat("ollama");
      setNewModelMaxTokens(16000);
      setNewModelNotes("Local Ollama model");
    } else if (preset === "openrouter") {
      setNewModelProvider("custom");
      setNewModelLabel("OpenRouter — Custom Model");
      setNewModelId("meta-llama/llama-3.3-70b-instruct");
      setNewModelBaseUrl("https://openrouter.ai/api/v1");
      setNewModelFormat("openai-compatible");
      setNewModelMaxTokens(16000);
      setNewModelNotes("Custom OpenAI-compatible provider");
    } else {
      setNewModelProvider("custom");
      setNewModelLabel("LM Studio / vLLM Local");
      setNewModelId("local-model");
      setNewModelBaseUrl("http://127.0.0.1:1234/v1");
      setNewModelFormat("openai-compatible");
      setNewModelMaxTokens(16000);
      setNewModelNotes("Local OpenAI-compatible inference server");
    }
  }

  async function testSavedAiModel(model: AiModelEntry) {
    setTestingModelId(model.id);
    setErrorMsg("");
    try {
      const res = await fetch("/api/admin/ai/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ modelEntryId: model.id })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.result) throw new Error(data?.error ?? "Model test failed");
      const r = data.result as Omit<ModelTestFeedback, "testedAt">;
      const feedback: ModelTestFeedback = { ...r, testedAt: new Date().toLocaleTimeString() };
      setModelTestResults((prev) => ({ ...prev, [model.id]: feedback }));
      notify({
        title: r.ok ? `Model "${model.label}" passed` : `Model "${model.label}" failed`,
        message: r.ok
          ? `Responded in ${r.latencyMs} ms (${r.outputTokens ?? 0} output tokens).`
          : (r.error ?? "Connection test failed"),
        severity: r.ok ? "success" : "error"
      });
      await loadAudit(auditFilter);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Model test failed";
      setModelTestResults((prev) => ({
        ...prev,
        [model.id]: { ok: false, latencyMs: 0, error: msg, testedAt: new Date().toLocaleTimeString() }
      }));
      notify({ title: `Model "${model.label}" test error`, message: msg, severity: "error" });
    } finally {
      setTestingModelId(null);
    }
  }

  async function testDraftAiModel() {
    if (!newModelId.trim()) {
      setErrorMsg("Enter a Model ID before running a connection test.");
      return;
    }
    setTestingModelId("__draft__");
    setErrorMsg("");
    try {
      const res = await fetch("/api/admin/ai/test", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          provider: newModelProvider,
          modelId: newModelId.trim(),
          baseUrl: newModelBaseUrl.trim(),
          apiFormat: newModelFormat,
          apiKey: newModelApiKey.trim() || undefined
        })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.result) throw new Error(data?.error ?? "Draft model test failed");
      const r = data.result as Omit<ModelTestFeedback, "testedAt">;
      const feedback: ModelTestFeedback = { ...r, testedAt: new Date().toLocaleTimeString() };
      setDraftTestResult(feedback);
      notify({
        title: r.ok ? `Custom model "${newModelId.trim()}" verified` : `Test failed for "${newModelId.trim()}"`,
        message: r.ok ? `Live response in ${r.latencyMs} ms.` : (r.error ?? "Connection failed"),
        severity: r.ok ? "success" : "error"
      });
      await loadAudit(auditFilter);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Draft model test failed";
      setDraftTestResult({ ok: false, latencyMs: 0, error: msg, testedAt: new Date().toLocaleTimeString() });
      notify({ title: "Model test failed", message: msg, severity: "error" });
    } finally {
      setTestingModelId(null);
    }
  }

  async function addAiModel(e: React.FormEvent) {
    e.preventDefault();
    if (!ai) return;
    const cleanModelId = newModelId.trim();
    const cleanLabel = newModelLabel.trim() || `${newModelProvider.toUpperCase()} — ${cleanModelId}`;
    if (!cleanModelId) {
      setErrorMsg("Model ID is required.");
      return;
    }
    const slugBase = `${newModelProvider}-${cleanModelId}`
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || `model-${Date.now()}`;
    let uniqueId = slugBase;
    let suffix = 2;
    while (ai.models.some((m) => m.id === uniqueId)) {
      uniqueId = `${slugBase.slice(0, 56)}-${suffix++}`;
    }

    const entry: AiModelEntry = {
      id: uniqueId,
      label: cleanLabel.slice(0, 120),
      provider: newModelProvider,
      modelId: cleanModelId,
      baseUrl: newModelBaseUrl.trim(),
      apiFormat: newModelFormat,
      isCustom: newModelProvider === "custom",
      enabled: true,
      maxTokens: Math.max(256, Math.min(200_000, Number(newModelMaxTokens) || 16_000)),
      notes: newModelNotes.trim().slice(0, 240)
    };

    const nextAi: AiConfig = {
      ...ai,
      models: [...ai.models, entry],
      activeModelId: ai.activeModelId || entry.id
    };

    const payload: Record<string, unknown> = { aiConfig: nextAi };
    if (newModelApiKey.trim()) {
      payload.secrets = { customModelKeys: { [entry.id]: newModelApiKey.trim() } };
    }

    await saveSection(payload, `AI model "${entry.label}" added`);
    notify({
      title: "AI model added",
      message: `${entry.label} (${entry.modelId}) is now in the model registry.`,
      severity: "success"
    });
    setNewModelLabel("");
    setNewModelId("");
    setNewModelApiKey("");
    setNewModelNotes("");
    setDraftTestResult(null);
  }

  async function setActiveAiModel(model: AiModelEntry) {
    if (!ai) return;
    const nextAi: AiConfig = {
      ...ai,
      activeProvider: model.provider,
      activeModelId: model.id,
      ...(model.provider === "openai" ? { openaiModel: model.modelId } : {}),
      ...(model.provider === "anthropic" ? { anthropicModel: model.modelId } : {}),
      ...(model.provider === "ollama" ? { ollamaModel: model.modelId, ...(model.baseUrl ? { ollamaBaseUrl: model.baseUrl } : {}) } : {})
    };
    await saveSection({ aiConfig: nextAi }, `Active AI model set to ${model.label}`);
    notify({
      title: "Active AI model updated",
      message: `VisualBliss will now use ${model.label} (${model.modelId}).`,
      severity: "success"
    });
  }

  async function removeAiModel(model: AiModelEntry) {
    if (!ai) return;
    const ok = await confirm({
      title: "Remove AI Model?",
      message: `Remove "${model.label}" (${model.modelId}) from the tenant AI model registry?`,
      detail: "Any custom encrypted API key bound specifically to this model entry will also be removed.",
      severity: "danger",
      confirmText: "Remove model",
      cancelText: "Cancel"
    });
    if (!ok) return;

    const remaining = ai.models.filter((m) => m.id !== model.id);
    const nextActive = ai.activeModelId === model.id ? (remaining[0]?.id ?? "") : ai.activeModelId;
    const nextActiveEntry = remaining.find((m) => m.id === nextActive);
    const nextAi: AiConfig = {
      ...ai,
      models: remaining,
      activeModelId: nextActive,
      ...(nextActiveEntry ? { activeProvider: nextActiveEntry.provider } : {})
    };

    const payload: Record<string, unknown> = { aiConfig: nextAi };
    if (settings?.secretStatus.customModelKeys?.[model.id]) {
      payload.secrets = { customModelKeys: { [model.id]: null } };
    }
    await saveSection(payload, `AI model "${model.label}" removed`);
    setModelTestResults((prev) => {
      const next = { ...prev };
      delete next[model.id];
      return next;
    });
    notify({
      title: "AI model removed",
      message: `${model.label} was removed from the registry.`,
      severity: "warning"
    });
  }

  async function switchPlan(nextPlan: "FREE" | "PRO" | "ENTERPRISE") {
    setSaving(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const res = await fetch("/api/billing/subscription", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ planCode: nextPlan })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? "Could not update subscription plan");
      setPlanCode(nextPlan);
      setStatusMsg(`Tenant subscription updated to ${nextPlan}`);
      await Promise.all([loadSettings(), loadUsers(userQuery), loadAudit(auditFilter)]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Plan update failed");
    } finally {
      setSaving(false);
    }
  }

  async function downloadJson(endpoint: string, filename: string) {
    try {
      const res = await fetch(endpoint);
      if (!res.ok) throw new Error(`Export failed (HTTP ${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg(`Downloaded ${filename}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Export failed");
    }
  }

  function toggleEditor(editorId: StudioEditorMode) {
    if (!security) return;
    const exists = security.enabledEditors.includes(editorId);
    let next = exists
      ? security.enabledEditors.filter((e) => e !== editorId)
      : [...security.enabledEditors, editorId];
    if (next.length === 0) next = ["preview"];
    const nextDefault = next.includes(security.defaultEditor) ? security.defaultEditor : next[0];
    setSecurity({ ...security, enabledEditors: next, defaultEditor: nextDefault });
  }

  const tabs: Array<{ id: AdminTab; label: string }> = [
    { id: "users", label: "Users & RBAC" },
    { id: "branding", label: "Bespoke Branding" },
    { id: "ai", label: "AI & Models" },
    { id: "integrations", label: "Integrations & Billing" },
    { id: "security", label: "Security & Editors" },
    { id: "compliance", label: "POPIA & Audit" }
  ];

  return (
    <div className="studio-modal-backdrop" role="dialog" aria-label="SaaS Administration & Solution Management">
      <div className="studio-modal admin-console-modal">
        <div className="studio-modal-header">
          <div>
            <strong>SaaS Administration & Solution Management</strong>
            {settings && (
              <small className="admin-subtitle">
                Tenant: {settings.tenantName} ({settings.tenantSlug}) · Plan: {planCode}
              </small>
            )}
          </div>
          <button type="button" onClick={onClose} aria-label="Close admin console">×</button>
        </div>

        {usage && (
          <div className="admin-kpi-strip" aria-label="Tenant metrics">
            <div className="admin-kpi-card">
              <span>SEATS</span>
              <strong>{usage.users} / {usage.seatLimit}</strong>
            </div>
            <div className="admin-kpi-card">
              <span>PROJECTS</span>
              <strong>{usage.projects}</strong>
            </div>
            <div className="admin-kpi-card">
              <span>ASSET VAULT</span>
              <strong>{usage.assets} ({formatMb(usage.assetStorageBytes)})</strong>
            </div>
            <div className="admin-kpi-card">
              <span>CAPTURE JOBS</span>
              <strong>{usage.captureJobs}</strong>
            </div>
            <div className="admin-kpi-card">
              <span>SERVICES</span>
              <strong>DB OK · {diagnostics?.scraperWorkerConfigured ? "Worker OK" : "HTTP Mode"}</strong>
            </div>
          </div>
        )}

        <div className="admin-tab-bar" role="tablist" aria-label="Admin sections">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={tab === t.id ? "active" : ""}
              onClick={() => { setTab(t.id); setErrorMsg(""); setStatusMsg(""); }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {statusMsg && <p className="inline-status" role="status">{statusMsg}</p>}
        {errorMsg && <p className="inline-error" role="alert">{errorMsg}</p>}

        {loading ? (
          <p className="admin-muted">Loading tenant administration settings...</p>
        ) : (
          <div className="admin-tab-body">
            {tab === "users" && (
              <div className="admin-section-grid">
                <form className="admin-card" onSubmit={(e) => void createUser(e)}>
                  <h3>Provision SaaS User</h3>
                  <div className="admin-form-row">
                    <label>
                      DISPLAY NAME
                      <input
                        aria-label="New user display name"
                        placeholder="e.g. Lerato Mokoena"
                        value={newUserName}
                        onChange={(e) => setNewUserName(e.target.value)}
                      />
                    </label>
                    <label>
                      EMAIL ADDRESS
                      <input
                        type="email"
                        required
                        aria-label="New user email"
                        placeholder="user@company.co.za"
                        value={newUserEmail}
                        onChange={(e) => setNewUserEmail(e.target.value)}
                      />
                    </label>
                    <label>
                      TEMPORARY PASSWORD (12+ CHARS)
                      <input
                        type="password"
                        required
                        minLength={12}
                        aria-label="New user password"
                        placeholder="Minimum 12 characters"
                        value={newUserPassword}
                        onChange={(e) => setNewUserPassword(e.target.value)}
                      />
                    </label>
                    <label>
                      ROLE
                      <select
                        aria-label="New user role"
                        value={newUserRole}
                        onChange={(e) => setNewUserRole(e.target.value as "ADMIN" | "EDITOR" | "VIEWER")}
                      >
                        <option value="ADMIN">ADMIN — Full SaaS & Solution Control</option>
                        <option value="EDITOR">EDITOR — Create, Import, Edit & Publish</option>
                        <option value="VIEWER">VIEWER — Read-only Review Access</option>
                      </select>
                    </label>
                  </div>
                  <div className="admin-card-actions">
                    <small className="admin-muted">
                      {userSummary ? `${userSummary.admins} Admin · ${userSummary.editors} Editor · ${userSummary.viewers} Viewer · ${userSummary.suspended} Suspended` : ""}
                    </small>
                    <button type="submit" className="publish" disabled={saving}>Add user</button>
                  </div>
                </form>

                <div className="admin-card">
                  <div className="admin-card-header">
                    <h3>Tenant Directory ({users.length})</h3>
                    <div className="admin-search-row">
                      <input
                        aria-label="Filter users"
                        placeholder="Search name or email..."
                        value={userQuery}
                        onChange={(e) => {
                          setUserQuery(e.target.value);
                          void loadUsers(e.target.value);
                        }}
                      />
                    </div>
                  </div>
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>User</th>
                          <th>Role</th>
                          <th>Status</th>
                          <th>Last Sign-In</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {users.map((u) => (
                          <tr key={u.id}>
                            <td>
                              <strong>{u.displayName || u.email.split("@")[0]}</strong>
                              <div className="admin-muted">{u.email}{u.id === currentUserId ? " (You)" : ""}</div>
                            </td>
                            <td>
                              <select
                                aria-label={`Role for ${u.email}`}
                                value={u.role}
                                disabled={saving}
                                onChange={(e) => void patchUser(u.id, { role: e.target.value }, `Updated ${u.email} role to ${e.target.value}`)}
                              >
                                <option value="ADMIN">ADMIN</option>
                                <option value="EDITOR">EDITOR</option>
                                <option value="VIEWER">VIEWER</option>
                              </select>
                            </td>
                            <td>
                              <span className={`admin-pill ${u.status === "ACTIVE" ? "ok" : "warn"}`}>{u.status}</span>
                            </td>
                            <td className="admin-muted">
                              {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : "Never"}
                            </td>
                            <td>
                              <div className="admin-row-actions">
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() =>
                                    void patchUser(
                                      u.id,
                                      { status: u.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" },
                                      `${u.email} ${u.status === "ACTIVE" ? "suspended" : "reactivated"}`
                                    )
                                  }
                                >
                                  {u.status === "ACTIVE" ? "Suspend" : "Activate"}
                                </button>
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() => setResetTargetId(resetTargetId === u.id ? null : u.id)}
                                >
                                  Reset PW
                                </button>
                                <button
                                  type="button"
                                  disabled={saving || u.id === currentUserId}
                                  onClick={() => void deleteUser(u.id, u.email)}
                                >
                                  Remove
                                </button>
                              </div>
                              {resetTargetId === u.id && (
                                <div className="admin-inline-reset">
                                  <input
                                    type="password"
                                    placeholder="New 12+ char password"
                                    value={resetPassword}
                                    onChange={(e) => setResetPassword(e.target.value)}
                                  />
                                  <button
                                    type="button"
                                    className="publish"
                                    disabled={saving || resetPassword.length < 12}
                                    onClick={() => void patchUser(u.id, { password: resetPassword }, `Password reset for ${u.email}`)}
                                  >
                                    Save PW
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {tab === "branding" && brand && (
              <div className="admin-card">
                <h3>Bespoke White-Label & Workspace Branding</h3>
                <div className="admin-form-grid">
                  <label>
                    TENANT / ORGANIZATION NAME
                    <input value={tenantName} onChange={(e) => setTenantName(e.target.value)} />
                  </label>
                  <label>
                    PLATFORM BRAND NAME
                    <input
                      aria-label="Platform brand name"
                      value={brand.platformName}
                      onChange={(e) => setBrand({ ...brand, platformName: e.target.value })}
                    />
                  </label>
                  <label>
                    BRAND MARK (1–4 CHARS)
                    <input maxLength={4} value={brand.brandMark} onChange={(e) => setBrand({ ...brand, brandMark: e.target.value })} />
                  </label>
                  <label>
                    TAGLINE
                    <input value={brand.tagline} onChange={(e) => setBrand({ ...brand, tagline: e.target.value })} />
                  </label>
                  <label>
                    PRIMARY ACCENT COLOR
                    <div className="admin-color-row">
                      <input
                        type="color"
                        value={brand.primaryAccentColor}
                        onChange={(e) => setBrand({ ...brand, primaryAccentColor: e.target.value })}
                      />
                      <input
                        value={brand.primaryAccentColor}
                        onChange={(e) => setBrand({ ...brand, primaryAccentColor: e.target.value })}
                      />
                    </div>
                  </label>
                  <label>
                    DEFAULT STUDIO THEME
                    <select value={brand.defaultTheme} onChange={(e) => setBrand({ ...brand, defaultTheme: e.target.value as "dark" | "light" })}>
                      <option value="dark">Dark Studio</option>
                      <option value="light">Light Studio</option>
                    </select>
                  </label>
                  <label>
                    CUSTOM DOMAIN
                    <input placeholder="studio.yourdomain.co.za" value={brand.customDomain} onChange={(e) => setBrand({ ...brand, customDomain: e.target.value })} />
                  </label>
                  <label>
                    SUPPORT EMAIL
                    <input value={brand.supportEmail} onChange={(e) => setBrand({ ...brand, supportEmail: e.target.value })} />
                  </label>
                  <label>
                    LOGO URL
                    <input placeholder="https://..." value={brand.logoUrl} onChange={(e) => setBrand({ ...brand, logoUrl: e.target.value })} />
                  </label>
                  <label>
                    DEFAULT LOCALE
                    <input value={brand.defaultLocale} onChange={(e) => setBrand({ ...brand, defaultLocale: e.target.value })} />
                  </label>
                  <label className="admin-span-2">
                    BESPOKE FOOTER TEXT
                    <input value={brand.footerText} onChange={(e) => setBrand({ ...brand, footerText: e.target.value })} />
                  </label>
                  <label className="admin-span-2">
                    BESPOKE STUDIO CSS OVERRIDES
                    <textarea
                      rows={4}
                      placeholder="/* Optional bespoke CSS overrides for your white-label workspace */"
                      value={brand.customCss}
                      onChange={(e) => setBrand({ ...brand, customCss: e.target.value })}
                    />
                  </label>
                </div>
                <div className="admin-card-actions">
                  <small className="admin-muted">Changes apply immediately across the Studio header, accent palette, and theme.</small>
                  <button
                    type="button"
                    className="publish"
                    disabled={saving}
                    onClick={() => void saveSection({ tenantName, brandConfig: brand }, "Bespoke branding")}
                  >
                    Save & Apply Branding
                  </button>
                </div>
              </div>
            )}

            {tab === "ai" && ai && settings && (
              <div className="admin-section-grid">
                <div className="admin-card">
                  <div className="admin-card-header">
                    <div>
                      <h3>Configured AI Models ({ai.models.length})</h3>
                      <small className="admin-muted">
                        Test connectivity live, switch the active model, or remove unused built-in &amp; custom models.
                      </small>
                    </div>
                  </div>
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Model &amp; Provider</th>
                          <th>Endpoint / Format</th>
                          <th>Auth &amp; Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {ai.models.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="admin-muted">
                              No AI models configured yet. Add a built-in or custom model below.
                            </td>
                          </tr>
                        ) : (
                          ai.models.map((m) => {
                            const isActive = ai.activeModelId === m.id;
                            const hasCustomKey = Boolean(settings.secretStatus.customModelKeys?.[m.id]);
                            const hasProviderKey =
                              hasCustomKey
                              || (m.provider === "openai" && settings.secretStatus.openaiApiKey)
                              || (m.provider === "anthropic" && settings.secretStatus.anthropicApiKey)
                              || m.provider === "ollama";
                            const testRes = modelTestResults[m.id];
                            return (
                              <tr key={m.id}>
                                <td>
                                  <strong>{m.label}</strong>
                                  {isActive && <span className="admin-pill ok">Active</span>}
                                  {m.isCustom && <span className="admin-pill">Custom</span>}
                                  <div className="admin-muted">
                                    <code>{m.modelId}</code> · {m.provider} · max {m.maxTokens.toLocaleString()} tok
                                  </div>
                                  {m.notes && <div className="admin-muted">{m.notes}</div>}
                                </td>
                                <td>
                                  <div className="admin-muted">{m.baseUrl || (m.provider === "ollama" ? ai.ollamaBaseUrl || "OLLAMA_BASE_URL" : "Provider default")}</div>
                                  <div className="admin-muted">{m.apiFormat}</div>
                                </td>
                                <td>
                                  <span className={`admin-pill ${hasProviderKey ? "ok" : "warn"}`}>
                                    {hasCustomKey ? "Custom key" : m.provider === "ollama" ? "Local / No key" : hasProviderKey ? "Provider key" : "Key not set"}
                                  </span>
                                  {testRes && (
                                    <div className="admin-muted" style={{ marginTop: 4 }}>
                                      <span className={`admin-pill ${testRes.ok ? "ok" : "warn"}`} style={{ marginLeft: 0 }}>
                                        {testRes.ok ? `✓ OK · ${testRes.latencyMs}ms` : `✗ Failed · ${testRes.latencyMs}ms`}
                                      </span>
                                      <div style={{ marginTop: 2, maxWidth: 260, overflowWrap: "anywhere" }}>
                                        {testRes.ok ? (testRes.responsePreview || "Verified") : testRes.error}
                                      </div>
                                    </div>
                                  )}
                                </td>
                                <td>
                                  <div className="admin-row-actions">
                                    <button
                                      type="button"
                                      disabled={saving || testingModelId !== null}
                                      onClick={() => void testSavedAiModel(m)}
                                    >
                                      {testingModelId === m.id ? "Testing..." : "Test"}
                                    </button>
                                    {!isActive && (
                                      <button
                                        type="button"
                                        disabled={saving}
                                        onClick={() => void setActiveAiModel(m)}
                                      >
                                        Set Active
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={saving}
                                      onClick={() => void removeAiModel(m)}
                                    >
                                      Remove
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <form className="admin-card" onSubmit={(e) => void addAiModel(e)}>
                  <div className="admin-card-header">
                    <h3>Add Built-In or Custom AI Model</h3>
                    <div className="admin-row-actions">
                      <button type="button" onClick={() => applyModelPreset("openai")}>+ OpenAI</button>
                      <button type="button" onClick={() => applyModelPreset("anthropic")}>+ Anthropic</button>
                      <button type="button" onClick={() => applyModelPreset("ollama")}>+ Ollama</button>
                      <button type="button" onClick={() => applyModelPreset("openrouter")}>+ OpenRouter</button>
                      <button type="button" onClick={() => applyModelPreset("lmstudio")}>+ LM Studio / vLLM</button>
                    </div>
                  </div>
                  <div className="admin-form-grid">
                    <label>
                      DISPLAY LABEL
                      <input
                        aria-label="New AI model label"
                        placeholder="e.g. OpenRouter — Llama 3.3 70B"
                        value={newModelLabel}
                        onChange={(e) => setNewModelLabel(e.target.value)}
                      />
                    </label>
                    <label>
                      PROVIDER TYPE
                      <select
                        aria-label="New AI model provider"
                        value={newModelProvider}
                        onChange={(e) => {
                          const prov = e.target.value as AiModelEntry["provider"];
                          setNewModelProvider(prov);
                          if (prov === "anthropic") {
                            setNewModelFormat("anthropic");
                            if (!newModelBaseUrl || newModelBaseUrl.includes("1234") || newModelBaseUrl.includes("11434")) {
                              setNewModelBaseUrl("https://api.anthropic.com/v1");
                            }
                          } else if (prov === "ollama") {
                            setNewModelFormat("ollama");
                            setNewModelBaseUrl(ai.ollamaBaseUrl || "http://127.0.0.1:11434");
                          } else if (prov === "openai") {
                            setNewModelFormat("openai-compatible");
                            setNewModelBaseUrl("https://api.openai.com/v1");
                          } else {
                            setNewModelFormat("openai-compatible");
                          }
                        }}
                      >
                        <option value="custom">Custom (OpenAI-Compatible / Self-Hosted / Gateway)</option>
                        <option value="openai">OpenAI</option>
                        <option value="anthropic">Anthropic Claude</option>
                        <option value="ollama">Ollama (Local / Private)</option>
                      </select>
                    </label>
                    <label>
                      MODEL ID *
                      <input
                        aria-label="New AI model ID"
                        required
                        placeholder="e.g. gpt-4o, qwen2.5-coder:14b, meta-llama/llama-3.3-70b-instruct"
                        value={newModelId}
                        onChange={(e) => setNewModelId(e.target.value)}
                      />
                    </label>
                    <label>
                      API PROTOCOL FORMAT
                      <select
                        aria-label="New AI model API format"
                        value={newModelFormat}
                        onChange={(e) => setNewModelFormat(e.target.value as AiModelEntry["apiFormat"])}
                      >
                        <option value="openai-compatible">OpenAI-Compatible (/chat/completions)</option>
                        <option value="anthropic">Anthropic (/v1/messages)</option>
                        <option value="ollama">Ollama (/api/generate)</option>
                      </select>
                    </label>
                    <label className="admin-span-2">
                      BASE ENDPOINT URL
                      <input
                        aria-label="New AI model base URL"
                        placeholder="https://openrouter.ai/api/v1 or http://127.0.0.1:1234/v1"
                        value={newModelBaseUrl}
                        onChange={(e) => setNewModelBaseUrl(e.target.value)}
                      />
                    </label>
                    <label>
                      MAX OUTPUT / CONTEXT TOKENS
                      <input
                        type="number"
                        min={256}
                        max={200000}
                        value={newModelMaxTokens}
                        onChange={(e) => setNewModelMaxTokens(Number(e.target.value) || 16000)}
                      />
                    </label>
                    <label>
                      DEDICATED MODEL API KEY (OPTIONAL — AES-256-GCM ENCRYPTED)
                      <input
                        aria-label="New AI model API key"
                        type="password"
                        placeholder="Leave blank for local model or shared provider key"
                        value={newModelApiKey}
                        onChange={(e) => setNewModelApiKey(e.target.value)}
                      />
                    </label>
                    <label className="admin-span-2">
                      NOTES
                      <input
                        placeholder="Optional deployment notes, rate tier, or fine-tune description..."
                        value={newModelNotes}
                        onChange={(e) => setNewModelNotes(e.target.value)}
                      />
                    </label>
                  </div>
                  {draftTestResult && (
                    <div className={draftTestResult.ok ? "inline-status" : "inline-error"} role="status">
                      {draftTestResult.ok
                        ? `✓ Live test passed in ${draftTestResult.latencyMs}ms (${draftTestResult.endpoint}) — Reply: ${draftTestResult.responsePreview}`
                        : `✗ Live test failed in ${draftTestResult.latencyMs}ms: ${draftTestResult.error}`}
                    </div>
                  )}
                  <div className="admin-card-actions">
                    <button
                      type="button"
                      disabled={saving || testingModelId !== null || !newModelId.trim()}
                      onClick={() => void testDraftAiModel()}
                    >
                      {testingModelId === "__draft__" ? "Testing connection..." : "Test Connection"}
                    </button>
                    <button type="submit" className="publish" disabled={saving || !newModelId.trim()}>
                      Add AI Model
                    </button>
                  </div>
                </form>

                <div className="admin-card">
                  <h3>AI Orchestration &amp; Token Governance</h3>
                  <div className="admin-form-grid">
                    <label>
                      ACTIVE AI PROVIDER
                      <select
                        value={ai.activeProvider}
                        onChange={(e) => setAi({ ...ai, activeProvider: e.target.value as AiConfig["activeProvider"] })}
                      >
                        <option value="ollama">Ollama (Local / Private Inference)</option>
                        <option value="openai">OpenAI</option>
                        <option value="anthropic">Anthropic Claude</option>
                        <option value="custom">Custom Model Endpoint</option>
                      </select>
                    </label>
                    <label>
                      ACTIVE MODEL
                      <select
                        value={ai.activeModelId}
                        onChange={(e) => {
                          const found = ai.models.find((m) => m.id === e.target.value);
                          setAi({
                            ...ai,
                            activeModelId: e.target.value,
                            ...(found ? { activeProvider: found.provider } : {})
                          });
                        }}
                      >
                        {ai.models.map((m) => (
                          <option key={m.id} value={m.id}>{m.label} ({m.modelId})</option>
                        ))}
                      </select>
                    </label>
                    <label className="admin-span-2">
                      DEFAULT OLLAMA BASE URL
                      <input placeholder="http://127.0.0.1:11434" value={ai.ollamaBaseUrl} onChange={(e) => setAi({ ...ai, ollamaBaseUrl: e.target.value })} />
                    </label>
                    <label>
                      MONTHLY TOKEN BUDGET
                      <input
                        type="number"
                        value={ai.monthlyTokenBudget}
                        onChange={(e) => setAi({ ...ai, monthlyTokenBudget: Number(e.target.value) || 1000 })}
                      />
                    </label>
                    <label>
                      MAX TOKENS PER RUN
                      <input
                        type="number"
                        value={ai.maxTokensPerRun}
                        onChange={(e) => setAi({ ...ai, maxTokensPerRun: Number(e.target.value) || 256 })}
                      />
                    </label>
                  </div>
                  <label className="admin-inline-check">
                    <input
                      type="checkbox"
                      checked={ai.requirePatchApproval}
                      onChange={(e) => setAi({ ...ai, requirePatchApproval: e.target.checked })}
                    />
                    <span>Require human approval before applying AI IR patches</span>
                  </label>
                  <div className="admin-card-actions">
                    <span />
                    <button type="button" className="publish" disabled={saving} onClick={() => void saveSection({ aiConfig: ai }, "AI configuration")}>
                      Save AI Settings
                    </button>
                  </div>
                </div>

                <div className="admin-card">
                  <h3>Encrypted Provider Credentials (AES-256-GCM)</h3>
                  <div className="admin-secret-row">
                    <div>
                      <strong>OpenAI API Key</strong>
                      <span className={`admin-pill ${settings.secretStatus.openaiApiKey ? "ok" : "warn"}`}>
                        {settings.secretStatus.openaiApiKey ? "Configured" : "Not set"}
                      </span>
                    </div>
                    <input
                      type="password"
                      placeholder="Enter new sk-... key to encrypt & store"
                      value={secretInputs.openaiApiKey}
                      onChange={(e) => setSecretInputs({ ...secretInputs, openaiApiKey: e.target.value })}
                    />
                    <button type="button" disabled={saving} onClick={() => void rotateSecret("openaiApiKey")}>Save Key</button>
                    <button type="button" disabled={saving} onClick={() => void rotateSecret("openaiApiKey", true)}>Clear</button>
                  </div>
                  <div className="admin-secret-row">
                    <div>
                      <strong>Anthropic API Key</strong>
                      <span className={`admin-pill ${settings.secretStatus.anthropicApiKey ? "ok" : "warn"}`}>
                        {settings.secretStatus.anthropicApiKey ? "Configured" : "Not set"}
                      </span>
                    </div>
                    <input
                      type="password"
                      placeholder="Enter new sk-ant-... key to encrypt & store"
                      value={secretInputs.anthropicApiKey}
                      onChange={(e) => setSecretInputs({ ...secretInputs, anthropicApiKey: e.target.value })}
                    />
                    <button type="button" disabled={saving} onClick={() => void rotateSecret("anthropicApiKey")}>Save Key</button>
                    <button type="button" disabled={saving} onClick={() => void rotateSecret("anthropicApiKey", true)}>Clear</button>
                  </div>
                </div>
              </div>
            )}

            {tab === "integrations" && integrations && settings && (
              <div className="admin-section-grid">
                <div className="admin-card">
                  <h3>SaaS Subscription Plan & Quotas</h3>
                  <div className="admin-plan-grid">
                    {(["FREE", "PRO", "ENTERPRISE"] as const).map((code) => (
                      <button
                        key={code}
                        type="button"
                        className={`wizard-branch-card ${planCode === code ? "active" : ""}`}
                        disabled={saving}
                        onClick={() => void switchPlan(code)}
                      >
                        <strong>{code}</strong>
                        <small>
                          {code === "FREE" ? "Up to 5 seats · Starter quotas" : code === "PRO" ? "Up to 25 seats · Production SaaS" : "Up to 500 seats · Enterprise SLA"}
                        </small>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="admin-card">
                  <h3>WordPress, Figma & PayFast Configuration</h3>
                  <div className="admin-form-grid">
                    <label>
                      WORDPRESS REST API URL
                      <input value={integrations.wordpressApiUrl} onChange={(e) => setIntegrations({ ...integrations, wordpressApiUrl: e.target.value })} />
                    </label>
                    <label>
                      WORDPRESS STUDIO ORIGIN
                      <input value={integrations.wordpressStudioUrl} onChange={(e) => setIntegrations({ ...integrations, wordpressStudioUrl: e.target.value })} />
                    </label>
                    <label>
                      DEFAULT PUBLISH STATUS
                      <select
                        value={integrations.defaultPublishStatus}
                        onChange={(e) => setIntegrations({ ...integrations, defaultPublishStatus: e.target.value as "draft" | "publish" })}
                      >
                        <option value="draft">Draft (Recommended)</option>
                        <option value="publish">Publish Immediately</option>
                      </select>
                    </label>
                    <label>
                      FIGMA OAUTH CLIENT ID
                      <input value={integrations.figmaClientId} onChange={(e) => setIntegrations({ ...integrations, figmaClientId: e.target.value })} />
                    </label>
                    <label>
                      PAYFAST MERCHANT ID
                      <input value={integrations.payfastMerchantId} onChange={(e) => setIntegrations({ ...integrations, payfastMerchantId: e.target.value })} />
                    </label>
                    <label className="admin-inline-check">
                      <input
                        type="checkbox"
                        checked={integrations.payfastSandbox}
                        onChange={(e) => setIntegrations({ ...integrations, payfastSandbox: e.target.checked })}
                      />
                      <span>PayFast Sandbox Mode</span>
                    </label>
                    <label className="admin-inline-check">
                      <input
                        type="checkbox"
                        checked={integrations.figmaEnabled}
                        onChange={(e) => setIntegrations({ ...integrations, figmaEnabled: e.target.checked })}
                      />
                      <span>Enable Figma Design Import Branch</span>
                    </label>
                  </div>
                  <div className="admin-card-actions">
                    <span />
                    <button
                      type="button"
                      className="publish"
                      disabled={saving}
                      onClick={() => void saveSection({ integrationsConfig: integrations }, "Integrations & Billing")}
                    >
                      Save Integration Settings
                    </button>
                  </div>
                </div>

                <div className="admin-card">
                  <h3>Encrypted Integration Secrets</h3>
                  {(
                    [
                      ["wordpressServiceToken", "WordPress Service Token"],
                      ["figmaClientSecret", "Figma Client Secret"],
                      ["payfastMerchantKey", "PayFast Merchant Key"],
                      ["payfastPassphrase", "PayFast Passphrase"]
                    ] as const
                  ).map(([key, label]) => (
                    <div className="admin-secret-row" key={key}>
                      <div>
                        <strong>{label}</strong>
                        <span className={`admin-pill ${settings.secretStatus[key] ? "ok" : "warn"}`}>
                          {settings.secretStatus[key] ? "Configured" : "Not set"}
                        </span>
                      </div>
                      <input
                        type="password"
                        placeholder={`Rotate ${label}...`}
                        value={secretInputs[key]}
                        onChange={(e) => setSecretInputs({ ...secretInputs, [key]: e.target.value })}
                      />
                      <button type="button" disabled={saving} onClick={() => void rotateSecret(key)}>Save</button>
                      <button type="button" disabled={saving} onClick={() => void rotateSecret(key, true)}>Clear</button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === "security" && security && (
              <div className="admin-card">
                <h3>Security, Enabled Editing Engines & Import Policies</h3>
                <div className="admin-editor-toggles">
                  <span className="admin-field-label">ENABLED EDITING ENGINES</span>
                  <div className="admin-checkbox-strip">
                    {ALL_EDITORS.map((ed) => (
                      <label className="admin-inline-check" key={ed.id}>
                        <input
                          type="checkbox"
                          checked={security.enabledEditors.includes(ed.id)}
                          onChange={() => toggleEditor(ed.id)}
                        />
                        <span>{ed.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="admin-form-grid">
                  <label>
                    DEFAULT WORKSPACE EDITOR
                    <select
                      value={security.defaultEditor}
                      onChange={(e) => setSecurity({ ...security, defaultEditor: e.target.value as SecurityConfig["defaultEditor"] })}
                    >
                      {security.enabledEditors.map((ed) => (
                        <option key={ed} value={ed}>{ed}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    URL CAPTURE TIMEOUT (SECONDS)
                    <input
                      type="number"
                      min={30}
                      max={600}
                      value={security.captureTimeoutSeconds}
                      onChange={(e) => setSecurity({ ...security, captureTimeoutSeconds: Number(e.target.value) || 300 })}
                    />
                  </label>
                  <label>
                    MAX ASSETS PER URL IMPORT
                    <input
                      type="number"
                      min={10}
                      max={1000}
                      value={security.maxAssetsPerImport}
                      onChange={(e) => setSecurity({ ...security, maxAssetsPerImport: Number(e.target.value) || 250 })}
                    />
                  </label>
                  <label>
                    MAX IMPORT TOTAL SIZE (MB)
                    <input
                      type="number"
                      min={5}
                      max={500}
                      value={security.maxImportTotalMb}
                      onChange={(e) => setSecurity({ ...security, maxImportTotalMb: Number(e.target.value) || 100 })}
                    />
                  </label>
                  <label>
                    SESSION TTL (HOURS)
                    <input
                      type="number"
                      min={1}
                      max={720}
                      value={security.sessionTtlHours}
                      onChange={(e) => setSecurity({ ...security, sessionTtlHours: Number(e.target.value) || 12 })}
                    />
                  </label>
                  <label>
                    MAX FAILED LOGIN ATTEMPTS
                    <input
                      type="number"
                      min={3}
                      max={50}
                      value={security.maxLoginAttempts}
                      onChange={(e) => setSecurity({ ...security, maxLoginAttempts: Number(e.target.value) || 10 })}
                    />
                  </label>
                  <label className="admin-span-2">
                    ALLOWED LOCAL DEV PORTS / RANGES (E.G. 3000,5173,55000-56000 — BLANK = ANY DEV PORT 1024-65535)
                    <input
                      placeholder="e.g. 3000, 5173, 55000-56000 (VisualBliss internal ports always blocked)"
                      value={security.allowedLocalImportPorts}
                      onChange={(e) => setSecurity({ ...security, allowedLocalImportPorts: e.target.value })}
                    />
                  </label>
                  <label className="admin-span-2">
                    ALLOWED EMAIL DOMAINS (COMMA-SEPARATED, BLANK = ANY)
                    <input
                      placeholder="e.g. company.co.za, agency.com"
                      value={allowedDomainsText}
                      onChange={(e) => setAllowedDomainsText(e.target.value)}
                    />
                  </label>
                </div>
                <div className="admin-checkbox-strip">
                  <label className="admin-inline-check">
                    <input
                      type="checkbox"
                      checked={security.enforceStrongPasswords}
                      onChange={(e) => setSecurity({ ...security, enforceStrongPasswords: e.target.checked })}
                    />
                    <span>Enforce strong 12+ character password policy</span>
                  </label>
                  <label className="admin-inline-check">
                    <input
                      type="checkbox"
                      checked={security.allowLocalLoopbackImports}
                      onChange={(e) => setSecurity({ ...security, allowLocalLoopbackImports: e.target.checked })}
                    />
                    <span>Allow local loopback URL imports (127.0.0.1 / localhost dev servers)</span>
                  </label>
                  <label className="admin-inline-check">
                    <input
                      type="checkbox"
                      checked={security.allowPublicSignup}
                      onChange={(e) => setSecurity({ ...security, allowPublicSignup: e.target.checked })}
                    />
                    <span>Allow self-service tenant registration</span>
                  </label>
                </div>
                <div className="admin-card-actions">
                  <span />
                  <button
                    type="button"
                    className="publish"
                    disabled={saving}
                    onClick={() =>
                      void saveSection(
                        {
                          securityConfig: {
                            ...security,
                            allowedEmailDomains: allowedDomainsText
                              .split(",")
                              .map((d) => d.trim().toLowerCase())
                              .filter(Boolean)
                          }
                        },
                        "Security & Editor policies"
                      )
                    }
                  >
                    Save Security Policies
                  </button>
                </div>
              </div>
            )}

            {tab === "compliance" && compliance && (
              <div className="admin-section-grid">
                <div className="admin-card">
                  <h3>POPIA Compliance & Data Retention Governance</h3>
                  <div className="admin-form-grid">
                    <label>
                      INFORMATION OFFICER
                      <input
                        value={compliance.popiaInformationOfficer}
                        onChange={(e) => setCompliance({ ...compliance, popiaInformationOfficer: e.target.value })}
                      />
                    </label>
                    <label>
                      PRIVACY CONTACT EMAIL
                      <input
                        value={compliance.popiaContactEmail}
                        onChange={(e) => setCompliance({ ...compliance, popiaContactEmail: e.target.value })}
                      />
                    </label>
                    <label>
                      BILLING RETENTION (YEARS — STATUTORY)
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={compliance.billingRetentionYears}
                        onChange={(e) => setCompliance({ ...compliance, billingRetentionYears: Number(e.target.value) || 5 })}
                      />
                    </label>
                    <label>
                      AUDIT RETENTION (YEARS)
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={compliance.auditRetentionYears}
                        onChange={(e) => setCompliance({ ...compliance, auditRetentionYears: Number(e.target.value) || 3 })}
                      />
                    </label>
                    <label>
                      PRIVACY POLICY URL
                      <input value={compliance.privacyPolicyUrl} onChange={(e) => setCompliance({ ...compliance, privacyPolicyUrl: e.target.value })} />
                    </label>
                    <label>
                      TERMS OF SERVICE URL
                      <input value={compliance.termsOfServiceUrl} onChange={(e) => setCompliance({ ...compliance, termsOfServiceUrl: e.target.value })} />
                    </label>
                  </div>
                  <label className="admin-inline-check">
                    <input
                      type="checkbox"
                      checked={compliance.requireUrlCaptureAuthorization}
                      onChange={(e) => setCompliance({ ...compliance, requireUrlCaptureAuthorization: e.target.checked })}
                    />
                    <span>Require explicit authorization checkbox before live URL capture</span>
                  </label>
                  <div className="admin-card-actions">
                    <div className="admin-row-actions">
                      <button type="button" onClick={() => void downloadJson("/api/privacy/export", "popia-data-export.json")}>
                        Download POPIA Data Export
                      </button>
                      <button type="button" onClick={() => void downloadJson("/api/admin/audit", "tenant-audit-log.json")}>
                        Export Audit Log JSON
                      </button>
                    </div>
                    <button
                      type="button"
                      className="publish"
                      disabled={saving}
                      onClick={() => void saveSection({ complianceConfig: compliance }, "Compliance & POPIA policy")}
                    >
                      Save Compliance Settings
                    </button>
                  </div>
                </div>

                <div className="admin-card">
                  <div className="admin-card-header">
                    <h3>Tenant Audit Trail ({auditLogs.length})</h3>
                    <input
                      aria-label="Filter audit logs"
                      placeholder="Filter by action (e.g. admin., import.)"
                      value={auditFilter}
                      onChange={(e) => {
                        setAuditFilter(e.target.value);
                        void loadAudit(e.target.value);
                      }}
                    />
                  </div>
                  <div className="admin-table-wrap admin-audit-scroll">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Timestamp</th>
                          <th>Action</th>
                          <th>Actor</th>
                          <th>Metadata</th>
                        </tr>
                      </thead>
                      <tbody>
                        {auditLogs.map((entry) => (
                          <tr key={entry.id}>
                            <td className="admin-muted">{new Date(entry.createdAt).toLocaleString()}</td>
                            <td><code>{entry.action}</code></td>
                            <td className="admin-muted">{entry.actorId}</td>
                            <td className="admin-muted admin-meta-cell">{JSON.stringify(entry.metadata ?? {})}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
